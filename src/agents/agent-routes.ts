import * as fs from "fs";
import * as http from "http";
import {
  AgentError,
  FRESH_NOTE,
  agentRecord,
  changePersona,
  checkInstruction,
  checkRepoName,
  clearAgentHelpers,
  defaultId,
  freshNote,
  keepAgentConversation,
  listAgents,
  listPersonas,
  listRuntimes,
  moveAgent,
  orderAgent,
  orderWithin,
  pinAgent,
  registries,
  relaunchAgent,
  removeAgent,
  renameAgent,
  restartAgent,
  restartOutcomeOf,
  restartStateOf,
  restartWaitOf,
  resumeOrRelaunch,
  sendFirstInstruction,
  setAgentFolder,
  setAgentPermission,
  setAgentRepo,
  setAgentResumeOnRestart,
  startAgent,
  startFresh,
  stopAgent,
  workspaceRepoFolders,
} from "./agent-ops.js";
import { FIXTURE_MODES } from "../test-installs/fixture-person.js";
import {
  MAX_PATHS,
  agentFile,
  agentPathLinks,
  attachmentHeader,
} from "../ui/server/agent-paths.js";
import { checkIntent } from "../shared/agents/permissions.js";
import type { PermissionIntent } from "../shared/agents/permissions.js";
import {
  agentPrincipalOf,
  auditActorOf,
  fixturePersonOf,
  operatorActOf,
  personOrOperator,
  principalOf,
} from "../sign-in/request-guard.js";
import { agentResumeRefusal } from "../ui/server/agent-resume-grant.js";
import { handoffRoute } from "./handoff-cli.js";
import { clearAgentCompacting } from "../ui/server/context-watch-service.js";
import { getStateDir } from "../shared/paths.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import { recordAction } from "../logs-audit/audit.js";
import { resolveWorkspaceInput } from "../projects/environment-manager/workspaces.js";
import { sayToAgent } from "../ui/server/agent-say.js";
import { sendJson } from "../ui/server/http-helpers.js";
import {
  ONCE_ACTIONS,
  inFlightActions,
  onSignIn,
  restarted,
  sendError,
  sendStarted,
  startBody,
  webDeps,
} from "./agent-route-base.js";
import type { AgentRouteDeps } from "./agent-route-base.js";
import {
  agentFence,
  agentMoveOf,
  agentRoots,
  defaultConnect,
  detailsRoute,
  eventFeedRoute,
  eventFeedsRoute,
  helpersRoute,
  hubConnectRoute,
  mcpServerRoute,
  mcpServersRoute,
  modesRoute,
  restartLive,
  restartStatusRoute,
  rotationRoute,
  staleRoute,
  toolsRoute,
  workspacePermissionField,
} from "./agent-config-routes.js";
import {
  PERSONA_KEYS,
  conversations,
  forgetWait,
  guard,
  jsonBody,
  manyAgents,
  mcpActions,
  methodNotAllowed,
  personaRoute,
  plainSession,
  queryWorkspace,
  runtimePath,
  safeDecode,
} from "./agent-route-helpers.js";
import { applyModesNow } from "./agent-upkeep.js";
import { removeBlockers } from "./remove-blockers.js";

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
const CONVERSATIONS_PATH =
  /^\/api\/workspaces\/([^/]+)\/conversations(?:\/([^/]+)\/import)?$/;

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
      await import("../hub-link/hub-project-routes.js");
    const hub = HUB_PROJECT_ROUTE.exec(pathname);
    if (hub) return hubProjectRoute(req, res, hub[1], deps.hubProject);
  }
  if (pathname.endsWith("/hub-rename")) {
    const m = await import("../hub-link/hub-rename-routes.js");
    const hit = m.HUB_RENAME_ROUTE.exec(pathname);
    if (hit)
      return m.hubRenameRoute(req, res, hit[1], await m.defaultHubRenameDeps());
  }
  if (pathname.endsWith("/hub-create")) {
    const m = await import("../hub-link/hub-create-routes.js");
    const hit = m.HUB_CREATE_ROUTE.exec(pathname);
    if (hit)
      return m.hubCreateRoute(req, res, hit[1], await m.defaultHubCreateDeps());
  }
  if (pathname === "/api/hub/link-suggestions") {
    const [la, audit, guard] = await Promise.all([
      import("../hub-link/hub-link-all-routes.js"),
      import("../logs-audit/audit.js"),
      import("../sign-in/request-guard.js"),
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
    const m = await import("../hub-link/hub-groups-routes.js");
    return m.hubGroupsRoute(req, res, await m.defaultHubGroupsDeps());
  }
  if (pathname === "/api/hub/connect-review") {
    const [rv, audit, guard] = await Promise.all([
      import("../hub-link/hub-connect-review.js"),
      import("../logs-audit/audit.js"),
      import("../sign-in/request-guard.js"),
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
    const m = await import("../ui/server/hub-names-routes.js");
    return m.hubNamesRoute(req, res, await m.defaultHubNamesDeps());
  }
  if (pathname === "/api/hub/github" || pathname === "/api/hub/sync") {
    const svc = await import("../ui/server/hub-sync-service.js");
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
    const { hubStatus } = await import("../hub-link/hub.js");
    const { hubTokenRotation } = await import("../hub-link/hub-connect.js");
    const st = await (
      deps.hubStatus ?? (() => hubStatus({ rotation: hubTokenRotation() }))
    )();
    const rail =
      new URL(req.url ?? "/", "http://localhost").searchParams.get("rail") ===
      "1";
    const last = rail
      ? null
      : (deps.hubConnect ?? defaultConnect)?.lastResult();
    const { hubEditions } = await import("../hub-link/hub-editions.js");
    const { readDenConfig, readUserConfig } = await import("../shared/den-config.js");
    let editions = null;
    try {
      editions = hubEditions(readDenConfig().hub_editions);
    } catch {
      editions = null;
    }
    const tell = await import("../hub-link/hub-den-url.js");
    const denUrl = tell.denUrlTellProblem(tell.readDenUrlTell(getStateDir()));
    const hs = await import("../hub-link/hub-switch.js");
    const { withDefaultUrl } = await import("../hub-link/hub-default.js");
    const swDeps = await hs.hubSwitchDeps();
    const was = hs.readHubSwitch(swDeps.stateDir);
    const sw = hs.liveHubSwitch({
      ...swDeps,
      days: hs.switchDays((readUserConfig() as Record<string, unknown>).hub),
    });
    const sf = await import("../secrets/state-folder.js");
    const next = rail ? null : sf.takeConnectNext(getStateDir());
    const out = {
      ...withDefaultUrl(st),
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
        code: verb,
        ...(id ? { target: id } : {}),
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
      const r = await handoffRoute(d, id!, ws, await jsonBody(req));
      what = r.what;
      audit(what);
      sendJson(res, r.json);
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
        if (k !== "to" && k !== "pinned" && k !== "within" && k !== "shown")
          throw new AgentError(
            `${k}: unknown field (order takes to, pinned, within and shown)`,
            { usage: true },
          );
      if (body.pinned !== undefined) {
        if (typeof body.pinned !== "boolean")
          throw new AgentError("pinned is true or false", { usage: true });
        const r = await pinAgent(d, ws, id!, body.pinned);
        what = `${body.pinned ? "pin" : "unpin"} ${id} in ${ws}`;
        audit(what);
        sendJson(res, { ok: true, agent: id, ...r });
      } else if (body.within !== undefined) {
        if (body.within !== "pinned" && body.within !== "mine")
          throw new AgentError("within is pinned or mine", { usage: true });
        if (!Array.isArray(body.shown))
          throw new AgentError("shown is the ids now on screen, in order", {
            usage: true,
          });
        const r = await orderWithin(d, ws, id!, body.within, body.shown);
        what = `move ${id} in ${body.within}`;
        audit(what);
        sendJson(res, { ok: true, agent: id, ...r });
      } else {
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
      }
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
      const { skipBlocked } = await jsonBody(req);
      const blockers = skipBlocked === true ? removeBlockers(id!) : [];
      const removed = blockers.length ? [] : await removeAgent(d, id!, ws);
      for (const r of removed) await forgetWait(r.agent);
      audit(what, blockers.length ? blockers.join(", ") : undefined);
      sendJson(res, {
        ok: true,
        removed,
        ...(blockers.length ? { skipped: [{ agent: id, blockers }] } : {}),
      });
    } else {
      const run = () => resumeOrRelaunch(d, id!, ws);
      const { restartQueue } =
        await import("../ui/server/restart-queue-service.js");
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
export { webDeps, onSignIn, earlyExitAnswer } from "./agent-route-base.js";
export type { AgentRouteDeps } from "./agent-route-base.js";
export {
  noteStartedWithoutHub,
  noteHostRestarted,
  hostRestartAudit,
  hostKeptAudit,
  refreshTerminalHost,
  terminalHostRefreshing,
  hostRefreshFailedLine,
  noteRanWhileAway,
  noteRanWhileLoggedOut,
  consoleTick,
  logoutWatchTick,
  startLogoutWatch,
  startAgentUpkeep,
  applyModesNow,
} from "./agent-upkeep.js";
