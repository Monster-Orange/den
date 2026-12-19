import * as http from "http";
import * as path from "path";
import {
  AGENT_IMPORT_HELD,
  agentImportRefusal,
} from "../ui/server/agent-resume-grant.js";
import type { Actor } from "../sign-in/agent-actor.js";
import {
  AgentError,
  createPersona,
  deletePersona,
  importAgent,
  listConversations,
  personaDetail,
  removeStopped,
  restoreAgents,
  resumeInterrupted,
  setRuntimePath,
  startPlainSession,
  updatePersona,
} from "./agent-ops.js";
import type { AgentsResolved } from "./agent-ops.js";
import {
  agentPrincipalOf,
  auditActorOf,
  notAPersonOf,
  operatorActOf,
  personOrOperator,
  principalOf,
} from "../sign-in/request-guard.js";
import { readBody, sendJson } from "../ui/server/http-helpers.js";
import { readMcpConfig } from "../shared/den-config.js";
import { checkSkillsOff } from "./skills-at-launch.js";
import { recordAction } from "../logs-audit/audit.js";
import { rememberOperatorShell } from "../test-installs/test-operator.js";
import {
  MANY_BODY,
  MAX_BODY,
  NAME_RE,
  sendError,
  sendStarted,
} from "./agent-route-base.js";

export async function forgetWait(id: string): Promise<void> {
  const { agentGone } =
    await import("../notifications/notification-service.js");
  agentGone(id);
}

const IMPORT_KEYS = [
  "persona",
  "runtime",
  "id",
  "model",
  "version",
  "outside",
  "skillsOff",
];
export const PERSONA_KEYS = [
  "persona",
  "model",
  "version",
  "when",
  "skillsOff",
];

export function skillsOffOf(v: unknown): string[] | undefined {
  try {
    return checkSkillsOff(v);
  } catch (e) {
    throw new AgentError((e as Error).message, { usage: true });
  }
}

export async function conversations(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  ws: string,
  session: string | undefined,
  d: AgentsResolved,
): Promise<true> {
  const method = req.method ?? "GET";
  const actor = auditActorOf(req);
  const agent = agentPrincipalOf(req);
  const allowed = () => {
    if (agent && session !== undefined)
      throw new AgentError(`${agent.actor}: ${AGENT_IMPORT_HELD}`, {
        status: 403,
      });
    if (agent) {
      const why = agentImportRefusal(agent, ws, mcpActions());
      if (why) throw new AgentError(why, { status: 403 });
    } else guard(actor);
  };
  if (session === undefined) {
    if (method !== "GET" && method !== "HEAD")
      return methodNotAllowed(res, "GET");
    try {
      allowed();
      const runtime =
        new URL(req.url ?? "/", "http://x").searchParams.get("runtime") ??
        undefined;
      const { outside, ...listed } = listConversations(d, ws, runtime);
      sendJson(res, {
        workspace: ws,
        folder: d.workspaceDir(ws),
        ...listed,
        ...(agent ? {} : { outside }),
      });
    } catch (e) {
      sendError(res, e, ws);
    }
    return true;
  }
  if (method !== "POST") return methodNotAllowed(res, "POST");
  let what = `bring in ${session} in ${ws}`;
  const audit = (reason?: string) =>
    recordAction(
      actor,
      {
        verb: "agents",
        detail: what,
        ...(reason ? { outcome: "refused" as const, reason } : {}),
      },
      principalOf(req),
    );
  try {
    allowed();
    const body = await jsonBody(req);
    for (const k of Object.keys(body))
      if (!IMPORT_KEYS.includes(k))
        throw new AgentError(
          `${k}: unknown field (an import takes ${IMPORT_KEYS.join(", ")})`,
          { usage: true },
        );
    const str = (k: string): string | undefined => {
      const v = body[k];
      if (v === undefined || v === null || v === "") return undefined;
      if (typeof v !== "string" || !NAME_RE.test(v))
        throw new AgentError(`${k} must be a name`, { usage: true });
      return v;
    };
    const persona = str("persona");
    if (!persona) throw new AgentError("persona is required", { usage: true });
    const out = body.outside;
    if (out !== undefined && out !== null && out !== "") {
      if (typeof out !== "string" || !path.isAbsolute(out) || out.length > 4096)
        throw new AgentError("outside must be the folder's full path", {
          usage: true,
        });
      if (agent)
        throw new AgentError(
          "only a person can bring in a conversation from outside the project",
          { status: 403 },
        );
    }
    const outside = typeof out === "string" && out ? out : undefined;
    const skillsOff = skillsOffOf(body.skillsOff);
    const s = await importAgent(d, {
      workspace: ws,
      session,
      persona,
      runtime: str("runtime"),
      id: str("id"),
      ...(str("model") !== undefined ? { model: str("model") } : {}),
      ...(str("version") !== undefined ? { version: str("version") } : {}),
      ...(outside ? { outside } : {}),
      ...(skillsOff?.length ? { skillsOff } : {}),
    });
    what = `bring in ${session} as ${s.rec.id} (${s.rec.persona}, ${s.rec.runtime}) in ${ws}${outside ? `, from outside the project (${outside})` : ""}`;
    audit(s.early ? "exited at once" : undefined);
    sendStarted(res, s, d);
  } catch (e) {
    audit(e instanceof Error ? e.message : String(e));
    sendError(res, e, ws);
  }
  return true;
}

export function mcpActions(): readonly string[] {
  try {
    return readMcpConfig().actions;
  } catch {
    return [];
  }
}

export async function jsonBody(
  req: http.IncomingMessage,
): Promise<Record<string, unknown>> {
  const raw = await readBody(req).catch(() => "");
  if (raw.length > MANY_BODY)
    throw new AgentError("request too large", { status: 413, usage: true });
  let v: unknown;
  try {
    v = JSON.parse(raw || "{}");
  } catch {
    throw new AgentError("invalid JSON", { usage: true });
  }
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new AgentError("the body must be a JSON object", { usage: true });
  return v as Record<string, unknown>;
}

function names(v: unknown, key: string): string[] {
  if (!Array.isArray(v) || !v.length)
    throw new AgentError(`${key} must be a list of names`, { usage: true });
  for (const x of v)
    if (typeof x !== "string" || !NAME_RE.test(x))
      throw new AgentError(`${key}: "${String(x)}" is not a name`, {
        usage: true,
      });
  return [...new Set(v as string[])];
}

export async function manyAgents(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: AgentsResolved,
): Promise<true> {
  if (req.method !== "POST") return methodNotAllowed(res, "POST");
  const actor = auditActorOf(req);
  const verb = pathname.slice("/api/agents/".length);
  let what = verb;
  const audit = (reason?: string) =>
    recordAction(
      actor,
      {
        verb: "agents",
        detail: what,
        ...(reason ? { outcome: "refused" as const, reason } : {}),
      },
      principalOf(req),
    );
  try {
    guard(actor);
    const body = await jsonBody(req);
    if (verb === "restore") {
      const ids = names(body.agents, "agents");
      const restored = restoreAgents(d, ids);
      what = `restore ${restored.join(", ") || "nothing"}`;
      audit();
      sendJson(res, { ok: true, restored });
      return true;
    }
    const wss = names(body.workspaces, "workspaces");
    for (const w of wss)
      if (!d.workspaceExists(w))
        throw new AgentError(`project "${w}" does not exist`, {
          status: 404,
        });
    if (verb === "clear-stopped") {
      const removed = await removeStopped(d, wss);
      what = `clear stopped in ${wss.join(", ")}: ${removed.map((r) => r.agent).join(", ") || "none"}`;
      audit();
      sendJson(res, { ok: true, removed });
      return true;
    }
    const r = await resumeInterrupted(d, wss);
    what = `resume interrupted in ${wss.join(", ")}: ${r.resumed.map((x) => x.rec.id).join(", ") || "none"}`;
    audit(r.failed.length ? `${r.failed.length} could not resume` : undefined);
    sendJson(res, {
      ok: r.failed.length === 0,
      resumed: r.resumed.map((x) => ({
        id: x.rec.id,
        workspace: x.rec.workspace,
        sessionId: x.info.ref.id,
      })),
      failed: r.failed,
    });
  } catch (e) {
    audit(e instanceof Error ? e.message : String(e));
    sendError(res, e);
  }
  return true;
}

export function queryWorkspace(
  req: http.IncomingMessage,
  d: AgentsResolved,
): string | undefined {
  const ws = new URL(req.url ?? "/", "http://x").searchParams.get("workspace");
  if (!ws) return undefined;
  if (!d.workspaceExists(ws))
    throw new AgentError(`project "${ws}" does not exist`, { status: 404 });
  return ws;
}

export async function personaRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  id: string | null,
  d: AgentsResolved,
): Promise<true> {
  const method = req.method ?? "GET";
  if (id !== null && (method === "GET" || method === "HEAD")) {
    try {
      sendJson(res, {
        persona: personaDetail(d, id, queryWorkspace(req, d)),
      });
    } catch (e) {
      sendError(res, e);
    }
    return true;
  }
  if (method !== "POST" && !(method === "DELETE" && id !== null))
    return methodNotAllowed(
      res,
      id === null ? "GET, POST" : "GET, POST, DELETE",
    );
  const actor = auditActorOf(req);
  const verb = id === null ? "create" : method === "DELETE" ? "delete" : "edit";
  let what = `persona ${verb}${id ? ` ${id}` : ""}`;
  const audit = (reason?: string) =>
    recordAction(
      actor,
      {
        verb: "agents",
        detail: what,
        ...(reason ? { outcome: "refused" as const, reason } : {}),
      },
      principalOf(req),
    );
  try {
    if (actor && !actor.unverified)
      throw new AgentError(
        "an agent can't create, change or delete personas: a person sets what agents may do",
        { status: 403 },
      );
    if (verb === "delete") {
      deletePersona(d, id!);
      audit();
      sendJson(res, { ok: true, deleted: id });
      return true;
    }
    const body = await jsonBody(req);
    const p =
      verb === "create" ? createPersona(d, body) : updatePersona(d, id!, body);
    what = `persona ${verb} ${p.id}`;
    audit();
    sendJson(res, { ok: true, persona: p });
  } catch (e) {
    audit(e instanceof Error ? e.message : String(e));
    sendError(res, e);
  }
  return true;
}

export async function plainSession(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  ws: string,
  d: AgentsResolved,
): Promise<true> {
  if (req.method !== "POST") return methodNotAllowed(res, "POST");
  const actor = auditActorOf(req);
  let what = `plain session in ${ws}`;
  const audit = (reason?: string) =>
    recordAction(
      actor,
      {
        verb: "sessions",
        detail: what,
        ...(reason ? { outcome: "refused" as const, reason } : {}),
      },
      principalOf(req),
    );
  try {
    if (!personOrOperator(req, "terminal-start"))
      throw new AgentError("an agent can't start a session from the page", {
        status: 403,
      });
    const operator = operatorActOf(req) === "terminal-start";
    const raw = await readBody(req).catch(() => "");
    if (raw.length > MAX_BODY)
      throw new AgentError("request too large", { status: 413, usage: true });
    let v: unknown;
    try {
      v = JSON.parse(raw || "{}");
    } catch {
      throw new AgentError("invalid JSON", { usage: true });
    }
    const b = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    if (b.cwd !== undefined && typeof b.cwd !== "string")
      throw new AgentError("cwd must be a string", { usage: true });
    if (b.replaces !== undefined && typeof b.replaces !== "string")
      throw new AgentError("replaces must be a string", { usage: true });
    const cwd = b.cwd as string | undefined;
    const replaces = b.replaces as string | undefined;
    if (operator && (cwd !== undefined || replaces !== undefined))
      throw new AgentError(
        "the test operator's terminal takes no cwd or replaces",
        { status: 403 },
      );
    const { info } = await startPlainSession(
      d,
      ws,
      operator
        ? { operator: true }
        : { ...(cwd ? { cwd } : {}), ...(replaces ? { replaces } : {}) },
    );
    if (operator) rememberOperatorShell(info.ref.id);
    what = `plain session ${info.name} in ${ws}${cwd ? ` at ${cwd}` : ""}`; // words-ok: the audit row's existing wording, plus the folder
    audit();
    sendJson(res, {
      ok: true,
      session: { id: info.ref.id, name: info.name, workspace: ws },
    });
  } catch (e) {
    audit(e instanceof Error ? e.message : String(e));
    sendError(res, e, ws);
  }
  return true;
}

export async function runtimePath(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  id: string,
  d: AgentsResolved,
): Promise<true> {
  if (req.method !== "POST") return methodNotAllowed(res, "POST");
  const actor = auditActorOf(req);
  let what = `runtime ${id} path`;
  const audit = (reason?: string) =>
    recordAction(
      actor,
      {
        verb: "agents",
        detail: what,
        ...(reason ? { outcome: "refused" as const, reason } : {}),
      },
      principalOf(req),
    );
  try {
    if (notAPersonOf(req))
      throw new AgentError("an agent can't set a runtime's path", {
        status: 403,
      });
    const raw = await readBody(req).catch(() => "");
    if (raw.length > MAX_BODY)
      throw new AgentError("request too large", { status: 413, usage: true });
    let v: unknown;
    try {
      v = JSON.parse(raw || "{}");
    } catch {
      throw new AgentError("invalid JSON", { usage: true });
    }
    const b = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    const scope = b.scope === "workspace" ? "workspace" : "global";
    if (
      b.scope !== undefined &&
      b.scope !== "global" &&
      b.scope !== "workspace"
    )
      throw new AgentError('scope must be "global" or "workspace"', {
        usage: true,
      });
    if (b.bin !== null && typeof b.bin !== "string")
      throw new AgentError("bin must be an absolute path, or null to clear", {
        usage: true,
      });
    const ws = typeof b.workspace === "string" ? b.workspace : undefined;
    what = `runtime ${id} path (${scope === "workspace" ? `workspace ${ws ?? "?"}` : "global"}${b.bin === null ? ", cleared" : ""})`;
    const row = await setRuntimePath(d, {
      id,
      scope,
      ...(ws ? { workspace: ws } : {}),
      bin: b.bin === null ? null : b.bin.trim(),
    });
    audit();
    sendJson(res, { ok: true, runtime: row });
  } catch (e) {
    audit(e instanceof Error ? e.message : String(e));
    sendError(res, e);
  }
  return true;
}

export function guard(actor: Actor): void {
  if (actor && !actor.unverified)
    throw new AgentError(
      "an agent can't start, stop or resume agents from the page: to add one, ask with the MCP tool agent_create, which waits for the person's Allow",
      { status: 403 },
    );
}

export function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function methodNotAllowed(
  res: http.ServerResponse,
  allow: string,
): true {
  res.setHeader("Allow", allow);
  sendJson(res, { ok: false, error: "method not allowed" }, 405);
  return true;
}

export async function hubAnswers(): Promise<(() => Promise<boolean>) | null> {
  try {
    const { hubAndToken } = await import("../ui/server/hub-sync-service.js");
    if (!(await hubAndToken())) return null;
    const hub = await import("../hub-link/hub.js");
    return async () => {
      const at = await hubAndToken();
      if (!at) return false;
      await hub.hubWhoami(at.url, at.token, { timeoutMs: 5000 });
      return true;
    };
  } catch {
    return null;
  }
}
