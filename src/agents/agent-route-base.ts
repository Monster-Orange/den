import * as http from "http";
import {
  AgentError,
  NOT_IN_WORKSPACE,
  checkRepoName,
  resolveAgentsDeps,
} from "./agent-ops.js";
import type { AgentsDeps, AgentsResolved, Started } from "./agent-ops.js";
import { HostError } from "../sessions/client.js";
import { agentSessionName } from "../shared/agents/session-name.js";
import {
  conversationFolders,
  listWorkspaceServices,
  readWorkspacesFile,
  resolveWorkspaceDir,
} from "../projects/environment-manager/workspaces.js";
import { agentServiceFolders } from "../projects/environment-manager/local-checkout.js";
import { getReposRoot } from "../shared/den-config.js";
import { getStateDir } from "../shared/paths.js";
import { readBody, sendJson } from "../ui/server/http-helpers.js";
import { readCatalog } from "../projects/environment-manager/catalog.js";

export interface AgentRouteDeps {
  agents?: AgentsDeps;
  instruction?: { quietMs?: number; maxMs?: number };
  personaWait?: { pollMs?: number; maxMs?: number };
  hubStatus?: () => Promise<import("../hub-link/hub.js").HubStatus>;
  hubGithub?: () => Promise<
    | { orgs: import("../hub-link/hub-project-sync.js").OrgCoverage[] }
    | { error: string }
    | null
  >;
  projectSync?: import("../hub-link/hub-project-sync.js").ProjectSync;
  hubDeliveries?: { restart(): void; stop(): void };
  hubConnect?: import("../hub-link/hub-connect.js").HubConnect;
  hubProject?: Partial<
    import("../hub-link/hub-project-routes.js").HubProjectRouteDeps
  >;
}

export const ONCE_ACTIONS = new Set([
  "stop",
  "resume",
  "fresh",
  "relaunch",
  "restart",
  "handoff",
]);
export const inFlightActions = new Map<
  string,
  Promise<{ status: number; body: string }>
>();
export const MAX_BODY = 32 * 1024;
export const MANY_BODY = 64 * 1024;
export const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

const NO_TTY = { isTTY: false } as NodeJS.WriteStream;

export async function deliveriesService(): Promise<{
  restart(): void;
  stop(): void;
}> {
  const m = await import("../hub-link/hub-delivery-service.js");
  return { restart: m.restartDeliveries, stop: m.stopDeliveries };
}

export function webDeps(over: AgentsDeps = {}): AgentsResolved {
  return resolveAgentsDeps({
    stateDir: () => getStateDir(),
    workspaceExists: (ws) => Boolean(readWorkspacesFile().workspaces[ws]),
    workspaceDir: (ws) => {
      const cfg = readWorkspacesFile().workspaces[ws];
      if (!cfg) throw new AgentError(`project "${ws}" does not exist`);
      return resolveWorkspaceDir(ws, cfg, getReposRoot());
    },
    ...(over.workspaceDir
      ? {}
      : {
          workspaceFolders: (ws: string) => {
            const cfg = readWorkspacesFile().workspaces[ws];
            if (!cfg) throw new AgentError(`project "${ws}" does not exist`);
            return conversationFolders(ws, cfg, getReposRoot(), readCatalog());
          },
        }),
    workspaceServices: (ws) => {
      const cfg = readWorkspacesFile().workspaces[ws];
      if (!cfg) return [];
      const catalog = readCatalog();
      return agentServiceFolders(
        listWorkspaceServices(cfg, catalog, ws),
        cfg,
        catalog,
        getReposRoot(),
      );
    },
    stdout: NO_TTY,
    out: () => undefined,
    err: () => undefined,
    ...over,
  });
}

export function sendError(
  res: http.ServerResponse,
  e: unknown,
  ws?: string,
): void {
  if (e instanceof AgentError) {
    const error =
      e.code === NOT_IN_WORKSPACE && ws
        ? `no agent here in project ${ws}`
        : e.message;
    sendJson(
      res,
      {
        ok: false,
        error,
        ...(e.code && e.code !== NOT_IN_WORKSPACE ? { code: e.code } : {}),
        ...(e.hints.length ? { hints: e.hints } : {}),
        ...(e.running ? { running: e.running } : {}),
        ...(e.job ? { job: e.job } : {}),
        ...(e.quarantined ? { quarantined: e.quarantined } : {}),
      },
      e.status,
    );
    return;
  }
  if (e instanceof HostError) {
    sendJson(
      res,
      {
        ok: false,
        error: e.message,
        code: e.code === "spawn" ? "pty_open" : "session_host",
      },
      e.code === "cap" ? 429 : 503,
    );
    return;
  }
  throw e;
}

function sessionTitleOf(
  rec: Started["rec"],
  d: AgentsResolved,
): { sessionTitle?: string } {
  const n = agentSessionName(rec, d.stateDir());
  return n ? { sessionTitle: n } : {};
}

export function onSignIn(rec: { signIn?: { label: string } }): string {
  return rec.signIn ? `; on ${rec.signIn.label}` : "";
}

export function restarted(
  what: string,
  s: { already?: { at: string } },
): string {
  return s.already
    ? `${what}: already restarted by another request at ${s.already.at}`
    : what;
}

const EARLY_LINES_SAID = 3;

export function earlyExitAnswer(
  id: string,
  early: NonNullable<Started["early"]>,
  warnings: readonly string[] = [],
): Record<string, unknown> {
  const code = early.exitCode === undefined ? "" : ` (exit ${early.exitCode})`;
  const last = early.tail.slice(-EARLY_LINES_SAID);
  const said = last.length
    ? `. Its last ${last.length === 1 ? "line" : `${last.length} lines`}: ${last.join(" / ")}`
    : ". It printed nothing";
  return {
    ok: false,
    error: `agent ${id} exited at once${code}${said}`,
    code: "exited_at_once",
    ...(early.exitCode === undefined ? {} : { exitCode: early.exitCode }),
    tail: early.tail,
    session: early.sessionName,
    ...(warnings.length ? { warnings } : {}),
  };
}

export function sendStarted(
  res: http.ServerResponse,
  s: Started & { fresh?: boolean },
  d: AgentsResolved,
  extra: Record<string, unknown> = {},
): void {
  if (s.early) {
    sendJson(res, earlyExitAnswer(s.rec.id, s.early, s.warnings), 502);
    return;
  }
  sendJson(res, {
    ok: true,
    agent: {
      id: s.rec.id,
      persona: s.rec.persona,
      runtime: s.rec.runtime,
      workspace: s.rec.workspace,
      cwd: s.rec.cwd,
      session: s.rec.sessionName,
      sessionId: s.info.ref.id,
      startedAt: s.rec.startedAt,
      ...(s.rec.model ? { model: s.rec.model } : {}),
      ...(s.rec.version ? { version: s.rec.version } : {}),
      ...(s.rec.permission ? { permission: s.rec.permission } : {}),
      ...(s.rec.overrides?.length ? { overrides: s.rec.overrides } : {}),
      ...(s.rec.displayName ? { displayName: s.rec.displayName } : {}),
      ...sessionTitleOf(s.rec, d),
    },
    ...(s.fresh ? { fresh: true } : {}),
    ...(s.warnings.length ? { warnings: s.warnings } : {}),
    ...extra,
  });
}

interface StartBody {
  persona?: string;
  runtime?: string;
  model?: string;
  id?: string;
  version?: string;
  permission?: string;
  allow?: unknown;
  instruction?: unknown;
  name?: unknown;
  folder?: string;
  repo?: string | null;
}

const START_KEYS = [
  "persona",
  "runtime",
  "model",
  "id",
  "version",
  "permission",
  "allow",
  "instruction",
  "name",
  "folder",
  "repo",
];

export async function startBody(req: http.IncomingMessage): Promise<StartBody> {
  const raw = await readBody(req).catch(() => "");
  if (raw.length > MAX_BODY)
    throw new AgentError("request too large", { status: 413, usage: true });
  let v: unknown;
  try {
    v = JSON.parse(raw || "{}");
  } catch {
    throw new AgentError("invalid JSON", { usage: true });
  }
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new AgentError("the body must be a JSON object", { usage: true });
  const o = v as Record<string, unknown>;
  for (const k of Object.keys(o))
    if (!START_KEYS.includes(k))
      throw new AgentError(
        `${k}: unknown field (a start takes ${START_KEYS.join(", ")})`,
        { usage: true },
      );
  const out: Record<string, unknown> = {};
  for (const k of [
    "persona",
    "runtime",
    "model",
    "id",
    "version",
    "permission",
  ]) {
    const x = o[k];
    if (x === undefined || x === null || x === "") continue;
    if (typeof x !== "string")
      throw new AgentError(`${k} must be a string`, { usage: true });
    if (x.length > 128 || /[^\x21-\x7e]/.test(x))
      throw new AgentError(
        `${k} must be a short name (no spaces or control characters)`,
        {
          usage: true,
        },
      );
    out[k] = x;
  }
  if (o.allow !== undefined && o.allow !== null) out.allow = o.allow;
  if (o.instruction !== undefined) out.instruction = o.instruction;
  if (o.name !== undefined && o.name !== null && o.name !== "")
    out.name = o.name;
  if (o.folder !== undefined && o.folder !== null && o.folder !== "") {
    if (typeof o.folder !== "string" || o.folder.length > 4096)
      throw new AgentError("folder must be a path", { usage: true });
    out.folder = o.folder;
  }
  if (o.repo === null || o.repo === "") out.repo = null;
  else if (o.repo !== undefined) out.repo = checkRepoName(o.repo);
  return out as StartBody;
}
