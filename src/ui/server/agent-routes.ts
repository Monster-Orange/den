import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import {
  checkIntent,
  type PermissionIntent,
} from "../../shared/agents/permissions.js";
import {
  agentsModeCheckSeconds,
  agentsTrustCheckSeconds,
  configuredRemoveStoppedAfter,
  getReposRoot,
  readAgentsConfig,
  readMcpConfig,
  uiConsoleCheckSeconds,
  uiRestartWaitSeconds,
} from "../../shared/den-config.js";
import {
  CONSOLE_AWAY_FILE,
  consoleOwnerUid,
  stepConsole,
  type ConsoleBack,
} from "../../shared/console-away.js";
import type { AgentMove } from "../../shared/agents/order.js";
import type { AgentRecord } from "../../shared/agents/records.js";
import { sayToAgent } from "./agent-say.js";
import {
  rememberOperatorShell,
  testBedOnly,
} from "../../shared/test-operator.js";
import { clearAgentCompacting } from "./context-watch-service.js";
import { isServerScope } from "../../shared/agents/server-agent.js";
import { FIXTURE_MODES } from "../../shared/fixture-person.js";
import {
  readWorkspacesFile,
  conversationFolders,
  listWorkspaceServices,
  resolveWorkspaceDir,
} from "../../shared/environment-manager/workspaces.js";
import { readCatalog } from "../../shared/environment-manager/catalog.js";
import { getStateDir } from "../../shared/paths.js";
import { HostError } from "../../shared/sessions/client.js";
import { resolveWorkspaceInput } from "../../shared/environment-manager/workspaces.js";
import {
  AgentError,
  defaultId,
  agentRecord,
  checkInstruction,
  createPersona,
  deletePersona,
  listAgents,
  agentDetails,
  agentTools,
  restartAgent,
  restartMany,
  restartOutcomeOf,
  restartWaitOf,
  type RestartOutcome,
  restartStateOf,
  staleAgents,
  agentHelpers,
  agentHelperTranscript,
  listPersonas,
  personaDetail,
  registries,
  sendFirstInstruction,
  startPlainSession,
  updatePersona,
  listRuntimes,
  markInterrupted,
  runningAgentIds,
  busyAgentHolds,
  resumeAfterHostRestart,
  agentsOfSessions,
  endedAfterHostRestart,
  noteNotBackAfterHostRestart,
  modeCheck,
  modeRestartDetail,
  skillPackCheck,
  skillPackRestartDetail,
  cancelStalePersonaChanges,
  NOT_IN_WORKSPACE,
  pruneStopped,
  removeAgent,
  renameAgent,
  moveAgent,
  setAgentRepo,
  orderAgent,
  checkRepoName,
  workspaceRepoFolders,
  migrateAgentLinksPaced,
  removeStopped,
  restoreAgents,
  resumeInterrupted,
  setRuntimePath,
  resolveAgentsDeps,
  importAgent,
  changePersona,
  listConversations,
  relaunchAgent,
  resumeOrRelaunch,
  keepAgentConversation,
  setAgentFolder,
  setAgentPermission,
  setAgentResumeOnRestart,
  clearAgentHelpers,
  askForHandoff,
  rotationChoices,
  rotationSettings,
  setRotationSetting,
  rotationTick,
  exitTick,
  trustTick,
  TRUST_DECLINED,
  TRUST_WAITING,
  undoUnbegunRelaunches,
  ROTATION_TICK_MS,
  startAgent,
  startFresh,
  stopAgent,
  type AgentsDeps,
  type AgentsResolved,
  type Started,
  FRESH_NOTE,
  freshNote,
  workspacePermissionOf,
  followProjectMode,
  projectModeView,
  projectMcpView,
  checkProjectMcpRemove,
  runProjectMcpRemove,
  checkEventFeedAdd,
  runEventFeedAdd,
  checkEventFeedRemove,
  runEventFeedRemove,
  projectAgentIds,
  checkProjectMcpUpdate,
  runProjectMcpUpdate,
} from "../cli/agent-ops.js";
import { agentSessionName } from "../../shared/agents/session-name.js";
import type { NotificationStore } from "../../shared/notifications.js";
import { RestartLive } from "./restart-live.js";
import { recordAction } from "./audit.js";
import {
  agentFile,
  agentPathLinks,
  attachmentHeader,
  MAX_PATHS,
  type PathFence,
} from "./agent-paths.js";
import {
  uploadsRoot,
  UPLOAD_DEFAULTS,
  UPLOAD_SESSION_RE,
} from "../../shared/agents/uploads.js";
import { FILE_DENY_DEFAULTS } from "../../shared/agents/file-deny.js";
import {
  agentPrincipalOf,
  agentRowFilter,
  auditActorOf,
  notAPersonOf,
  fixturePersonOf,
  provenPersonOf,
  operatorActOf,
  personOrOperator,
  principalOf,
} from "./request-guard.js";
import {
  AGENT_IMPORT_HELD,
  agentImportRefusal,
  agentResumeRefusal,
} from "./agent-resume-grant.js";
import { readBody, sendJson } from "./http-helpers.js";
import { sitePage } from "./ui-assets.js";
import { product } from "../../shared/product.js";
import type { Actor } from "../../shared/agent-actor.js";
import { noteCapsHeld } from "./cap-bell.js";
import {
  HOST_RESTART_ACTION,
  HOST_RESTART_TITLE,
  writeHostRefreshState,
  type HostRefreshState,
} from "../../shared/sessions/host-refresh-state.js";

export interface AgentRouteDeps {
  agents?: AgentsDeps;
  instruction?: { quietMs?: number; maxMs?: number };
  personaWait?: { pollMs?: number; maxMs?: number };
  hubStatus?: () => Promise<import("../../shared/hub.js").HubStatus>;
  hubGithub?: () => Promise<
    | { orgs: import("../../shared/hub/hub-project-sync.js").OrgCoverage[] }
    | { error: string }
    | null
  >;
  projectSync?: import("../../shared/hub/hub-project-sync.js").ProjectSync;
  hubDeliveries?: { restart(): void; stop(): void };
  hubConnect?: import("./hub-connect.js").HubConnect;
  hubProject?: Partial<import("./hub-project-routes.js").HubProjectRouteDeps>;
}

const AGENTS_PATH =
  /^\/api\/workspaces\/([^/]+)\/agents(?:\/([^/]+)\/(stop|resume|fresh|relaunch|remove|name|paths|persona|keep|settings|mode|handoff|clear-helpers|compacting-clear|restart|link|move|folder|file|say|order))?$/;

const MODES_PATH = /^\/api\/workspaces\/([^/]+)\/agent-modes$/;
const MCP_SERVERS_PATH = /^\/api\/workspaces\/([^/]+)\/mcp-servers$/;
const EVENT_FEEDS_PATH = /^\/api\/workspaces\/([^/]+)\/event-feeds$/;
const EVENT_FEED_PATH = /^\/api\/workspaces\/([^/]+)\/event-feeds\/([^/]+)$/;
const MCP_SERVER_PATH = /^\/api\/workspaces\/([^/]+)\/mcp-servers\/([^/]+)$/;

const HELPERS_PATH =
  /^\/api\/workspaces\/([^/]+)\/agents\/([^/]+)\/helpers(?:\/([^/]+))?$/;
const DETAILS_PATH = /^\/api\/workspaces\/([^/]+)\/agents\/([^/]+)\/details$/;
const TOOLS_PATH = /^\/api\/workspaces\/([^/]+)\/agents\/([^/]+)\/tools$/;
const RUNTIME_PATH = /^\/api\/agents\/runtimes\/([^/]+)\/path$/;
const PERSONA_PATH = /^\/api\/personas\/([^/]+)$/;
const PLAIN_PATH = /^\/api\/workspaces\/([^/]+)\/sessions$/;

const ONCE_ACTIONS = new Set([
  "stop",
  "resume",
  "fresh",
  "relaunch",
  "restart",
  "handoff",
]);
const inFlightActions = new Map<
  string,
  Promise<{ status: number; body: string }>
>();
const CONVERSATIONS_PATH =
  /^\/api\/workspaces\/([^/]+)\/conversations(?:\/([^/]+)\/import)?$/;
const MAX_BODY = 32 * 1024;
const MANY_BODY = 64 * 1024;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

const NO_TTY = { isTTY: false } as NodeJS.WriteStream;

async function deliveriesService(): Promise<{ restart(): void; stop(): void }> {
  const m = await import("./hub-delivery-service.js");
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
            return conversationFolders(ws, cfg, getReposRoot());
          },
        }),
    workspaceServices: (ws) => {
      const cfg = readWorkspacesFile().workspaces[ws];
      if (!cfg) return [];
      return listWorkspaceServices(cfg, readCatalog(), ws).map((r) => ({
        address: r.address,
        path: r.repoPath,
      }));
    },
    stdout: NO_TTY,
    out: () => undefined,
    err: () => undefined,
    ...over,
  });
}

function sendError(res: http.ServerResponse, e: unknown, ws?: string): void {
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

function restarted(what: string, s: { already?: { at: string } }): string {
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

function sendStarted(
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

async function startBody(req: http.IncomingMessage): Promise<StartBody> {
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

export async function handleAgentRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: AgentRouteDeps = {},
): Promise<boolean> {
  const m = AGENTS_PATH.exec(pathname);
  const rp = RUNTIME_PATH.exec(pathname);
  const pp = PERSONA_PATH.exec(pathname);
  const plain = PLAIN_PATH.exec(pathname);
  const conv = CONVERSATIONS_PATH.exec(pathname);
  const many =
    pathname === "/api/agents/clear-stopped" ||
    pathname === "/api/agents/restore" ||
    pathname === "/api/agents/resume-interrupted";
  if (pathname === "/api/agents/rotation")
    return rotationRoute(req, res, webDeps(deps.agents));
  const mp = MODES_PATH.exec(pathname);
  if (mp) return modesRoute(req, res, mp[1], webDeps(deps.agents));
  const mcpp = MCP_SERVERS_PATH.exec(pathname);
  if (mcpp) return mcpServersRoute(req, res, mcpp[1], webDeps(deps.agents));
  const efp = EVENT_FEEDS_PATH.exec(pathname);
  if (efp) return eventFeedsRoute(req, res, efp[1], webDeps(deps.agents));
  const ef1 = EVENT_FEED_PATH.exec(pathname);
  if (ef1)
    return eventFeedRoute(req, res, ef1[1], ef1[2], webDeps(deps.agents));
  const mcp1 = MCP_SERVER_PATH.exec(pathname);
  if (mcp1)
    return mcpServerRoute(req, res, mcp1[1], mcp1[2], webDeps(deps.agents));
  const hp = HELPERS_PATH.exec(pathname);
  if (hp) return helpersRoute(req, res, hp, webDeps(deps.agents));
  const dp = DETAILS_PATH.exec(pathname);
  if (dp) return detailsRoute(req, res, dp, webDeps(deps.agents));
  const tp = TOOLS_PATH.exec(pathname);
  if (tp) return toolsRoute(req, res, tp, webDeps(deps.agents));
  if (pathname === "/api/agents/restart-status")
    return restartStatusRoute(req, res);
  if (
    pathname === "/api/agents/stale" ||
    pathname === "/api/agents/restart-stale"
  )
    return staleRoute(req, res, pathname, webDeps(deps.agents), deps);
  if (pathname.endsWith("/hub-project")) {
    const { HUB_PROJECT_ROUTE, hubProjectRoute } =
      await import("./hub-project-routes.js");
    const hub = HUB_PROJECT_ROUTE.exec(pathname);
    if (hub) return hubProjectRoute(req, res, hub[1], deps.hubProject);
  }
  if (pathname.endsWith("/hub-rename")) {
    const m = await import("./hub-rename-routes.js");
    const hit = m.HUB_RENAME_ROUTE.exec(pathname);
    if (hit)
      return m.hubRenameRoute(req, res, hit[1], await m.defaultHubRenameDeps());
  }
  if (pathname.endsWith("/hub-create")) {
    const m = await import("./hub-create-routes.js");
    const hit = m.HUB_CREATE_ROUTE.exec(pathname);
    if (hit)
      return m.hubCreateRoute(req, res, hit[1], await m.defaultHubCreateDeps());
  }
  if (pathname === "/api/hub/link-suggestions") {
    const [la, audit, guard] = await Promise.all([
      import("./hub-link-all-routes.js"),
      import("./audit.js"),
      import("./request-guard.js"),
    ]);
    return la.hubLinkAllRoute(
      req,
      res,
      await la.defaultLinkAllDeps(
        `Link projects to Hub (${guard.principalOf(req) ?? "person"})`,
        (line) =>
          audit.recordAction(
            guard.auditActorOf(req),
            { verb: "hub-link", detail: line.slice(0, 400) },
            guard.principalOf(req),
          ),
      ),
    );
  }
  if (pathname === "/api/hub/groups") {
    const m = await import("./hub-groups-routes.js");
    return m.hubGroupsRoute(req, res, await m.defaultHubGroupsDeps());
  }
  if (pathname === "/api/hub/connect-review") {
    const [rv, audit, guard] = await Promise.all([
      import("./hub-connect-review.js"),
      import("./audit.js"),
      import("./request-guard.js"),
    ]);
    return rv.hubReviewRoute(
      req,
      res,
      await rv.defaultHubReviewDeps((line) =>
        audit.recordAction(
          guard.auditActorOf(req),
          { verb: "hub-link", detail: line.slice(0, 400) },
          guard.principalOf(req),
        ),
      ),
      `Settings › Hub, Connect's review (${guard.principalOf(req) ?? "person"})`,
    );
  }
  if (pathname === "/api/hub/names-check") {
    const m = await import("./hub-names-routes.js");
    return m.hubNamesRoute(req, res, await m.defaultHubNamesDeps());
  }
  if (pathname === "/api/hub/github" || pathname === "/api/hub/sync") {
    const svc = await import("./hub-sync-service.js");
    const method = req.method ?? "GET";
    if (pathname === "/api/hub/github") {
      if (method !== "GET" && method !== "HEAD")
        return methodNotAllowed(res, "GET");
      const c = await (deps.hubGithub ?? svc.githubCoverage)();
      sendJson(
        res,
        c === null ? { connected: false, orgs: [] } : { connected: true, ...c },
      );
      return true;
    }
    if (method !== "POST") return methodNotAllowed(res, "POST");
    const sync = deps.projectSync ?? svc.projectSync();
    sendJson(res, { ok: true, last: await sync.now() });
    return true;
  }
  if (pathname === "/api/hub") {
    const method = req.method ?? "GET";
    if (method !== "GET" && method !== "HEAD")
      return methodNotAllowed(res, "GET");
    const { hubStatus } = await import("../../shared/hub.js");
    const { hubTokenRotation } = await import("./hub-connect.js");
    const st = await (
      deps.hubStatus ?? (() => hubStatus({ rotation: hubTokenRotation() }))
    )();
    const rail =
      new URL(req.url ?? "/", "http://localhost").searchParams.get("rail") ===
      "1";
    const last = rail
      ? null
      : (deps.hubConnect ?? defaultConnect)?.lastResult();
    const { hubEditions } = await import("../../shared/hub/hub-editions.js");
    const { readDenConfig } = await import("../../shared/den-config.js");
    let editions = null;
    try {
      editions = hubEditions(readDenConfig().hub_editions);
    } catch {
      editions = null;
    }
    const tell = await import("../../shared/hub/hub-den-url.js");
    const denUrl = tell.denUrlTellProblem(tell.readDenUrlTell(getStateDir()));
    const hs = await import("./hub-switch.js");
    const { readUserConfig } = await import("../../shared/den-config.js");
    const swDeps = await hs.hubSwitchDeps();
    const was = hs.readHubSwitch(swDeps.stateDir);
    const sw = hs.liveHubSwitch({
      ...swDeps,
      days: hs.switchDays((readUserConfig() as Record<string, unknown>).hub),
    });
    const sf = await import("../../shared/state-folder.js");
    const next = rail ? null : sf.takeConnectNext(getStateDir());
    const out = {
      ...st,
      ...(next ? { connectNext: next } : {}),
      ...(editions ? { editions } : {}),
      ...(denUrl ? { denUrl } : {}),
      ...(sw ? { switching: { to: sw.to, from: sw.from } } : {}),
      ...(was && !sw ? { switchEnded: { to: was.to } } : {}),
    };
    sendJson(res, last ? { ...out, connect: last } : out);
    return true;
  }
  if (
    pathname === "/api/hub/connect" ||
    pathname === "/api/hub/disconnect" ||
    pathname === "/hub/callback"
  )
    return hubConnectRoute(req, res, pathname, deps);
  if (
    pathname !== "/api/personas" &&
    pathname !== "/api/agents/runtimes" &&
    !m &&
    !rp &&
    !pp &&
    !plain &&
    !conv &&
    !many
  )
    return false;
  const method = req.method ?? "GET";
  const d = webDeps(deps.agents);

  if (pp) return personaRoute(req, res, safeDecode(pp[1]), d);
  if (plain) return plainSession(req, res, safeDecode(plain[1]), d);
  if (conv)
    return conversations(
      req,
      res,
      safeDecode(conv[1]),
      conv[2] === undefined ? undefined : safeDecode(conv[2]),
      d,
    );
  if (pathname === "/api/personas" && method === "POST")
    return personaRoute(req, res, null, d);

  if (rp) return runtimePath(req, res, safeDecode(rp[1]), d);
  if (many) return manyAgents(req, res, pathname, d);
  if (!m) {
    if (method !== "GET" && method !== "HEAD")
      return methodNotAllowed(
        res,
        pathname === "/api/personas" ? "GET, POST" : "GET",
      );
    try {
      const ws = queryWorkspace(req, d);
      const runtimes = await listRuntimes(d, ws);
      sendJson(res, {
        ...(pathname === "/api/personas"
          ? { personas: listPersonas(d, ws), ...registries(d) }
          : {}),
        ...(pathname === "/api/personas" && ws
          ? {
              startsAs: Object.fromEntries(
                listPersonas(d, ws).flatMap((p) => {
                  try {
                    return [[p.id, defaultId(d.stateDir(), p.id, ws)]];
                  } catch {
                    return [];
                  }
                }),
              ),
            }
          : {}),
        runtimes,
        ...(pathname === "/api/personas" && ws
          ? { repos: [...workspaceRepoFolders(d, ws).keys()].sort() }
          : {}),
        ...(ws ? { workspace: ws } : {}),
        ...(ws ? workspacePermissionField(d, ws) : {}),
        userConfig: d.userConfigFile(),
      });
    } catch (e) {
      sendError(res, e);
    }
    return true;
  }

  let ws: string;
  try {
    ws = decodeURIComponent(m[1]);
  } catch {
    sendJson(res, { ok: false, error: "not a project name" }, 400);
    return true;
  }
  const id = m[2] === undefined ? undefined : safeDecode(m[2]);
  const action = m[3] as
    | "stop"
    | "resume"
    | "fresh"
    | "relaunch"
    | "remove"
    | "name"
    | "paths"
    | "persona"
    | "keep"
    | "settings"
    | "mode"
    | "handoff"
    | "clear-helpers"
    | "compacting-clear"
    | "link"
    | "move"
    | "folder"
    | "restart"
    | "file"
    | "say"
    | "order"
    | undefined;

  if (method === "POST" && id && action && ONCE_ACTIONS.has(action)) {
    const key = `${ws}\0${id}\0${action}`;
    const first = inFlightActions.get(key);
    if (first) {
      const r = await first;
      sendJson(res, JSON.parse(r.body || "{}"), r.status);
      return true;
    }
    let settle!: (r: { status: number; body: string }) => void;
    inFlightActions.set(key, new Promise((r) => (settle = r)));
    const end = res.end.bind(res) as (...a: unknown[]) => http.ServerResponse;
    let done = false;
    const finish = (body: string) => {
      if (done) return;
      done = true;
      inFlightActions.delete(key);
      settle({ status: res.statusCode, body });
    };
    res.end = ((...a: unknown[]) => {
      const c = a[0];
      finish(
        typeof c === "string" ? c : Buffer.isBuffer(c) ? c.toString() : "",
      );
      return end(...a);
    }) as typeof res.end;
    res.on("close", () => finish("{}"));
  }

  if (!action && method === "GET") {
    try {
      if (!d.workspaceExists(ws))
        throw new AgentError(`project "${ws}" does not exist`, {
          status: 404,
        });
      sendJson(res, {
        workspace: ws,
        agents: await listAgents(d, ws, { startHost: false }),
        maxConcurrent: d.maxConcurrent(),
      });
    } catch (e) {
      sendError(res, e, ws);
    }
    return true;
  }
  if (action === "paths") {
    if (method !== "GET" && method !== "HEAD")
      return methodNotAllowed(res, "GET");
    try {
      const rec = agentRecord(d, id!, ws);
      const given = new URL(
        req.url ?? "/",
        "http://localhost",
      ).searchParams.getAll("p");
      if (given.length > MAX_PATHS)
        throw new AgentError(`at most ${MAX_PATHS} paths at once`, {
          usage: true,
        });
      sendJson(res, {
        paths: agentPathLinks(
          given,
          rec.cwd,
          agentRoots(d, rec, ws),
          agentFence(d, rec),
        ),
      });
    } catch (e) {
      sendError(res, e, ws);
    }
    return true;
  }
  if (action === "file") {
    if (method !== "GET" && method !== "HEAD")
      return methodNotAllowed(res, "GET");
    try {
      const rec = agentRecord(d, id!, ws);
      const given =
        new URL(req.url ?? "/", "http://localhost").searchParams.get("p") ?? "";
      const file = given
        ? agentFile(given, rec.cwd, agentRoots(d, rec, ws), agentFence(d, rec))
        : null;
      const audit = (detail: string, reason?: string) =>
        recordAction(
          auditActorOf(req),
          {
            verb: "download",
            detail,
            targetWorkspace: ws,
            ...(reason ? { outcome: "refused" as const, reason } : {}),
          },
          principalOf(req),
        );
      if (!file) {
        audit(`${rec.id}: ${given.slice(0, 300)}`, "not_found");
        sendJson(
          res,
          {
            ok: false,
            error: `${given || "(no path)"} is not a file in ${rec.id}'s project or uploads`,
            code: "not_found",
          },
          404,
        );
        return true;
      }
      const size = fs.statSync(file).size;
      audit(`${rec.id}: ${file} (${size} bytes)`);
      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": attachmentHeader(file),
        "Content-Length": String(size),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      if (method === "HEAD") {
        res.end();
        return true;
      }
      const stream = fs.createReadStream(file);
      stream.on("error", () => res.destroy());
      stream.pipe(res);
    } catch (e) {
      sendError(res, e, ws);
    }
    return true;
  }
  if (method !== "POST")
    return methodNotAllowed(res, action ? "POST" : "GET, POST");

  const actor = auditActorOf(req);
  const verb = action ?? "start";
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
  let what = `${verb} ${id ?? "?"} in ${ws}`;
  try {
    const opAct = operatorActOf(req);
    const fixtureRestart = verb === "restart" && !opAct && fixturePersonOf(req);
    const fixtureMode = verb === "mode" && !opAct && fixturePersonOf(req);
    if (
      opAct === "agent-say" ||
      opAct === "agent-relaunch" ||
      opAct === "agent-restart" ||
      fixtureRestart ||
      fixtureMode
    ) {
      let marked = false;
      try {
        marked =
          id !== undefined &&
          !isServerScope(ws) &&
          agentRecord(d, id, ws).testBed === true;
      } catch {
        marked = false;
      }
      if (!marked)
        throw new AgentError(
          opAct === "agent-say"
            ? "only a person can send an agent a message"
            : opAct === "agent-relaunch"
              ? "only a person can relaunch an agent"
              : fixtureMode
                ? "only a person can change an agent's mode"
                : "only a person can restart an agent",
          { status: 403 },
        );
    }
    if (id !== undefined) agentRecord(d, id, ws);
    const agent = agentPrincipalOf(req);
    if (verb === "persona" && (agent || actor))
      throw new AgentError(
        "only a person can change an agent's persona (an agent can't change its own or another's)",
        { status: 403 },
      );
    if (verb === "keep" && (agent || actor))
      throw new AgentError(
        "only a person can keep an agent's conversation past its rotation",
        { status: 403 },
      );
    if (verb === "settings" && (agent || actor))
      throw new AgentError("only a person can change an agent's settings", {
        status: 403,
      });
    if (verb === "mode" && (agent || actor) && !fixtureMode)
      throw new AgentError(
        "only a person can change an agent's mode (an agent asks with agent_mode)",
        { status: 403 },
      );
    if (
      verb === "restart" &&
      !fixtureRestart &&
      !personOrOperator(req, "agent-restart")
    )
      throw new AgentError("only a person can restart an agent", {
        status: 403,
      });
    if (verb === "move" && (agent || actor))
      throw new AgentError("only a person can move an agent", {
        status: 403,
      });
    if (verb === "folder" && (agent || actor))
      throw new AgentError(
        "only a person can change an agent's folder (an agent asks with agent_folder)",
        { status: 403 },
      );
    if (verb === "say" && !personOrOperator(req, "agent-say"))
      throw new AgentError("only a person can send an agent a message", {
        status: 403,
      });
    if (verb === "link" && (agent || actor))
      throw new AgentError("only a person can link an agent to a repo", {
        status: 403,
      });
    if (verb === "order" && (agent || actor))
      throw new AgentError("only a person can reorder agents", {
        status: 403,
      });
    if (verb === "compacting-clear" && (agent || actor))
      throw new AgentError(
        "only a person can clear an agent's compaction loop",
        { status: 403 },
      );
    if (verb === "clear-helpers" && (agent || actor))
      throw new AgentError("only a person can clear an agent's helpers", {
        status: 403,
      });
    if (verb === "resume" && agent) {
      const why = agentResumeRefusal(agent, ws, id!, mcpActions());
      if (why) throw new AgentError(why, { status: 403 });
    } else guard(actor);
    if (verb === "start") {
      const body = await startBody(req);
      if (!body.persona)
        throw new AgentError("persona is required", { usage: true });
      what = `start ${body.id ?? body.persona} in ${ws}`;
      const instruction = checkInstruction(body.instruction);
      const s = await startAgent(d, {
        workspace: ws,
        persona: body.persona,
        runtime: body.runtime,
        model: body.model,
        id: body.id,
        ...(body.version !== undefined ? { version: body.version } : {}),
        ...(body.permission !== undefined
          ? { permission: body.permission }
          : {}),
        ...(body.allow !== undefined ? { allow: body.allow } : {}),
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.folder !== undefined ? { folder: body.folder } : {}),
        ...(body.repo !== undefined ? { repo: body.repo } : {}),
        strict: true,
      });
      const ov = s.rec.overrides?.length
        ? `; overrides ${s.rec.overrides.join(", ")}`
        : "";
      what = `start ${s.rec.id} (${s.rec.persona}, ${s.rec.runtime}${ov}) in ${ws}`;
      audit(what + onSignIn(s.rec), s.early ? "exited at once" : undefined);
      sendStarted(res, s, d, instruction ? { instruction: "pending" } : {});
      if (instruction && !s.early) {
        const id = s.rec.id;
        let dialog = false;
        let notAtPrompt = false;
        void sendFirstInstruction(
          d,
          s.info.ref.id,
          s.rec.runtime,
          instruction,
          {
            ...(deps.instruction ?? {}),
            onDialog: () => {
              dialog = true;
            },
            onNotAtPrompt: () => {
              notAtPrompt = true;
            },
          },
        ).then((sent) =>
          recordAction(
            actor,
            {
              verb: "agents",
              detail: `first instruction to ${id} in ${ws} (${instruction.length} characters)`,
              ...(sent
                ? {}
                : {
                    outcome: "refused" as const,
                    reason: dialog
                      ? "not typed: a dialog waits for its person in its terminal"
                      : notAtPrompt
                        ? "not typed: the agent wasn't at its prompt"
                        : "the agent ended, or no terminal host",
                  }),
            },
            principalOf(req),
          ),
        );
      }
    } else if (verb === "stop") {
      const s = await stopAgent(d, id!, ws);
      await forgetWait(s.rec.id);
      audit(s.stillStopping ? `${what} (still stopping)` : what);
      sendJson(
        res,
        {
          ok: true,
          agent: s.rec.id,
          wasRunning: !!s.session,
          stopped: !s.stillStopping,
          ...(s.stillStopping ? { stillStopping: true } : {}),
        },
        s.stillStopping ? 202 : 200,
      );
    } else if (verb === "fresh") {
      const s = await startFresh(d, id!, ws);
      what = `start ${s.rec.id} fresh (${s.rec.persona}, ${s.rec.runtime}) in ${ws}`;
      audit(what + onSignIn(s.rec), s.early ? "exited at once" : undefined);
      sendStarted(res, s, d);
    } else if (verb === "keep") {
      const body = await jsonBody(req);
      for (const k of Object.keys(body))
        if (k !== "never")
          throw new AgentError(`${k}: unknown field (keep takes never)`, {
            usage: true,
          });
      if (body.never !== undefined && typeof body.never !== "boolean")
        throw new AgentError("never must be true or false", { usage: true });
      const rec = keepAgentConversation(d, id!, ws, {
        never: body.never === true,
      });
      what = `keep ${rec.id}'s conversation in ${ws}${body.never ? " (never rotate)" : ""}`;
      audit(what);
      sendJson(res, { ok: true, agent: rec.id, never: body.never === true });
    } else if (verb === "settings") {
      const body = await jsonBody(req);
      for (const k of Object.keys(body))
        if (k !== "resumeOnRestart")
          throw new AgentError(
            `${k}: unknown field (settings takes resumeOnRestart)`,
            { usage: true },
          );
      const v = body.resumeOnRestart;
      if (v !== null && typeof v !== "boolean")
        throw new AgentError(
          "resumeOnRestart must be true, false or null (its persona's)",
          { usage: true },
        );
      const rec = setAgentResumeOnRestart(d, id!, ws, v);
      what = `set ${rec.id}'s resume after a restart to ${v === null ? "its persona's" : v ? "on" : "off"} in ${ws}`;
      audit(what);
      sendJson(res, { ok: true, agent: rec.id, resumeOnRestart: v });
    } else if (verb === "mode") {
      const body = await jsonBody(req);
      for (const k of Object.keys(body))
        if (k !== "mode")
          throw new AgentError(`${k}: unknown field (mode takes mode)`, {
            usage: true,
          });
      if (
        fixtureMode &&
        body.mode !== null &&
        !FIXTURE_MODES.includes(String(body.mode))
      )
        throw new AgentError(
          `only a person can choose ${String(body.mode)}: a live check may pick ${FIXTURE_MODES.join(" or ")}`,
          { status: 403 },
        );
      let intent: PermissionIntent | null = null;
      if (body.mode !== null) {
        if (typeof body.mode !== "string")
          throw new AgentError(
            "mode is ask, edits, auto or all, or null to follow its project's",
            { usage: true },
          );
        try {
          intent = checkIntent(body.mode, "mode");
        } catch (e) {
          throw new AgentError((e as Error).message, { usage: true });
        }
      }
      const rec = setAgentPermission(d, id!, ws, intent);
      what = `set ${rec.id}'s mode to ${intent ?? "its project's"} in ${ws}`;
      audit(what);
      void applyModesNow();
      sendJson(res, { ok: true, agent: rec.id, mode: intent });
    } else if (verb === "compacting-clear") {
      const body = await jsonBody(req);
      for (const k of Object.keys(body))
        throw new AgentError(
          `${k}: unknown field (compacting-clear takes none)`,
          { usage: true },
        );
      const rec = agentRecord(d, id!, ws);
      clearAgentCompacting(d.stateDir(), rec);
      what = `clear ${rec.id}'s compaction loop in ${ws} (held deliveries go again)`;
      audit(what);
      sendJson(res, { ok: true, agent: rec.id });
    } else if (verb === "clear-helpers") {
      const body = await jsonBody(req);
      for (const k of Object.keys(body))
        throw new AgentError(`${k}: unknown field (clear-helpers takes none)`, {
          usage: true,
        });
      const r = clearAgentHelpers(d, id!, ws);
      what = `clear ${r.rec.id}'s finished helpers in ${ws}`;
      audit(what);
      sendJson(res, { ok: true, agent: r.rec.id, clearedAt: r.clearedAt });
    } else if (verb === "handoff") {
      const body = await jsonBody(req);
      for (const k of Object.keys(body))
        if (k !== "relaunch")
          throw new AgentError(`${k}: unknown field (handoff takes relaunch)`, {
            usage: true,
          });
      const relaunch = body.relaunch === true;
      const rec = await askForHandoff(d, id!, ws, undefined, { relaunch });
      what = `ask ${rec.id} for its handoff in ${ws}${relaunch ? ", then relaunch" : ""}${rec.resumed ? " (resumed to write it)" : ""}`;
      audit(what);
      sendJson(res, {
        ok: true,
        agent: rec.id,
        relaunch,
        ...(rec.resumed ? { resumed: true } : {}),
      });
    } else if (verb === "relaunch") {
      const body = await jsonBody(req);
      for (const k of Object.keys(body))
        if (k !== "fromHandoff")
          throw new AgentError(
            `${k}: unknown field (relaunch takes fromHandoff)`,
            { usage: true },
          );
      const s = await relaunchAgent(d, id!, ws, {
        ...(body.fromHandoff === true ? { fromHandoff: {} } : {}),
      });
      what = `relaunch ${s.rec.id} from its handoff (${s.why}) in ${ws}`;
      audit(what + onSignIn(s.rec), s.early ? "exited at once" : undefined);
      sendStarted(res, s, d);
    } else if (verb === "say") {
      const said = await sayToAgent(d, agentRecord(d, id!, ws), req);
      what = `send ${id} a message in ${ws} (${said.length} characters)`;
      audit(what);
      sendJson(res, { ok: true, agent: id });
    } else if (verb === "name") {
      const body = await jsonBody(req);
      if (!("name" in body))
        throw new AgentError("name is required (null clears it)", {
          usage: true,
        });
      const rec = renameAgent(d, id!, ws, body.name);
      audit(what);
      sendJson(res, {
        ok: true,
        agent: rec.id,
        ...(rec.displayName ? { displayName: rec.displayName } : {}),
      });
    } else if (verb === "order") {
      const body = await jsonBody(req);
      for (const k of Object.keys(body))
        if (k !== "to")
          throw new AgentError(`${k}: unknown field (order takes to)`, {
            usage: true,
          });
      const to = agentMoveOf(body.to);
      if (to === null)
        throw new AgentError(
          "to is up, down, top, bottom, a place from 1, {before: <id>} or {after: <id>}",
          { usage: true },
        );
      const r = await orderAgent(d, ws, id!, to);
      what = `move ${id} in ${ws} to ${r.position} of ${r.of}`;
      audit(what);
      sendJson(res, { ok: true, agent: id, ...r });
    } else if (verb === "link") {
      const body = await jsonBody(req);
      for (const k of Object.keys(body))
        if (k !== "repo")
          throw new AgentError(`${k}: unknown field (link takes repo)`, {
            usage: true,
          });
      if (body.repo === undefined)
        throw new AgentError(
          "repo is required (a repo's name, or null for none)",
          {
            usage: true,
          },
        );
      const repo =
        body.repo === null || body.repo === ""
          ? null
          : checkRepoName(body.repo);
      if (repo && !workspaceRepoFolders(d, ws).has(repo))
        throw new AgentError(`project ${ws} has no repo "${repo}"`, {
          status: 404,
        });
      const rec = setAgentRepo(d, id!, ws, repo);
      what = `link ${rec.id} in ${ws}: ${rec.repo ?? "no repo"}`;
      audit(what);
      sendJson(res, {
        ok: true,
        agent: rec.id,
        project: rec.project,
        repo: rec.repo ?? null,
      });
    } else if (verb === "persona") {
      const body = await jsonBody(req);
      for (const k of Object.keys(body))
        if (!PERSONA_KEYS.includes(k))
          throw new AgentError(
            `${k}: unknown field (a persona change takes ${PERSONA_KEYS.join(", ")})`,
            { usage: true },
          );
      const str = (k: string): string | undefined => {
        const v = body[k];
        if (v === undefined || v === null || v === "") return undefined;
        if (typeof v !== "string" || v.length > 128 || /[^\x21-\x7e]/.test(v))
          throw new AgentError(`${k} must be a short name`, { usage: true });
        return v;
      };
      const persona = str("persona");
      if (!persona)
        throw new AgentError("persona is required", { usage: true });
      const when = str("when");
      if (when !== undefined && when !== "now" && when !== "after-turn")
        throw new AgentError("when must be now or after-turn", {
          usage: true,
        });
      const from = agentRecord(d, id!, ws).persona;
      const by = principalOf(req) ?? "this machine";
      what = `persona ${id} in ${ws}: ${from} → ${persona}, by ${by}`;
      const change = () =>
        changePersona(
          d,
          id!,
          ws,
          {
            persona,
            ...(str("model") !== undefined ? { model: str("model") } : {}),
            ...(str("version") !== undefined
              ? { version: str("version") }
              : {}),
            ...(when ? { when: when as "now" | "after-turn" } : {}),
            by,
          },
          deps.personaWait ?? {},
        );
      if (when === "after-turn") {
        agentRecord(d, id!, ws);
        void change().then(
          (s) =>
            audit(
              what + onSignIn(s.rec),
              s.early ? "exited at once" : undefined,
            ),
          (e: unknown) =>
            audit(what, e instanceof Error ? e.message : String(e)),
        );
        sendJson(res, { ok: true, agent: id, pending: true, persona }, 202);
        return true;
      }
      const s = await change();
      audit(what + onSignIn(s.rec), s.early ? "exited at once" : undefined);
      sendStarted(res, s, d, s.fresh ? { note: FRESH_NOTE } : {});
    } else if (verb === "restart") {
      const body = await jsonBody(req);
      for (const k of Object.keys(body))
        if (k !== "when")
          throw new AgentError(`${k}: unknown field (restart takes when)`, {
            usage: true,
          });
      const when = body.when ?? "after-turn";
      if (when !== "now" && when !== "after-turn")
        throw new AgentError("when must be now or after-turn", {
          usage: true,
        });
      what = `restart ${id} in ${ws} (${when === "now" ? "now" : "at its next idle"}), same conversation`;
      if (when === "after-turn") {
        const plan = await restartStateOf(d, id!, ws);
        const live = await restartLive();
        live.begin([plan]);
        if (plan.state === "job")
          throw new AgentError(
            `agent ${id}: a background job it started is still running (${plan.job?.command ?? "?"}, ${plan.job?.minutes ?? 0} min). Restart now ends the job.`,
            { status: 409, code: "job_running", job: plan.job },
          );
        if (plan.state === "unknown")
          throw new AgentError(
            `agent ${id}: Den can't tell when its turn ends, so it can't wait for it. Restart it now instead.`,
            { status: 409, code: "turn_unknown" },
          );
        void restartAgent(d, id!, ws, "after-turn", {
          ...(deps.personaWait ?? {}),
          jobStops: true,
        }).then(
          async (s) => {
            (await restartLive()).done({
              id: id!,
              workspace: ws,
              outcome: "restarted",
            });
            audit(
              restarted(what, s) + onSignIn(s.rec),
              s.early ? "exited at once" : undefined,
            );
          },
          (e: unknown) => {
            live.done(
              restartOutcomeOf(
                id!,
                ws,
                e,
                deps.personaWait?.maxMs ?? restartWaitOf(d),
              ),
            );
            audit(what, e instanceof Error ? e.message : String(e));
          },
        );
        sendJson(
          res,
          { ok: true, agent: id, pending: true, state: plan.state },
          202,
        );
        return true;
      }
      const live = await restartLive();
      const s = await restartAgent(d, id!, ws, "now").catch((e: unknown) => {
        live.done({
          id: id!,
          workspace: ws,
          outcome: "failed",
          error: e instanceof Error ? e.message : String(e),
        });
        throw e;
      });
      live.done({
        id: id!,
        workspace: ws,
        outcome: "restarted",
      });
      audit(
        restarted(what, s) + onSignIn(s.rec),
        s.early ? "exited at once" : undefined,
      );
      sendStarted(
        res,
        s,
        d,
        s.already
          ? { note: s.already.note, already: s.already.at }
          : s.fresh
            ? { note: FRESH_NOTE }
            : {},
      );
    } else if (verb === "folder") {
      const body = await jsonBody(req);
      for (const k of Object.keys(body))
        if (k !== "repo" && k !== "folder")
          throw new AgentError(
            `${k}: unknown field (folder takes repo or folder)`,
            { usage: true },
          );
      const repo = typeof body.repo === "string" ? body.repo : undefined;
      const folder = typeof body.folder === "string" ? body.folder : undefined;
      if ((repo === undefined) === (folder === undefined))
        throw new AgentError("folder takes repo or folder, one of them", {
          usage: true,
        });
      const rec = setAgentFolder(d, id!, ws, {
        ...(repo !== undefined ? { repo } : {}),
        ...(folder !== undefined ? { folder } : {}),
      });
      what = `set ${rec.id}'s folder to ${rec.cwd} in ${ws}`;
      audit(what);
      sendJson(res, {
        ok: true,
        agent: rec.id,
        cwd: rec.cwd,
        ...(rec.repo ? { repo: rec.repo, project: rec.project } : {}),
      });
    } else if (verb === "move") {
      const body = await jsonBody(req);
      for (const k of Object.keys(body))
        if (k !== "to" && k !== "when")
          throw new AgentError(`${k}: unknown field (move takes to, when)`, {
            usage: true,
          });
      if (typeof body.to !== "string" || !body.to.trim())
        throw new AgentError("to is required (the project to move it to)", {
          usage: true,
        });
      const to = resolveWorkspaceInput(body.to.trim());
      const when = body.when ?? "after-turn";
      if (when !== "now" && when !== "after-turn")
        throw new AgentError("when must be now or after-turn", {
          usage: true,
        });
      what = `move ${id} from ${ws} to ${to} (${when === "now" ? "now" : "at its next idle"}), same conversation`;
      const go = () => moveAgent(d, id!, ws, to, when, deps.personaWait ?? {});
      if (when === "after-turn") {
        if (!d.workspaceExists(to))
          throw new AgentError(`there is no project "${to}"`, {
            status: 404,
          });
        void go().then(
          (m) => audit(what, m.resumed?.early ? "exited at once" : undefined),
          (e: unknown) =>
            audit(what, e instanceof Error ? e.message : String(e)),
        );
        sendJson(res, { ok: true, agent: id, to, pending: true }, 202);
        return true;
      }
      const m = await go();
      audit(what, m.resumed?.early ? "exited at once" : undefined);
      sendJson(res, {
        ok: true,
        agent: m.rec.id,
        from: m.from,
        to,
        ...(m.resumed ? { resumed: true } : {}),
      });
    } else if (verb === "remove") {
      const removed = await removeAgent(d, id!, ws);
      for (const r of removed) await forgetWait(r.agent);
      audit(what);
      sendJson(res, { ok: true, removed });
    } else {
      const run = () => resumeOrRelaunch(d, id!, ws);
      const { restartQueue } = await import("./restart-queue-service.js");
      const r = (await (restartQueue().openNow(id!, run) ?? run())) as Awaited<
        ReturnType<typeof resumeOrRelaunch>
      >;
      if (r.kind === "relaunched") {
        what = `relaunch ${r.s.rec.id} from its handoff (${r.s.why}) in ${ws}, on Resume`;
        audit(what, r.s.early ? "exited at once" : undefined);
        sendStarted(res, r.s, d, { relaunched: true });
      } else {
        audit(what);
        sendStarted(
          res,
          r.s,
          d,
          r.s.fresh
            ? {
                note: freshNote(r.s),
                ...(r.s.fromHandoff ? { handoff: true } : {}),
                ...(r.s.newConversation ? { newConversation: true } : {}),
              }
            : {},
        );
      }
    }
  } catch (e) {
    audit(what, e instanceof Error ? e.message : String(e));
    sendError(res, e, ws);
  }
  return true;
}

async function forgetWait(id: string): Promise<void> {
  const { agentGone } = await import("./notification-service.js");
  agentGone(id);
}

const IMPORT_KEYS = ["persona", "runtime", "id", "model", "version", "outside"];
const PERSONA_KEYS = ["persona", "model", "version", "when"];

async function conversations(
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
    const s = await importAgent(d, {
      workspace: ws,
      session,
      persona,
      runtime: str("runtime"),
      id: str("id"),
      ...(str("model") !== undefined ? { model: str("model") } : {}),
      ...(str("version") !== undefined ? { version: str("version") } : {}),
      ...(outside ? { outside } : {}),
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

function mcpActions(): readonly string[] {
  try {
    return readMcpConfig().actions;
  } catch {
    return [];
  }
}

async function jsonBody(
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

async function manyAgents(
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

function queryWorkspace(
  req: http.IncomingMessage,
  d: AgentsResolved,
): string | undefined {
  const ws = new URL(req.url ?? "/", "http://x").searchParams.get("workspace");
  if (!ws) return undefined;
  if (!d.workspaceExists(ws))
    throw new AgentError(`project "${ws}" does not exist`, { status: 404 });
  return ws;
}

async function personaRoute(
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

async function plainSession(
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

async function runtimePath(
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

function guard(actor: Actor): void {
  if (actor && !actor.unverified)
    throw new AgentError(
      "an agent can't start, stop or resume agents from the page: to add one, ask with the MCP tool agent_create, which waits for the person's Allow",
      { status: 403 },
    );
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function methodNotAllowed(res: http.ServerResponse, allow: string): true {
  res.setHeader("Allow", allow);
  sendJson(res, { ok: false, error: "method not allowed" }, 405);
  return true;
}

async function hubAnswers(): Promise<(() => Promise<boolean>) | null> {
  try {
    const { hubAndToken } = await import("./hub-sync-service.js");
    if (!(await hubAndToken())) return null;
    const hub = await import("../../shared/hub.js");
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

export function noteStartedWithoutHub(
  store: Pick<import("../../shared/notifications.js").NotificationStore, "add">,
  ids: readonly string[],
): void {
  const n = ids.length;
  if (!n) return;
  store.add({
    kind: "service",
    subject: "record:agents-without-hub",
    scope: "workspace/den-server",
    text: `${n} agent${n === 1 ? "" : "s"} started without Hub`,
    msg: { key: "bell.m.noHub", vars: { n } },
    link: "/agents",
  });
}

export function noteHostRestarted(
  store: Pick<import("../../shared/notifications.js").NotificationStore, "add">,
  title: string,
  resumed: readonly string[],
  terminals: number,
  cut: readonly string[] = [],
): void {
  const names = resumed.join(", ");
  const n = resumed.length;
  const cutNames = n ? cut.join(", ") : "";
  const cutLine = cutNames
    ? ` Cut mid-turn, and told to check their last step and carry on: ${cutNames}.`
    : "";
  store.add({
    kind: "service",
    subject: "record:terminal-host-restarted",
    scope: "workspace/den-server",
    text:
      `${title} restarted its terminal host on the installed version, so new agents and terminals start again. ` +
      (n && terminals
        ? `Agents resumed: ${names}. Terminals that ended: ${terminals}.`
        : n
          ? `Agents resumed: ${names}. No terminal was running.`
          : terminals
            ? `No agent was running. Terminals that ended: ${terminals}.`
            : "No agent or terminal was running.") +
      cutLine,
    msg: {
      key:
        `bell.m.hostRestarted${n && terminals ? "" : n ? "Agents" : terminals ? "Terminals" : "None"}` +
        (cutNames ? "Cut" : ""),
      vars: { names, terminals, ...(cutNames ? { cut: cutNames } : {}) },
    },
    link: "/agents",
  });
}

type Restarted = Extract<
  import("../../shared/sessions/host-refresh.js").RefreshResult,
  { did: "restarted" }
>;

export function hostRestartAudit(r: Restarted): {
  detail: string;
  agents: {
    resumed: string[];
    failed: { agent: string; why: string }[];
    cut: string[];
  };
} {
  const detail =
    `terminal host restarted (pid ${r.from} → ${r.to}): ` +
    `resumed ${r.resumed.length}, failed ${r.failed.length}, cut mid-turn ${r.busy.length}; ` +
    `open terminals ended: ${r.terminals}; ${r.why}`;
  return {
    detail: detail.slice(0, 400),
    agents: {
      resumed: [...r.resumed],
      failed: [...r.failed],
      cut: [...r.busy],
    },
  };
}

export function hostKeptAudit(r: {
  did: "kept";
  from: string | null;
  to: string | null;
}): string {
  return `host kept: code unchanged (${r.from ?? "unknown"} → ${r.to ?? "unknown"})`;
}

export async function refreshTerminalHost(
  d: AgentsResolved,
  log: (line: string) => void,
  by: "start" | "held" = "start",
  o: { idleOnly?: boolean } = {},
): Promise<
  import("../../shared/sessions/host-refresh.js").RefreshResult | null
> {
  let waitS = 900;
  let note = true;
  let checkS = 30;
  try {
    const cfg = await import("../../shared/den-config.js");
    const s = cfg.readSessionsConfig();
    waitS = s.hostRestartWaitSeconds;
    note = s.hostRestartNote;
    checkS = s.hostRestartCheckSeconds;
  } catch {
    /* empty */
  }
  if (hostRefreshing) return null;
  hostRefreshing = true;
  try {
    return await refreshAndReport(d, log, {
      waitS,
      note,
      checkS,
      by,
      idleOnly: o.idleOnly === true,
    });
  } finally {
    hostRefreshing = false;
  }
}

let hostRefreshing = false;

export const terminalHostRefreshing = (): boolean => hostRefreshing;

export function hostRefreshFailedLine(why: string): string {
  return `terminal host not restarted: ${why}; ask for "${HOST_RESTART_TITLE}" (the held write ${HOST_RESTART_ACTION}; doctor offers it)`;
}

async function refreshAndReport(
  d: AgentsResolved,
  log: (line: string) => void,
  o: {
    waitS: number;
    note: boolean;
    checkS: number;
    by: "start" | "held";
    idleOnly?: boolean;
  },
): Promise<import("../../shared/sessions/host-refresh.js").RefreshResult> {
  const { refreshSessionHost, HOST_RESTART_NOTE } =
    await import("../../shared/sessions/host-refresh.js");
  const { sessionPaths } = await import("../../shared/sessions/paths.js");
  const { installedPtyModule } = await import("../../shared/sessions/pty.js");
  const { engineVersion } = await import("../../shared/paths.js");
  const { hostCodeId } = await import("../../shared/sessions/host-code.js");
  const { waitS, note, checkS, by } = o;
  const stateDir = d.stateDir();
  const startedAt = new Date().toISOString();
  const state = (
    s: Pick<HostRefreshState, "state"> & Partial<HostRefreshState>,
  ) =>
    writeHostRefreshState(stateDir, {
      startedAt,
      waitSeconds: waitS,
      pid: process.pid,
      by,
      ...s,
    });
  let waitWhy: string | null = null;
  let heldBy = "";
  const r = await refreshSessionHost({
    onWait: ({ why }) => {
      waitWhy = why;
      state({ state: "waiting", why });
    },
    connectExisting: () => d.connectExisting(),
    connect: () => d.connect(),
    socket: sessionPaths(d.stateDir()).socket,
    installed: () => ({
      den: engineVersion() ?? null,
      code: hostCodeId(),
      pty: installedPtyModule(),
    }),
    running: () => runningAgentIds(d),
    busy: async (ids) => {
      const holds = await busyAgentHolds(d, ids);
      const jobs = holds.flatMap((h) =>
        h.job ? [{ agent: h.agent, minutes: h.job.minutes }] : [],
      );
      const key = JSON.stringify(jobs);
      if (waitWhy !== null && key !== heldBy) {
        heldBy = key;
        state({
          state: "waiting",
          why: waitWhy,
          ...(jobs.length ? { jobs } : {}),
        });
      }
      return holds.map((h) => h.agent);
    },
    waitMs: waitS * 1000,
    cutNote: note ? HOST_RESTART_NOTE : null,
    resume: (id, n) => resumeAfterHostRestart(d, id, n),
    agentsOf: async (sessions) => agentsOfSessions(d, sessions),
    ended: (ids) => endedAfterHostRestart(d, ids),
    checkMs: checkS * 1000,
    log: (l) => log(`  ${l}`),
    ...(o.idleOnly ? { idleOnly: true } : {}),
  });
  const endedAt = new Date().toISOString();
  if (r.did === "failed") {
    state({ state: "failed", why: r.why, endedAt });
    const line = hostRefreshFailedLine(r.why);
    log(`  ⚠ ${line}`);
    recordAction(null, { verb: "terminal-host", detail: line.slice(0, 400) });
    return r;
  }
  state({
    state: r.did,
    endedAt,
    ...(r.did === "restarted" ? { why: r.why } : {}),
  });
  if (r.did === "kept") {
    const line = hostKeptAudit(r);
    log(`  terminal ${line}`);
    recordAction(null, { verb: "terminal-host", detail: line });
    return r;
  }
  if (r.did !== "restarted") return r;
  const a = hostRestartAudit(r);
  log(
    `  ${a.detail}` +
      (r.busy.length ? `; cut mid-turn: ${r.busy.join(", ")}` : "") +
      `; agents resumed: ${r.resumed.join(", ") || "none"}` +
      (r.failed.length
        ? `; not resumed: ${r.failed.map((f) => `${f.agent} (${f.why})`).join(", ")}`
        : ""),
  );
  recordAction(null, {
    verb: "terminal-host",
    detail: a.detail,
    agents: a.agents,
  });
  for (const f of r.failed)
    try {
      noteNotBackAfterHostRestart(d, f.agent, f.why);
    } catch (e) {
      log(`  ⚠ agent ${f.agent}: ${(e as Error).message}`);
    }
  try {
    const { notificationDeps } = await import("./notification-service.js");
    noteHostRestarted(
      notificationDeps().store,
      product().title,
      r.resumed,
      r.terminals,
      r.busy,
    );
  } catch {
    /* empty */
  }
  return r;
}

export function noteRanWhileAway(
  store: Pick<import("../../shared/notifications.js").NotificationStore, "add">,
  kept: readonly string[],
  back: readonly string[],
): void {
  if (!kept.length && !back.length) return;
  const names = [...kept, ...back].join(", ");
  store.add({
    kind: "service",
    subject: "record:agents-ran-while-away",
    scope: "workspace/den-server",
    text: `While Den was away, ${kept.length} kept running and ${back.length} came back: ${names}`,
    msg: {
      key: "bell.m.ranAway",
      vars: { kept: kept.length, back: back.length, names },
    },
    link: "/agents",
  });
}

export function noteRanWhileLoggedOut(
  store: Pick<import("../../shared/notifications.js").NotificationStore, "add">,
  back: ConsoleBack,
): void {
  const min = Math.max(1, Math.round(back.awayMs / 60_000));
  const ran = [...back.kept, ...back.started];
  if (ran.length) {
    const names = ran.join(", ");
    store.add({
      kind: "service",
      subject: "record:agents-ran-while-logged-out",
      scope: "workspace/den-server",
      text: `While you were logged out (${min} min), these agents ran: ${names}`,
      msg: { key: "bell.m.ranLoggedOut", vars: { min, names } },
      link: "/agents",
    });
  }
  if (back.ended.length) {
    const names = back.ended.join(", ");
    store.add({
      kind: "service",
      subject: "record:agents-stopped-while-logged-out",
      scope: "workspace/den-server",
      text: `While you were logged out (${min} min), these agents stopped: ${names}`,
      msg: { key: "bell.m.stoppedLoggedOut", vars: { min, names } },
      link: "/agents",
    });
  }
}

export function consoleTick(d: {
  stateDir: string;
  me: number;
  owner: () => number | null;
  running: () => string[];
  now: () => number;
  waitMs: number;
  store: Pick<import("../../shared/notifications.js").NotificationStore, "add">;
}): ConsoleBack | null {
  const r = stepConsole(d.stateDir, {
    me: d.me,
    owner: d.owner(),
    running: d.running(),
    now: d.now(),
  });
  if (r.back && r.back.awayMs > d.waitMs) {
    noteRanWhileLoggedOut(d.store, r.back);
    return r.back;
  }
  return null;
}

type NoteStore = Pick<
  import("../../shared/notifications.js").NotificationStore,
  "add"
>;

export async function logoutWatchTick(d: {
  me: number;
  owner: () => number | null;
  stateDir: string;
  running: () => Promise<string[]>;
  store: () => NoteStore | Promise<NoteStore>;
  now: () => number;
  waitMs: number;
}): Promise<ConsoleBack | null> {
  if (d.me === 0) return null;
  const owner = d.owner();
  if (owner === null) return null;
  const away = fs.existsSync(path.join(d.stateDir, CONSOLE_AWAY_FILE));
  if ((owner === d.me) !== away) return null;
  let running: string[];
  try {
    running = await d.running();
  } catch {
    return null;
  }
  const store = await d.store();
  return consoleTick({
    stateDir: d.stateDir,
    me: d.me,
    owner: () => owner,
    running: () => running,
    now: d.now,
    waitMs: d.waitMs,
    store,
  });
}

export function startLogoutWatch(
  log: (line: string) => void,
  deps: AgentRouteDeps = {},
  env: {
    platform?: NodeJS.Platform;
    uid?: number | null;
    every?: (fn: () => void, ms: number) => void;
  } = {},
): boolean {
  const platform = env.platform ?? process.platform;
  const me =
    env.uid !== undefined
      ? env.uid
      : typeof process.getuid === "function"
        ? process.getuid()
        : null;
  if (platform !== "darwin" || me === null || me === 0) return false;
  const every =
    env.every ??
    ((fn: () => void, ms: number) => {
      setInterval(fn, ms).unref();
    });
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const back = await logoutWatchTick({
        me,
        owner: () => consoleOwnerUid(),
        stateDir: getStateDir(),
        running: () => runningAgentIds(webDeps(deps.agents)),
        store: async () =>
          (await import("./notification-service.js")).notificationDeps().store,
        now: () => Date.now(),
        waitMs: uiRestartWaitSeconds() * 1000,
      });
      if (back)
        log(
          `Ran while you were logged out (${Math.round(back.awayMs / 60_000)} min): kept running: ${back.kept.join(", ") || "none"} · started: ${back.started.join(", ") || "none"} · ended: ${back.ended.join(", ") || "none"}`,
        );
    } catch {
      /* empty */
    } finally {
      busy = false;
    }
  };
  void tick();
  every(() => void tick(), uiConsoleCheckSeconds() * 1000);
  return true;
}

const PRUNE_EVERY_MS = 60 * 60 * 1000;

export function startAgentUpkeep(
  log: (line: string) => void,
  deps: AgentRouteDeps & { delayMs?: number } = {},
): void {
  const d = webDeps(deps.agents);
  const restart = async () => {
    try {
      const m = await migrateAgentLinksPaced(d);
      if (m.linked.length || m.unlinked.length)
        log(
          `Agents linked to their project: ${[...m.linked, ...m.unlinked].join(", ")}` +
            (m.unlinked.length
              ? ` · on no one repo: ${m.unlinked.join(", ")} (agents doctor)`
              : ""),
        );
    } catch (e) {
      log(`  ⚠ agent links: ${(e as Error).message}`);
    }
    try {
      for (const c of cancelStalePersonaChanges(d)) {
        const what = `persona ${c.id} in ${c.workspace}: ${c.from} → ${c.to}, by ${c.by ?? "this machine"}`;
        recordAction(null, {
          verb: "agents",
          detail: what,
          outcome: "refused",
          reason: "persona change cancelled: Den restarted",
        });
        log(`Persona change cancelled (Den restarted): ${what}`);
      }
    } catch (e) {
      log(`  ⚠ persona changes after the restart: ${(e as Error).message}`);
    }
    try {
      await refreshTerminalHost(d, log);
    } catch (e) {
      log(`  ⚠ terminal host after the restart: ${(e as Error).message}`);
    }
    try {
      let restoreAll = true;
      let waitS = 120;
      try {
        const cfg = await import("../../shared/den-config.js");
        restoreAll = cfg.agentsRestoreOnBoot();
        waitS = cfg.agentsRestoreHubWaitSeconds();
      } catch (e) {
        log(`  ⚠ ${(e as Error).message}`);
      }
      const hubUp = await hubAnswers();
      const { restartQueue } = await import("./restart-queue-service.js");
      const { notificationDeps: bell } =
        await import("./notification-service.js");
      const queue = restartQueue({ log, store: () => bell().store });
      const f = await markInterrupted(d, {
        restoreAll,
        ...(hubUp ? { hubUp, hubWaitMs: waitS * 1000 } : {}),
        queue,
      });
      if (f.withoutHub.length) {
        log(
          `  ⚠ Hub didn't answer in ${waitS} s: started without Hub's tools: ${f.withoutHub.join(", ")} (Den restarts them once Hub answers)`,
        );
        try {
          const { notificationDeps } =
            await import("./notification-service.js");
          noteStartedWithoutHub(notificationDeps().store, f.withoutHub);
        } catch {
          /* empty */
        }
      }
      try {
        const { webAwayMs } = await import("../../shared/crash-loop.js");
        const { getStateDir } = await import("../../shared/paths.js");
        const cfg = await import("../../shared/den-config.js");
        const away = webAwayMs(getStateDir());
        if (
          away !== null &&
          away > cfg.uiRestartWaitSeconds() * 1000 &&
          (f.kept.length || f.resumed.length)
        ) {
          log(
            `Ran while Den was away (${Math.round(away / 60_000)} min): kept running: ${f.kept.join(", ") || "none"} · came back: ${f.resumed.join(", ") || "none"}`,
          );
          const { notificationDeps } =
            await import("./notification-service.js");
          noteRanWhileAway(notificationDeps().store, f.kept, f.resumed);
        }
      } catch {
        /* empty */
      }
      if (f.interrupted.length)
        log(
          `Agents interrupted when Den restarted: ${f.interrupted.join(", ")}` +
            (f.resumed.length ? ` · resumed: ${f.resumed.join(", ")}` : ""),
        );
      for (const x of f.failed)
        log(`  ⚠ agent ${x.agent} did not resume: ${x.why}`);
      if (f.failed.length) await noteCapsHeld(d.stateDir(), f.failed);
    } catch (e) {
      log(`  ⚠ agents after the restart: ${(e as Error).message}`);
    }
    await import("./notification-service.js")
      .then((m) => m.reconcileKeptWaits())
      .catch(() => undefined);
  };
  const prune = async () => {
    try {
      const gone = await pruneStopped(d, configuredRemoveStoppedAfter());
      if (gone.length) log(`Removed stopped agents: ${gone.join(", ")}`);
    } catch (e) {
      log(`  ⚠ agents.remove_stopped_after: ${(e as Error).message}`);
    }
  };
  let looking = false;
  const rotate = async () => {
    if (looking || hostRefreshing) return;
    looking = true;
    try {
      for (const e of await rotationTick(d)) {
        const who = `${e.agent} in ${e.workspace}`;
        if (e.kind === "relaunched") {
          const what = `relaunch ${who} from its handoff (${e.why}), by itself; the old conversation ${e.old ?? "?"} is kept`;
          recordAction(null, { verb: "agents", detail: what });
          log(`Relaunched ${who} from its handoff after ${e.why}`);
        } else if (e.kind === "asked")
          log(`Asked ${who} for its handoff (${e.asked} of 2)`);
        else if (e.kind === "waiting")
          log(
            `Rotation of ${who} waits: ${e.running} background item(s) it started still run`,
          );
        else if (e.kind === "fell-back")
          log(
            `  ⚠ ${who} wrote no handoff after 2 asks: its callout asks the person`,
          );
        else log(`  ⚠ rotation of ${who}: ${e.why}`);
      }
      for (const e of await exitTick(d)) {
        const who = `${e.agent} in ${e.workspace}`;
        if (e.kind === "resumed" || e.kind === "relaunched")
          log(
            `Agent ${who} ended without Den asking (exit ${e.code}); ${e.kind === "relaunched" ? "relaunched from its handoff" : "resumed"}`,
          );
        else if (e.kind === "left")
          log(
            `  ⚠ agent ${who} ended without Den asking (exit ${e.code}): ${e.why}`,
          );
        else log(`Agent ${who} quit by itself (exit 0)`);
      }
      for (const id of await undoUnbegunRelaunches(d))
        log(
          `Agent ${id}: its relaunch never began; its handoff is back, so it can relaunch again`,
        );
    } catch (e) {
      log(`  ⚠ agents.rotate: ${(e as Error).message}`);
    } finally {
      looking = false;
    }
  };
  let trusting = false;
  const trust = async () => {
    if (trusting || hostRefreshing) return;
    trusting = true;
    try {
      for (const e of await trustTick(d))
        if (e.kind === "waiting")
          log(`Agent ${e.agent} in ${e.workspace}: ${TRUST_WAITING}`);
        else if (e.kind === "declined")
          log(`  ⚠ agent ${e.agent} in ${e.workspace}: ${TRUST_DECLINED}`);
    } catch (e) {
      log(`  ⚠ agents' folder-trust look: ${(e as Error).message}`);
    } finally {
      trusting = false;
    }
  };
  const mc = modeCheck(d, {
    log,
    onRestarted: (e) =>
      recordAction(null, { verb: "agents", detail: modeRestartDetail(e) }),
  });
  const pc = skillPackCheck(d, {
    log,
    onRestarted: (e) =>
      recordAction(null, { verb: "agents", detail: skillPackRestartDetail(e) }),
  });
  let checking = false;
  const modes = async () => {
    if (checking) return;
    checking = true;
    try {
      await mc.tick();
      await pc
        .tick()
        .catch((e: unknown) =>
          log(`  ⚠ agents' skill packs: ${(e as Error).message}`),
        );
    } catch (e) {
      log(`  ⚠ agents' modes: ${(e as Error).message}`);
    } finally {
      checking = false;
    }
  };
  applyModesNow = modes;
  let every = 30;
  try {
    every = agentsModeCheckSeconds();
  } catch (e) {
    log(`  ⚠ ${(e as Error).message}`);
  }
  setTimeout(() => {
    void restart()
      .then(prune)
      .then(() => {
        setInterval(() => void modes(), every * 1000).unref();
      });
  }, deps.delayMs ?? 2000).unref();
  setInterval(() => void prune(), PRUNE_EVERY_MS).unref();
  setInterval(() => void rotate(), ROTATION_TICK_MS).unref();
  let trustEvery = 5;
  try {
    trustEvery = agentsTrustCheckSeconds();
  } catch (e) {
    log(`  ⚠ ${(e as Error).message}`);
  }
  setInterval(() => void trust(), trustEvery * 1000).unref();
}

export let applyModesNow: () => Promise<void> = async () => undefined;

async function rotationRoute(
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

let defaultConnect: import("./hub-connect.js").HubConnect | null = null;

async function hubConnectRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: AgentRouteDeps,
): Promise<true> {
  const m = await import("./hub-connect.js");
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
        (await import("./hub-sync-service.js")).projectSync();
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

async function detailsRoute(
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

async function toolsRoute(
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
async function restartLive(): Promise<RestartLive> {
  if (LIVE) return LIVE;
  let store: Pick<NotificationStore, "add" | "remove"> | null = null;
  try {
    store = (await import("./notification-service.js")).notificationDeps()
      .store;
  } catch {
    /* empty */
  }
  LIVE ??= new RestartLive({ store });
  return LIVE;
}

async function restartStatusRoute(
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
  sendJson(res, { agents: live.list(), run: live.progress() });
  return true;
}

async function staleRoute(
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
    what = `${what}: ${list.map((a) => `${a.id} (${a.workspace})`).join(", ") || "none"}`;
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
          const { restartQueue } = await import("./restart-queue-service.js");
          await restartQueue().add({ id, why: "tools", run: async () => true });
          return () => undefined;
        },
        onDone: (o) => {
          if (begun) live.done(o);
          else outcomes.push(o);
          if (o.outcome === "restarted") audit(one(o.id, o.workspace));
          else
            audit(
              one(o.id, o.workspace),
              o.outcome === "job"
                ? `a background job is still running (${o.job?.command ?? "?"}, ${o.job?.minutes ?? 0} min)`
                : o.outcome === "timedOut"
                  ? `still working after ${o.minutes ?? 0} min; not restarted`
                  : (o.error ?? "not restarted"),
            );
        },
      },
    );
    live.begin(plan);
    begun = true;
    for (const o of outcomes.splice(0)) live.done(o);
    for (const p of plan)
      if (p.state === "job" || p.state === "unknown")
        audit(
          one(p.id, p.workspace),
          p.state === "job"
            ? `waits for the person: a background job is running (${p.job?.command ?? "?"}, ${p.job?.minutes ?? 0} min)`
            : "waits for the person: Den can't tell when its turn ends",
        );
    sendJson(
      res,
      { ok: true, pending: list, agents: plan, run: live.progress() },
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

async function mcpServersRoute(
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

async function eventFeedsRoute(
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
  const { appFeedsView } = await import("./app-feed-service.js");
  sendJson(res, {
    ok: true,
    ...appFeedsView(ws),
    agents: projectAgentIds(d, ws),
  });
  return true;
}

async function eventFeedRoute(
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

async function mcpServerRoute(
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

async function modesRoute(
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

async function helpersRoute(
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

function workspacePermissionField(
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

function agentFence(d: AgentsResolved, rec: AgentRecord): PathFence {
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

function agentRoots(d: AgentsResolved, rec: AgentRecord, ws: string): string[] {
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

function agentMoveOf(v: unknown): AgentMove | null {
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
