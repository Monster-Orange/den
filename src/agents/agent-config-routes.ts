import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import {
  AgentError,
  agentDetails,
  agentHelperTranscript,
  agentHelpers,
  agentRecord,
  agentTools,
  checkEventFeedAdd,
  checkEventFeedRemove,
  checkProjectMcpRemove,
  checkProjectMcpUpdate,
  followProjectMode,
  projectAgentIds,
  projectMcpView,
  projectModeView,
  restartMany,
  rotationChoices,
  rotationSettings,
  runEventFeedAdd,
  runEventFeedRemove,
  runProjectMcpRemove,
  runProjectMcpUpdate,
  setRotationSetting,
  staleAgents,
  workspacePermissionOf,
} from "./agent-ops.js";
import type { AgentsResolved, RestartOutcome } from "./agent-ops.js";
import type { AgentMove } from "../shared/agents/order.js";
import type { AgentRecord } from "../shared/agents/records.js";
import { FILE_DENY_DEFAULTS } from "../shared/agents/file-deny.js";
import type { PathFence } from "../ui/server/agent-paths.js";
import { checkIntent } from "../shared/agents/permissions.js";
import type { PermissionIntent } from "../shared/agents/permissions.js";
import * as stale from "./restart-stale-support.js";
import type { NotificationStore } from "../notifications/notifications.js";
import { RestartLive } from "../ui/server/restart-live.js";
import {
  UPLOAD_DEFAULTS,
  UPLOAD_SESSION_RE,
  uploadsRoot,
} from "../shared/agents/uploads.js";
import {
  agentPrincipalOf,
  agentRowFilter,
  auditActorOf,
  operatorActOf,
  personOrOperator,
  principalOf,
  provenPersonOf,
} from "../sign-in/request-guard.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import { product } from "../shared/product.js";
import { readAgentsConfig } from "../shared/den-config.js";
import { readBody, sendJson } from "../ui/server/http-helpers.js";
import { readWorkspacesFile } from "../projects/environment-manager/workspaces.js";
import { recordAction } from "../logs-audit/audit.js";
import { sitePage } from "../page-kit/ui-assets.js";
import { testBedOnly } from "../test-installs/test-operator.js";
import { NAME_RE, deliveriesService, sendError } from "./agent-route-base.js";
import type { AgentRouteDeps } from "./agent-route-base.js";
import {
  guard,
  jsonBody,
  methodNotAllowed,
  safeDecode,
} from "./agent-route-helpers.js";
import { applyModesNow } from "./agent-upkeep.js";
import { readAgentConversation } from "./conversation-read.js";

export async function rotationRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  d: AgentsResolved,
): Promise<boolean> {
  const method = req.method ?? "GET";
  try {
    if (method === "GET" || method === "HEAD") {
      const q = new URL(req.url ?? "/", "http://localhost").searchParams;
      const ws = q.get("ws") ?? undefined;
      const agent = q.get("agent") ?? undefined;
      if ((ws && !NAME_RE.test(ws)) || (agent && !NAME_RE.test(agent)))
        throw new AgentError("not a name", { usage: true });
      sendJson(res, {
        ...rotationSettings(d, agent, ws),
        ...(q.get("choices") === "1"
          ? {
              choices: await rotationChoices(
                d,
                Object.keys(readWorkspacesFile().workspaces ?? {}),
              ),
            }
          : {}),
      });
      return true;
    }
    if (method !== "PUT") return methodNotAllowed(res, "GET, PUT");
    if (agentPrincipalOf(req) || auditActorOf(req))
      throw new AgentError("only a person can change rotation settings", {
        status: 403,
      });
    const body = await jsonBody(req);
    for (const k of Object.keys(body))
      if (!["scope", "target", "key", "value"].includes(k))
        throw new AgentError(
          `${k}: unknown field (takes scope, target, key, value)`,
          { usage: true },
        );
    const out = setRotationSetting(d, body);
    recordAction(
      null,
      {
        verb: "agents",
        detail: `rotation ${String(body.scope)}${body.target ? ` ${String(body.target)}` : ""} ${String(body.key)} = ${body.value === null ? "(unset)" : JSON.stringify(body.value)}`,
      },
      principalOf(req),
    );
    sendJson(res, { ok: true, ...out });
  } catch (e) {
    sendError(res, e);
  }
  return true;
}

export let defaultConnect:
  | import("../hub-link/hub-connect.js").HubConnect
  | null = null;

export async function hubConnectRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: AgentRouteDeps,
): Promise<true> {
  const m = await import("../hub-link/hub-connect.js");
  const hc = deps.hubConnect ?? (defaultConnect ??= new m.HubConnect());
  res.setHeader("Cache-Control", "no-store");
  const method = req.method ?? "GET";
  if (pathname === "/hub/callback") {
    if (method !== "GET") return methodNotAllowed(res, "GET");
    const q = new URL(req.url ?? "/", "http://localhost").searchParams;
    const r = await hc.finish(q);
    if (r.ok) {
      const sync =
        deps.projectSync ??
        (await import("../ui/server/hub-sync-service.js")).projectSync();
      sync.request();
      const dl = deps.hubDeliveries ?? (await deliveriesService());
      dl.restart();
    }
    res.writeHead(r.ok ? 200 : 400, {
      "Content-Type": "text/html; charset=utf-8",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    });
    res.end(
      sitePage(
        m.callbackPage(product().title, {
          ok: r.ok,
          ...(r.ok ? {} : { reason: r.reason }),
          message: r.ok
            ? `Connected to Hub${r.team ? ` (${r.team})` : ""}. Going back to Settings…`
            : r.message,
        }),
      ),
    );
    return true;
  }
  if (method !== "POST") return methodNotAllowed(res, "POST");
  let body: Record<string, unknown> = {};
  try {
    const raw = await readBody(req);
    body = raw ? ((JSON.parse(raw) as Record<string, unknown>) ?? {}) : {};
  } catch {
    sendJson(res, { ok: false, error: "the body must be JSON" }, 400);
    return true;
  }
  if (pathname === "/api/hub/connect") {
    const origin = String(req.headers.origin ?? "");
    if (!origin) {
      sendJson(
        res,
        {
          ok: false,
          error: "Connect from Settings › Hub in a browser",
        },
        400,
      );
      return true;
    }
    const r = hc.start(origin, body.url, { switch: body.switch === true });
    sendJson(res, r, r.ok ? 200 : 400);
    return true;
  }
  const r = await hc.disconnect(body.force === true);
  if (r.ok) (deps.hubDeliveries ?? (await deliveriesService())).stop();
  sendJson(res, r, r.ok ? 200 : 502);
  return true;
}

export async function detailsRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  dp: RegExpExecArray,
  d: AgentsResolved,
): Promise<true> {
  const method = req.method ?? "GET";
  if (method !== "GET" && method !== "HEAD")
    return methodNotAllowed(res, "GET");
  const ws = safeDecode(dp[1]);
  const id = safeDecode(dp[2]);
  try {
    if (!d.workspaceExists(ws))
      throw new AgentError(`project "${ws}" does not exist`, { status: 404 });
    sendJson(res, await agentDetails(d, id, ws));
  } catch (e) {
    sendError(res, e, ws);
  }
  return true;
}

export async function toolsRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  tp: RegExpExecArray,
  d: AgentsResolved,
): Promise<true> {
  const method = req.method ?? "GET";
  if (method !== "GET" && method !== "HEAD")
    return methodNotAllowed(res, "GET");
  const ws = safeDecode(tp[1]);
  const id = safeDecode(tp[2]);
  try {
    if (!d.workspaceExists(ws))
      throw new AgentError(`project "${ws}" does not exist`, { status: 404 });
    sendJson(res, await agentTools(d, id, ws));
  } catch (e) {
    sendError(res, e, ws);
  }
  return true;
}

let LIVE: RestartLive | null = null;
export async function restartLive(): Promise<RestartLive> {
  if (LIVE) return LIVE;
  let store: Pick<NotificationStore, "add" | "remove"> | null = null;
  try {
    store = (
      await import("../notifications/notification-service.js")
    ).notificationDeps().store;
  } catch {
    /* empty */
  }
  LIVE ??= new RestartLive({ store });
  return LIVE;
}

export async function restartStatusRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<true> {
  const method = req.method ?? "GET";
  if (method !== "GET" && method !== "HEAD")
    return methodNotAllowed(res, "GET");
  if (!provenPersonOf(req)) {
    sendJson(
      res,
      {
        ok: false,
        code: "person_only",
        error: "only a signed-in person can read the agents' restart status",
      },
      403,
    );
    return true;
  }
  const live = await restartLive();
  sendJson(res, {
    agents: live.list(),
    run: live.progress(),
    wait: (await import("../ui/server/restart-queue-service.js")).loadWait(),
  });
  return true;
}

export async function staleRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: AgentsResolved,
  deps: AgentRouteDeps,
): Promise<true> {
  const method = req.method ?? "GET";
  const post = pathname === "/api/agents/restart-stale";
  if (post ? method !== "POST" : method !== "GET" && method !== "HEAD")
    return methodNotAllowed(res, post ? "POST" : "GET");
  const fresh =
    new URL(req.url ?? "/", "http://localhost").searchParams.get("fresh") ===
    "1";
  if (!post) {
    try {
      const rows = await staleAgents(d, { fresh });
      const keep = agentRowFilter(req);
      sendJson(res, {
        agents: keep ? rows.filter((r) => keep(r.workspace)) : rows,
      });
    } catch (e) {
      sendError(res, e);
    }
    return true;
  }
  const actor = auditActorOf(req);
  let what = "restart agents with out-of-date tools at their next idle";
  const audit = (detail: string, reason?: string) =>
    recordAction(
      actor,
      {
        verb: "agents",
        detail,
        ...(reason ? { outcome: "refused" as const, reason } : {}),
      },
      principalOf(req),
    );
  let claimed: { id: string; workspace: string }[] = [];
  try {
    const operator = operatorActOf(req) === "agents-restart-stale";
    if (!personOrOperator(req, "agents-restart-stale"))
      throw new AgentError("only a person can restart agents", {
        status: 403,
      });
    if (!operator) guard(actor);
    const body = await jsonBody(req);
    for (const k of Object.keys(body))
      if (k !== "only")
        throw new AgentError(
          `${k}: unknown field (restart-stale takes only: "hub")`,
          { usage: true },
        );
    if (body.only !== undefined && body.only !== "hub")
      throw new AgentError(
        `only: "hub" or nothing (got ${JSON.stringify(body.only)})`,
        { usage: true },
      );
    const live = await restartLive();
    const all = (await staleAgents(d, { fresh: true })).filter(
      (a) =>
        body.only !== "hub" ||
        a.stale.adds.length > 0 ||
        a.stale.drops.length > 0,
    );
    const list = live.claim(
      operator
        ? testBedOnly(all, (a) => {
            try {
              return agentRecord(d, a.id, a.workspace).testBed === true;
            } catch {
              return false;
            }
          })
        : all,
    );
    claimed = list;
    const already = stale.alreadyQueued(all, list, live, operator);
    what = stale.staleWhat(what, list, already);
    audit(what);
    const one = (id: string, ws: string) =>
      `restart ${id} in ${ws} (at its next idle), same conversation, for its tools`;
    const outcomes: RestartOutcome[] = [];
    let begun = false;
    const plan = await restartMany(
      d,
      list.map((a) => ({ id: a.id, workspace: a.workspace })),
      {
        ...(deps.personaWait ?? {}),
        slot: async (id) => {
          const { restartQueue } =
            await import("../ui/server/restart-queue-service.js");
          await restartQueue().add({ id, why: "tools", run: async () => true });
          return () => undefined;
        },
        onDone: (o) => {
          if (begun) live.done(o);
          else outcomes.push(o);
          if (o.outcome === "restarted") audit(one(o.id, o.workspace));
          else audit(one(o.id, o.workspace), stale.outcomeReason(o));
        },
      },
    );
    live.begin(plan);
    begun = true;
    for (const o of outcomes.splice(0)) live.done(o);
    stale.auditSkipped(plan, "for its tools", audit);
    sendJson(
      res,
      {
        ok: true,
        pending: list,
        already,
        agents: plan,
        run: live.progress(),
        wait: (
          await import("../ui/server/restart-queue-service.js")
        ).loadWait(),
      },
      202,
    );
  } catch (e) {
    audit(what, e instanceof Error ? e.message : String(e));
    sendError(res, e);
  } finally {
    (await restartLive()).release(claimed);
  }
  return true;
}

export async function mcpServersRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  rawWs: string,
  d: AgentsResolved,
): Promise<true> {
  const method = req.method ?? "GET";
  if (method !== "GET" && method !== "HEAD")
    return methodNotAllowed(res, "GET");
  const ws = safeDecode(rawWs);
  if (!ws || isServerScope(ws) || !d.workspaceExists(ws)) {
    sendJson(
      res,
      { ok: false, error: `no project "${ws}"`, code: "not_found" },
      404,
    );
    return true;
  }
  sendJson(res, { ok: true, ...projectMcpView(d, ws) });
  return true;
}

export async function eventFeedsRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  rawWs: string,
  d: AgentsResolved,
): Promise<true> {
  const method = req.method ?? "GET";
  if (method !== "GET" && method !== "HEAD" && method !== "POST")
    return methodNotAllowed(res, "GET, POST");
  const ws = safeDecode(rawWs);
  if (!ws || isServerScope(ws) || !d.workspaceExists(ws)) {
    sendJson(
      res,
      { ok: false, error: `no project "${ws}"`, code: "not_found" },
      404,
    );
    return true;
  }
  if (method === "POST") return eventFeedWrite(req, res, ws, null, d);
  const { appFeedsView } = await import("../apps/app-feed-service.js");
  sendJson(res, {
    ok: true,
    ...appFeedsView(ws),
    agents: projectAgentIds(d, ws),
  });
  return true;
}

export async function eventFeedRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  rawWs: string,
  rawName: string,
  d: AgentsResolved,
): Promise<true> {
  if ((req.method ?? "GET") !== "DELETE")
    return methodNotAllowed(res, "DELETE");
  const ws = safeDecode(rawWs);
  if (!ws || isServerScope(ws) || !d.workspaceExists(ws)) {
    sendJson(
      res,
      { ok: false, error: `no project "${ws}"`, code: "not_found" },
      404,
    );
    return true;
  }
  return eventFeedWrite(req, res, ws, safeDecode(rawName), d);
}

async function eventFeedWrite(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  ws: string,
  name: string | null,
  d: AgentsResolved,
): Promise<true> {
  const remove = name !== null;
  const actor = auditActorOf(req);
  let what = remove
    ? `remove event feed ${name} from project ${ws}`
    : `add an event feed to project ${ws}`;
  const audit = (detail: string, reason?: string) =>
    recordAction(
      actor,
      {
        verb: "agents",
        detail,
        ...(reason ? { outcome: "refused" as const, reason } : {}),
      },
      principalOf(req),
    );
  try {
    if (agentPrincipalOf(req) || actor)
      throw new AgentError(
        remove
          ? "only a person can remove a project's event feed here (an agent asks with project_event_feed_remove)"
          : "only a person can add a project's event feed here (an agent asks with project_event_feed_add)",
        { status: 403 },
      );
    let ask: Record<string, unknown> = { project: ws, name };
    if (!remove) {
      const body: unknown = await jsonBody(req);
      if (!body || typeof body !== "object" || Array.isArray(body))
        throw new AgentError("send a JSON object", { usage: true });
      for (const k of Object.keys(body))
        if (!["name", "agent", "url", "bearer", "list_url"].includes(k))
          throw new AgentError(
            `${k}: unknown field (takes name, agent, url, bearer and list_url)`,
            { usage: true },
          );
      ask = { ...body, project: ws };
    }
    const c = remove
      ? checkEventFeedRemove(d, ask)
      : await checkEventFeedAdd(d, ask);
    if (!c.ok)
      throw new AgentError(c.error, {
        status: c.error.startsWith(`project ${ws} has no event feed`)
          ? 404
          : 400,
        usage: true,
      });
    what = c.summary;
    const r = remove
      ? await runEventFeedRemove(d, { ...c.args })
      : await runEventFeedAdd(d, { ...c.args });
    if (!r.ok) throw new AgentError(r.error, { usage: true });
    audit(what);
    sendJson(res, { ok: true, project: r.project, name: r.name });
  } catch (e) {
    audit(what, e instanceof Error ? e.message : String(e));
    sendError(res, e, ws);
  }
  return true;
}

export async function mcpServerRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  rawWs: string,
  rawName: string,
  d: AgentsResolved,
): Promise<true> {
  const method = req.method ?? "GET";
  if (method !== "POST" && method !== "DELETE")
    return methodNotAllowed(res, "POST, DELETE");
  const ws = safeDecode(rawWs);
  const name = safeDecode(rawName);
  if (!ws || isServerScope(ws) || !d.workspaceExists(ws)) {
    sendJson(
      res,
      { ok: false, error: `no project "${ws}"`, code: "not_found" },
      404,
    );
    return true;
  }
  const remove = method === "DELETE";
  const actor = auditActorOf(req);
  let what = remove
    ? `remove MCP ${name} from project ${ws}'s agents`
    : `change MCP ${name} in project ${ws}'s agents`;
  const audit = (detail: string, reason?: string) =>
    recordAction(
      actor,
      {
        verb: "agents",
        detail,
        ...(reason ? { outcome: "refused" as const, reason } : {}),
      },
      principalOf(req),
    );
  try {
    if (agentPrincipalOf(req) || actor)
      throw new AgentError(
        remove
          ? "only a person can remove a project's MCP server here (an agent asks with project_mcp_remove)"
          : "only a person can change a project's MCP server here (an agent asks with project_mcp_update)",
        { status: 403 },
      );
    let ask: Record<string, unknown> = { project: ws, name };
    if (!remove) {
      const body = await jsonBody(req);
      for (const k of Object.keys(body))
        if (k !== "url" && k !== "bearer")
          throw new AgentError(`${k}: unknown field (takes url and bearer)`, {
            usage: true,
          });
      ask = { ...body, ...ask };
    }
    const c = remove
      ? checkProjectMcpRemove(d, ask)
      : checkProjectMcpUpdate(d, ask);
    if (!c.ok)
      throw new AgentError(c.error, {
        status: c.error.startsWith(`project ${ws} has no MCP server`)
          ? 404
          : 400,
        usage: true,
      });
    what = c.summary;
    const r = remove
      ? await runProjectMcpRemove(d, { ...c.args })
      : await runProjectMcpUpdate(d, { ...c.args });
    if (!r.ok) throw new AgentError(r.error, { usage: true });
    audit(what);
    sendJson(res, r);
  } catch (e) {
    audit(what, e instanceof Error ? e.message : String(e));
    sendError(res, e, ws);
  }
  return true;
}

export async function modesRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  rawWs: string,
  d: AgentsResolved,
): Promise<true> {
  const method = req.method ?? "GET";
  if (method !== "GET" && method !== "HEAD" && method !== "POST")
    return methodNotAllowed(res, "GET, POST");
  const ws = safeDecode(rawWs);
  if (!ws || isServerScope(ws) || !d.workspaceExists(ws)) {
    sendJson(
      res,
      { ok: false, error: `no project "${ws}"`, code: "not_found" },
      404,
    );
    return true;
  }
  if (method !== "POST") {
    try {
      sendJson(res, { ok: true, ...(await projectModeView(d, ws)) });
    } catch (e) {
      sendError(res, e, ws);
    }
    return true;
  }
  const actor = auditActorOf(req);
  let what = `set project ${ws}'s agents' mode`;
  const audit = (detail: string, reason?: string) =>
    recordAction(
      actor,
      {
        verb: "agents",
        detail,
        ...(reason ? { outcome: "refused" as const, reason } : {}),
      },
      principalOf(req),
    );
  try {
    if (agentPrincipalOf(req) || actor)
      throw new AgentError(
        "only a person can set a project's mode (an agent asks with project_mode)",
        { status: 403 },
      );
    guard(actor);
    const body = await jsonBody(req);
    for (const k of Object.keys(body))
      if (k !== "mode" && k !== "follow")
        throw new AgentError(`${k}: unknown field (takes mode and follow)`, {
          usage: true,
        });
    if (body.follow !== undefined && body.follow !== true)
      throw new AgentError("follow must be true when given", { usage: true });
    if (body.mode === undefined && body.follow !== true)
      throw new AgentError("give mode, follow, or both", { usage: true });
    let mode: PermissionIntent | null | undefined;
    if (body.mode !== undefined) {
      if (body.mode !== null && typeof body.mode !== "string")
        throw new AgentError("mode is ask, edits, auto or all, or null", {
          usage: true,
        });
      try {
        mode = body.mode === null ? null : checkIntent(body.mode, "mode");
      } catch (e) {
        throw new AgentError((e as Error).message, { usage: true });
      }
    }
    if (mode !== undefined) {
      let from: string;
      try {
        from = workspacePermissionOf(d, ws) ?? "none";
      } catch {
        from = "a bad value";
      }
      d.saveWorkspacePermission(ws, mode);
      what = `set project ${ws}'s mode: ${from} → ${mode ?? "none"}`;
      audit(what);
    }
    const followed = body.follow === true ? followProjectMode(d, ws) : [];
    for (const o of followed)
      audit(
        `${o.agent} follows project ${ws}'s mode now (its own setting, ${o.mode}, cleared)`,
      );
    void applyModesNow();
    sendJson(res, {
      ok: true,
      followed: followed.map((o) => o.agent),
      ...(await projectModeView(d, ws)),
    });
  } catch (e) {
    audit(what, e instanceof Error ? e.message : String(e));
    sendError(res, e, ws);
  }
  return true;
}

export async function helpersRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  hp: RegExpExecArray,
  d: AgentsResolved,
): Promise<true> {
  const method = req.method ?? "GET";
  if (method !== "GET" && method !== "HEAD")
    return methodNotAllowed(res, "GET");
  const ws = safeDecode(hp[1]);
  const id = safeDecode(hp[2]);
  const helper = hp[3] === undefined ? undefined : safeDecode(hp[3]);
  try {
    if (!d.workspaceExists(ws))
      throw new AgentError(`project "${ws}" does not exist`, { status: 404 });
    if (helper === undefined) {
      const r = await agentHelpers(d, id, ws);
      const all =
        new URL(req.url ?? "/", "http://localhost").searchParams.get("all") ===
        "1";
      sendJson(res, {
        agent: r.rec.id,
        workspace: ws,
        supported: r.supported,
        live: r.live,
        helpers: r.helpers,
        clearedCount: r.cleared.length,
        ...(r.clearedAt !== undefined ? { clearedAt: r.clearedAt } : {}),
        ...(all ? { cleared: r.cleared } : {}),
        note: r.note,
      });
      return true;
    }
    const q = new URL(req.url ?? "/", "http://localhost").searchParams;
    const limit = Number(q.get("limit") ?? "") || undefined;
    sendJson(res, await agentHelperTranscript(d, id, helper, ws, limit));
  } catch (e) {
    sendError(res, e, ws);
  }
  return true;
}

export async function conversationRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  match: RegExpExecArray,
  d: AgentsResolved,
): Promise<true> {
  const method = req.method ?? "GET";
  if (method !== "GET" && method !== "HEAD")
    return methodNotAllowed(res, "GET");
  const ws = safeDecode(match[1]);
  try {
    if (!d.workspaceExists(ws))
      throw new AgentError(`project "${ws}" does not exist`, { status: 404 });
    const id = safeDecode(match[2]);
    const q = new URL(req.url ?? "/", "http://localhost").searchParams;
    const page = readAgentConversation(d, id, ws, q);
    sendJson(res, { agent: id, workspace: ws, ...page });
  } catch (e) {
    sendError(res, e, ws);
  }
  return true;
}

export function workspacePermissionField(
  d: AgentsResolved,
  ws: string,
): { workspacePermission?: string } {
  try {
    const p = workspacePermissionOf(d, ws);
    return p ? { workspacePermission: p } : {};
  } catch {
    return {};
  }
}

function agentUploads(d: AgentsResolved, rec: AgentRecord): string | null {
  const sid = rec.session?.id;
  if (!sid || !UPLOAD_SESSION_RE.test(sid)) return null;
  let set = UPLOAD_DEFAULTS;
  try {
    set = readAgentsConfig().uploads ?? UPLOAD_DEFAULTS;
  } catch {
    /* empty */
  }
  return path.join(uploadsRoot(set, d.stateDir()), sid);
}

export function agentFence(d: AgentsResolved, rec: AgentRecord): PathFence {
  const up = agentUploads(d, rec);
  let deny: readonly string[] = FILE_DENY_DEFAULTS;
  try {
    deny = readAgentsConfig().files?.deny ?? FILE_DENY_DEFAULTS;
  } catch {
    /* empty */
  }
  return {
    home: d.env.HOME || os.homedir(),
    stateDir: d.stateDir(),
    ...(up ? { uploads: up } : {}),
    deny,
  };
}

function holdsProjects(d: AgentsResolved, dir: string): boolean {
  const real = (p: string) => {
    try {
      return fs.realpathSync(p);
    } catch {
      return path.resolve(p);
    }
  };
  const at = real(dir);
  const home = d.env.HOME || os.homedir();
  if (home && at === real(home)) return true;
  const under = (p: string) => {
    const rel = path.relative(at, real(p));
    return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
  };
  for (const ws of d.workspaceNames())
    try {
      if (d.workspaceFolders(ws).under.some(under)) return true;
    } catch {
      /* empty */
    }
  return false;
}

export function agentRoots(
  d: AgentsResolved,
  rec: AgentRecord,
  ws: string,
): string[] {
  const roots: string[] = [];
  try {
    roots.push(d.workspaceDir(ws));
  } catch {
    /* empty */
  }
  if (!holdsProjects(d, rec.cwd)) roots.push(rec.cwd);
  const up = agentUploads(d, rec);
  if (up) roots.push(up);
  return roots.filter(Boolean);
}

export function agentMoveOf(v: unknown): AgentMove | null {
  if (v === "up" || v === "down" || v === "top" || v === "bottom") return v;
  if (typeof v === "number") return Number.isInteger(v) && v >= 1 ? v : null;
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const keys = Object.keys(v);
  const id = (v as Record<string, unknown>)[keys[0]];
  if (keys.length !== 1 || typeof id !== "string" || !id) return null;
  if (keys[0] === "before") return { before: id };
  if (keys[0] === "after") return { after: id };
  return null;
}
