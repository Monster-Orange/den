import { apiOnlyNames } from "../shared/agents/api-only.js";
import { hubSkillsOffIn } from "../shared/agents/hub-skills-store.js";
import { typedAs } from "./sends-line.js";
import { SizeLead } from "./term-size-lead.js";
import { homeTilde } from "./home-tilde.js";
import * as fs from "fs";
import type * as http from "http";
import * as path from "path";
import { readCatalog } from "../projects/environment-manager/catalog.js";
import {
  pruneUploads,
  uploadPath,
  uploadsRoot,
  UPLOAD_DEFAULTS,
  type UploadSettings,
} from "../shared/agents/uploads.js";
import { SERVER_SCOPE, isServerScope } from "../shared/agents/server-agent.js";
import {
  personKey,
  withAgentStates,
  type AgentStateDeps,
} from "../ui/server/agent-state.js";
import type { Duplex } from "stream";
import {
  getActiveWorkspaces,
  readWorkspacesFile,
  listWorkspaceServices,
} from "../projects/environment-manager/workspaces.js";
import { getStateDir } from "../shared/paths.js";
import { product } from "../shared/product.js";
import { revokedAgentIds } from "../sign-in/actor-token.js";
import { rowMessages } from "../outbox/row.js";
import { agentFilesDir, listRecords } from "../shared/agents/records.js";
import { mcpLoadFailures } from "../shared/agents/hub-mcp-connect.js";
import {
  readCompacting,
  readInstructionCheck,
} from "../shared/agents/context-watch.js";
import { healRecordWorkspaces } from "../shared/agents/heal-workspace.js";
import { readClearedAt } from "../shared/agents/helpers-cleared.js";
import { softNewlineSeq } from "../shared/agents/catalog.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import type {
  RotationEntry,
  RotationInfo,
  RotationPolicy,
} from "../shared/agents/rotation.js";
import { connectHost, noHost, type HostClient } from "./client.js";
import { parseSessionName } from "./names.js";
import { sessionPaths } from "./paths.js";
import { loadPty, type PtyLoad } from "./pty.js";
import type { SessionInfo } from "./types.js";
import {
  HELPER_DEFAULTS,
  type HelperSettings,
} from "../shared/agents/helpers.js";
import {
  HelperRows,
  SERVER_HELPER_ROWS,
  type HelperAsk,
} from "../ui/server/helper-rows.js";
import {
  agentsListWaits,
  readAgentsConfig,
  DEFAULT_EXITED_SHELL_MINUTES,
  readSessionsConfig,
} from "../shared/den-config.js";
import { stopSession } from "./stop.js";
import { forgetOperatorShell } from "../test-installs/test-operator.js";
import { hubTokenProblem } from "../hub-link/hub.js";
import {
  agentRows,
  defaultHubNow,
  isStoppedState,
  mcpStaleOf,
  restartReasons,
  loginAccount,
  newerOf,
  noteEnded,
  rowHelpers,
  type AgentRow,
} from "../agents/agent-ops.js";
import { standingOf } from "../agents/standing-row.js";
import { marksOf, rowFacts } from "../agents/rows-facts.js";
import type { AgentRecord, Override } from "../shared/agents/records.js";
import { state as sessionState } from "./sessions-command.js";
import { answerReplay, claudePane } from "./replay-end.js";
import { recordAction } from "../logs-audit/audit.js";
import { sendJson } from "../ui/server/http-helpers.js";
import { agentOrderOf, inAgentOrder } from "../shared/agents/order.js";
import { annotateRows } from "../shared/agents/pins.js";
import { agentHubWork } from "../hub-link/hub-delivery-service.js";
import {
  agentHubBound,
  usesInstallToken,
} from "../hub-link/hub-agent-tokens.js";
import { hubToolsRestarting } from "../hub-link/hub-tools-service.js";
import { restartingKeys } from "../ui/server/restart-live.js";
import { firstInput, terminalReportOnly, type InputSink } from "./input.js";
import {
  clearDraft,
  draftPending,
  noteInput,
} from "../shared/agents/draft-input.js";
import {
  agentPrincipalOf,
  agentRowFilter,
  auditActorOf,
  operatorActOf,
  principalOf,
} from "../sign-in/request-guard.js";
import {
  acceptWebSocket,
  handshakeRefusal,
  refuseUpgrade,
  WS_CLOSE,
} from "../shared/http/websocket.js";
import { type BlockedRow, blockedRow } from "../agents/remove-blockers.js";

function skillPacksOf(v: unknown): { skillPacks?: "off" | "on" | string[] } {
  if (v === "off" || v === false) return { skillPacks: "off" };
  if (v === "on" || v === true) return { skillPacks: "on" };
  if (Array.isArray(v) && v.every((x) => typeof x === "string"))
    return { skillPacks: [...(v as string[])] };
  return {};
}

export interface SessionRouteDeps extends InputSink {
  stateDir?: () => string;
  dist?: () => string;
  connectExisting?: () => Promise<HostClient | null>;
  activeWorkspaces?: () => string[];
  workspaceExists?: (ws: string) => boolean;
  pty?: () => PtyLoad;
  waitingAgents?: () => ReadonlySet<string>;
  waitingWhy?: () => ReadonlyMap<string, string>;
  activity?: () => ReadonlyMap<string, "working" | "idle">;
  typed?: (id: string) => void;
  draftWaiting?: (agent: string) => number;
  rotationPolicy?: () => (rec: AgentRecord) => RotationPolicy | undefined;
  restartResume?: () => (rec: AgentRecord) => boolean;
  modeOf?: () => (
    rec: AgentRecord,
    pid?: number,
  ) =>
    | {
        want: string;
        source?: string;
        running?: string;
        own?: true;
        followed?: string;
      }
    | undefined;
  helperSettings?: () => HelperSettings | undefined;
  helperRows?: HelperRows | null;
  rowHelpers?: typeof rowHelpers;
  exitedShellMinutes?: () => number;
  hubNow?: () => Promise<string | null>;
  uploadSettings?: () => UploadSettings;
  closeGrace?: () => number;
  sizeClaimGraceMs?: () => number;
  sizeLeaveGraceMs?: () => number;
  ioPingMs?: () => number;
  repoNames?: (ws: string) => ReadonlySet<string> | null;
  now?: () => Date;
  listWaits?: () => ListWaits;
  agentStates?: () => AgentStateDeps;
}

interface ListWaits {
  host_timeout_seconds: number;
  refresh_timeout_seconds: number;
}

interface Resolved {
  stateDir: () => string;
  dist: () => string;
  connectExisting: () => Promise<HostClient | null>;
  activeWorkspaces: () => string[];
  workspaceExists: (ws: string) => boolean;
  pty: () => PtyLoad;
  waitingAgents: () => ReadonlySet<string>;
  waitingWhy: () => ReadonlyMap<string, string>;
  activity: () => ReadonlyMap<string, "working" | "idle">;
  typed: (id: string, sent: boolean, moved: boolean) => void;
  draftWaiting: (agent: string) => number;
  rotationPolicy?: SessionRouteDeps["rotationPolicy"];
  restartResume?: SessionRouteDeps["restartResume"];
  modeOf?: SessionRouteDeps["modeOf"];
  helperSettings: () => HelperSettings | undefined;
  helperRows: HelperRows | null;
  rowHelpers: typeof rowHelpers;
  exitedShellMinutes: () => number;
  hubNow: () => Promise<string | null>;
  uploadSettings: () => UploadSettings;
  closeGrace: () => number;
  sizeClaimGraceMs: () => number;
  sizeLeaveGraceMs: () => number;
  ioPingMs: () => number;
  repoNames: (ws: string) => ReadonlySet<string> | null;
  now: () => Date;
  listWaits: () => ListWaits;
}

const WS_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

function resolve(d: SessionRouteDeps = {}): Resolved {
  const stateDir = d.stateDir ?? (() => getStateDir());
  return {
    stateDir,
    dist: d.dist ?? (() => product().name),
    listWaits:
      d.listWaits ??
      (() => {
        try {
          return agentsListWaits();
        } catch {
          return { host_timeout_seconds: 10, refresh_timeout_seconds: 15 };
        }
      }),
    connectExisting:
      d.connectExisting ??
      (async () => {
        try {
          return await connectHost(sessionPaths(stateDir()).socket);
        } catch (e) {
          if (noHost(e)) return null;
          throw e;
        }
      }),
    helperSettings:
      d.helperSettings ??
      (() => {
        try {
          return readAgentsConfig().helpers;
        } catch {
          return undefined;
        }
      }),
    helperRows: d.helperRows === undefined ? SERVER_HELPER_ROWS : d.helperRows,
    rowHelpers: d.rowHelpers ?? rowHelpers,
    activeWorkspaces: d.activeWorkspaces ?? (() => getActiveWorkspaces()),
    workspaceExists:
      d.workspaceExists ??
      ((ws) =>
        Object.prototype.hasOwnProperty.call(
          readWorkspacesFile().workspaces ?? {},
          ws,
        )),
    pty: d.pty ?? (() => loadPty()),
    waitingAgents: d.waitingAgents ?? (() => new Set<string>()),
    waitingWhy: d.waitingWhy ?? (() => new Map<string, string>()),
    activity: d.activity ?? (() => new Map<string, "working" | "idle">()),
    typed:
      d.typed ??
      ((id, ...keys) =>
        void import("../notifications/notification-service.js")
          .then((m) => m.personTyped(id, ...keys))
          .catch(() => undefined)),
    draftWaiting: d.draftWaiting ?? defaultDraftWaiting,
    hubNow: d.hubNow ?? (() => defaultHubNow()),
    closeGrace: d.closeGrace ?? (() => readSessionsConfig().closeGraceSeconds),
    sizeClaimGraceMs:
      d.sizeClaimGraceMs ??
      (() => readSessionsConfig().sizeClaimGraceSeconds * 1000),
    sizeLeaveGraceMs:
      d.sizeLeaveGraceMs ??
      (() => readSessionsConfig().sizeLeaveGraceSeconds * 1000),
    ioPingMs: d.ioPingMs ?? (() => readSessionsConfig().ioPingSeconds * 1000),
    uploadSettings:
      d.uploadSettings ??
      (() => readAgentsConfig().uploads ?? { ...UPLOAD_DEFAULTS }),
    repoNames:
      d.repoNames ??
      ((ws) => {
        try {
          const cfg = readWorkspacesFile().workspaces?.[ws];
          if (!cfg) return null;
          return new Set(
            listWorkspaceServices(cfg, readCatalog(), ws).map(
              (r) => r.address.split("/")[0],
            ),
          );
        } catch {
          return null;
        }
      }),
    now: d.now ?? (() => new Date()),
    exitedShellMinutes:
      d.exitedShellMinutes ??
      (() => {
        try {
          return (
            readAgentsConfig().exitedShellMinutes ??
            DEFAULT_EXITED_SHELL_MINUTES
          );
        } catch {
          return DEFAULT_EXITED_SHELL_MINUTES;
        }
      }),
    ...(d.rotationPolicy ? { rotationPolicy: d.rotationPolicy } : {}),
    ...(d.restartResume ? { restartResume: d.restartResume } : {}),
    ...(d.modeOf ? { modeOf: d.modeOf } : {}),
  };
}

export const IO_PROTOCOL = "den.io";

const IO_PATH = /^\/api\/sessions\/([^/]+)\/io$/;
const UPLOAD_PATH = /^\/api\/sessions\/([^/]+)\/uploads$/;
const CLOSE_PATH = /^\/api\/sessions\/([^/]+)\/close$/;
const VIEWERS = new Map<
  string,
  Set<{ open: boolean; send(d: string): void }>
>();

const LEADS = new Map<string, SizeLead<string>>();
const VIEW_IDS = new WeakMap<object, string>();
const VIEW_ID = /^[A-Za-z0-9_-]{8,64}$/;
const PANE_CLOSED = 4000;
const GOING_AWAY = 1001;
let unnamedViews = 0;

function tellLead(id: string): void {
  const lead = LEADS.get(id);
  const set = VIEWERS.get(id);
  if (!lead || !set) return;
  for (const v of set)
    if (v.open)
      v.send(
        JSON.stringify({
          type: "lead",
          yours: lead.holds(VIEW_IDS.get(v) ?? ""),
          held: lead.held(),
        }),
      );
}

let draftCounts: ((agent: string) => number) | null = null;
let draftCountsLoading = false;
function defaultDraftWaiting(agent: string): number {
  if (!draftCounts && !draftCountsLoading) {
    draftCountsLoading = true;
    void Promise.all([
      import("../agents/agent-ops.js"),
      import("../hub-link/hub-delivery-service.js"),
    ])
      .then(([ops, hub]) => {
        draftCounts = (a) => ops.draftWaiting(a) + hub.hubWaitingOnDraft(a);
      })
      .catch(() => {
        draftCountsLoading = false;
      });
  }
  return draftCounts ? draftCounts(agent) : 0;
}

const DRAFT_WAITING_LOOK_MS = 1000;

function tellViewers(id: string): void {
  const set = VIEWERS.get(id);
  if (!set) return;
  const frame = JSON.stringify({ type: "viewers", n: set.size });
  for (const v of set) if (v.open) v.send(frame);
}

export interface ListedSession extends BlockedRow {
  id: string;
  place?: number;
  name: string;
  workspace: string;
  server?: boolean;
  kind: "agent" | "session";
  launchd?: string;
  label: string;
  agent?: string;
  displayName?: string;
  sessionTitle?: string;
  softNewline?: string;
  project?: string;
  repo?: string;
  repoMissing?: boolean;
  outside?: boolean;
  orphan?: boolean;
  persona?: string;
  runtime?: string;
  runtimeLabel?: string;
  model?: string;
  signIn?: string;
  hubBound?: boolean;
  subagentModel?: string;
  subagentModelFrom?: "persona" | "org" | "default";
  version?: string;
  newer?: string;
  permission?: string;
  mode?: string;
  modeSource?: string;
  modeRunning?: string;
  modeOwn?: boolean;
  skillPacks?: "off" | "on" | string[];
  skillsOff?: string[];
  modeFollowed?: string;
  allow?: string[];
  overrides?: Override[];
  resumeOnRestart?: boolean;
  resumesOnRestart?: boolean;
  cwd?: string;
  folder?: string;
  state: string;
  exited: boolean;
  exitCode?: number;
  startedAt?: string;
  attachable: boolean;
  resumable?: boolean;
  personaChange?: boolean;
  noResume?: string;
  stoppedAt?: string;
  endedAt?: string;
  interruptedAt?: string;
  tokenRevoked?: boolean;
  messages?: import("../outbox/row.js").RowMessages;
  waiting?: boolean;
  waitingWhy?: string;
  activity?: "working" | "idle";
  trustDeclined?: true;
  handoffOnFile?: true;
  restartFailed?: { at: string; why: string };
  hubWork?: import("../hub-link/hub-delivery-loop.js").AgentHubWork;
  rotation?: RotationInfo;
  handoffQueued?: AgentRow["handoffQueued"];
  lastRotation?: RotationEntry;
  helpers?: AgentRow["helpers"];
  helpersPending?: true;
  mcpStale?: AgentRow["mcpStale"];
  mcpFailed?: AgentRow["mcpFailed"];
  toolsRestarting?: true;
  restartQueued?: true;
  compacting?: {
    active: boolean;
    count: number;
    rangAt?: string;
    paused?: true;
  };
  attn?: "needs" | "done" | "working" | "idle";
  attnSince?: string;
  attnWhat?: string;
  instructions?: {
    totalBytes: number;
    tokens: number;
    sharePercent: number;
    contextTokens: number;
    largest?: { path: string; bytes: number };
  };
}

export function contextFields(
  stateDir: string,
  id: string,
  stopped: boolean,
): Pick<ListedSession, "compacting" | "instructions"> {
  const dir = agentFilesDir(stateDir, id);
  const out: Pick<ListedSession, "compacting" | "instructions"> = {};
  const c = readCompacting(dir);
  if (c && ((c.active && !stopped) || c.paused))
    out.compacting = {
      active: c.active && !stopped,
      count: c.count ?? 0,
      ...(c.rangAt ? { rangAt: c.rangAt } : {}),
      ...(c.paused ? { paused: true as const } : {}),
    };
  const i = readInstructionCheck(dir);
  if (i?.over)
    out.instructions = {
      totalBytes: i.totalBytes,
      tokens: i.tokens,
      sharePercent: i.sharePercent,
      contextTokens: i.contextTokens,
      ...(i.largest ? { largest: i.largest } : {}),
    };
  return out;
}

export async function leaveExitedShells(
  c: Pick<HostClient, "forget">,
  sessions: SessionInfo[],
  d: Pick<Resolved, "stateDir" | "exitedShellMinutes" | "now">,
): Promise<SessionInfo[]> {
  const minutes = d.exitedShellMinutes();
  if (!(minutes > 0)) return sessions;
  const before = d.now().getTime() - minutes * 60_000;
  const due = sessions.filter(
    (s) =>
      s.exited && !s.unread && s.exitedAt && Date.parse(s.exitedAt) <= before,
  );
  if (!due.length) return sessions;
  const agents = new Set(listRecords(d.stateDir()).map((r) => r.session?.id));
  const gone = new Set<string>();
  for (const s of due) {
    if (agents.has(s.ref.id)) continue;
    try {
      await c.forget(s.ref.id);
      gone.add(s.ref.id);
    } catch {
      /* empty */
    }
  }
  return sessions.filter((s) => !gone.has(s.ref.id));
}

function ownAgentsConfig() {
  try {
    return readAgentsConfig().agents;
  } catch {
    return {};
  }
}

export function listedSessions(
  sessions: SessionInfo[],
  d: Pick<Resolved, "stateDir" | "dist" | "activeWorkspaces"> &
    Partial<
      Pick<
        Resolved,
        "waitingAgents" | "waitingWhy" | "activity" | "workspaceExists"
      >
    > &
    Partial<Pick<Resolved, "helperSettings" | "repoNames">> &
    Pick<SessionRouteDeps, "rotationPolicy" | "restartResume" | "modeOf"> & {
      workspaces?: () => Record<string, { name?: unknown }>;
      hubWork?: (
        id: string,
      ) => import("../hub-link/hub-delivery-loop.js").AgentHubWork | null;
      helpersOf?: HelpersOf;
      env?: NodeJS.ProcessEnv;
    },
  also?: string,
  hubUrl?: string | null,
): ListedSession[] {
  const account = loginAccount(d.env ?? process.env);
  const dist = d.dist();
  const active = new Set(d.activeWorkspaces());
  if (also) active.add(also);
  active.add(SERVER_SCOPE);
  let all = listRecords(d.stateDir());
  if (
    d.workspaceExists &&
    all.some(
      (r) =>
        !active.has(r.workspace) &&
        !isServerScope(r.workspace) &&
        !d.workspaceExists!(r.workspace),
    )
  ) {
    try {
      const ws = (d.workspaces ?? (() => readWorkspacesFile().workspaces))();
      if (healRecordWorkspaces(d.stateDir(), ws, isServerScope).length)
        all = listRecords(d.stateDir());
    } catch {
      /* empty */
    }
  }
  const orphanWs = new Set<string>();
  if (d.workspaceExists)
    for (const r of all)
      if (
        !active.has(r.workspace) &&
        !isServerScope(r.workspace) &&
        !d.workspaceExists(r.workspace)
      )
        orphanWs.add(r.workspace);
  for (const w of orphanWs) active.add(w);
  const mine = sessions.filter((s) => {
    const p = parseSessionName(s.name, dist);
    return p !== null && active.has(p.workspace);
  });
  const records = all.filter((r) => active.has(r.workspace));
  const revoked = revokedAgentIds(d.stateDir());
  const messagesFor = rowMessages(d.stateDir());
  const toolsRestarting = hubToolsRestarting();
  const heldByDen = new Set(restartingKeys());
  const waiting = d.waitingAgents?.() ?? new Set<string>();
  const why = d.waitingWhy?.() ?? new Map<string, string>();
  const doing = d.activity?.() ?? new Map<string, "working" | "idle">();
  const out: ListedSession[] = [];
  const agentSessions = new Set<string>();
  noteEnded(d.stateDir(), mine, records);
  const helperSettings = d.helperSettings?.();
  const restartOf = d.restartResume?.();
  const modeOf = d.modeOf?.();
  const repoSets = new Map<string, ReadonlySet<string> | null>();
  const repoGone = (ws: string, repo: string): boolean => {
    if (!d.repoNames) return false;
    if (!repoSets.has(ws)) repoSets.set(ws, d.repoNames(ws));
    const set = repoSets.get(ws);
    return set ? !set.has(repo) : false;
  };
  const ownPacks = ownAgentsConfig();
  const marked = marksOf(d.stateDir());
  const offNow = hubSkillsOffIn(d.stateDir());
  const policyOf = d.rotationPolicy?.();
  for (const r of agentRows(mine, records, d.stateDir(), policyOf)) {
    const rec = records.find((x) => x.id === r.agent)!;
    const s = r.session;
    if (s) agentSessions.add(s.ref.id);
    out.push({
      id: s?.ref.id ?? rec.session.id,
      name: s?.name ?? rec.sessionName,
      workspace: rec.workspace,
      ...(isServerScope(rec.workspace) ? { server: true } : {}),
      kind: "agent",
      label: rec.id,
      agent: rec.id,
      ...(rec.displayName ? { displayName: rec.displayName } : {}),
      ...(r.sessionTitle ? { sessionTitle: r.sessionTitle } : {}),
      softNewline: softNewlineSeq(getRuntime(rec.runtime)?.catalog),
      ...(rec.project ? { project: rec.project } : {}),
      ...(rec.repo ? { repo: rec.repo } : {}),
      ...(rec.repo && repoGone(rec.workspace, rec.repo)
        ? { repoMissing: true }
        : {}),
      ...(orphanWs.has(rec.workspace) ? { orphan: true } : {}),
      ...(rec.outside ? { outside: true } : {}),
      persona: rec.persona,
      runtime: rec.runtime,
      ...(getRuntime(rec.runtime)?.label
        ? { runtimeLabel: getRuntime(rec.runtime)?.label }
        : {}),
      ...(rec.model ? { model: rec.model } : {}),
      ...(r.subagentModel
        ? {
            subagentModel: r.subagentModel,
            subagentModelFrom: r.subagentModelFrom,
          }
        : {}),
      ...(rec.signIn ? { signIn: rec.signIn.label } : {}),
      ...(rec.version ? { version: rec.version } : {}),
      ...newerOf(rec),
      ...(rec.permission ? { permission: rec.permission } : {}),
      ...(() => {
        if (!modeOf || !s || s.exited) return {};
        const m = modeOf(rec, s.pid);
        return m
          ? {
              mode: m.want,
              ...(m.source ? { modeSource: m.source } : {}),
              ...(m.running ? { modeRunning: m.running } : {}),
              ...(m.own ? { modeOwn: true } : {}),
              ...(m.followed ? { modeFollowed: m.followed } : {}),
            }
          : {};
      })(),
      ...skillPacksOf(ownPacks[rec.id]?.skillPacks),
      ...(rec.skillsOff?.length ? { skillsOff: offNow(rec.skillsOff) } : {}),
      ...(rec.allow?.length ? { allow: [...rec.allow] } : {}),
      ...(rec.overrides?.length ? { overrides: [...rec.overrides] } : {}),
      ...(rec.resumeOnRestart !== undefined
        ? { resumeOnRestart: rec.resumeOnRestart }
        : {}),
      ...(restartOf ? { resumesOnRestart: restartOf(rec) } : {}),
      cwd: rec.cwd,
      state: r.state,
      exited: !s || s.exited === true,
      ...(s?.exitCode !== undefined ? { exitCode: s.exitCode } : {}),
      ...(s?.launchd ? { launchd: s.launchd } : {}),
      ...(r.startedAt ? { startedAt: r.startedAt } : {}),
      attachable: Boolean(s),
      resumable: r.resumable,
      ...blockedRow(rec.id, r.state),
      ...(r.personaChange ? { personaChange: true } : {}),
      ...(r.noResume ? { noResume: r.noResume } : {}),
      ...(r.stoppedAt ? { stoppedAt: r.stoppedAt } : {}),
      ...(r.endedAt ? { endedAt: r.endedAt } : {}),
      ...(r.interruptedAt ? { interruptedAt: r.interruptedAt } : {}),
      ...(r.rotation ? { rotation: r.rotation } : {}),
      ...(r.handoffQueued ? { handoffQueued: r.handoffQueued } : {}),
      ...(r.lastRotation ? { lastRotation: r.lastRotation } : {}),
      ...(revoked.has(rec.id) && s && !s.exited ? { tokenRevoked: true } : {}),
      ...(() => {
        const messages = messagesFor(rec.id);
        return messages ? { messages } : {};
      })(),
      ...(waiting.has(rec.id) && s && !s.exited
        ? {
            waiting: true,
            ...(why.has(rec.id) ? { waitingWhy: why.get(rec.id) } : {}),
          }
        : {}),
      ...((r.trustWait || r.accountWait) && s && !s.exited
        ? { waiting: true, waitingWhy: r.trustWait ? "trust" : "account" }
        : {}),
      ...(doing.has(rec.id) &&
      s &&
      !s.exited &&
      !waiting.has(rec.id) &&
      !r.trustWait &&
      !r.accountWait
        ? { activity: doing.get(rec.id) }
        : {}),
      ...(r.trustDeclined ? { trustDeclined: true as const } : {}),
      ...(r.handoffOnFile ? { handoffOnFile: true as const } : {}),
      ...(r.restartFailed ? { restartFailed: { ...r.restartFailed } } : {}),
      ...standingOf(r),
      ...rowFacts(d.stateDir(), rec, r, marked, policyOf?.(rec)?.onPrMerged),
      ...(() => {
        const w = (d.hubWork ?? agentHubWork)(rec.id);
        return w ? { hubWork: w } : {};
      })(),
      ...(() => {
        if (r.state !== "running") return {};
        const hub =
          hubUrl === undefined
            ? undefined
            : mcpStaleOf(agentFilesDir(d.stateDir(), rec.id), hubUrl, {
                waiting: hubUrl === null && hubTokenProblem() !== null,
              });
        const st = restartReasons(hub, rec, r.startedAt, d.stateDir(), account);
        return st ? { mcpStale: st } : {};
      })(),
      ...(() => {
        if (r.state !== "running") return {};
        const failed = mcpLoadFailures(d.stateDir(), rec);
        return failed.length ? { mcpFailed: failed } : {};
      })(),
      ...(typeof hubUrl === "string" && !usesInstallToken(rec)
        ? { hubBound: agentHubBound(d.stateDir(), rec.id) }
        : {}),
      ...(toolsRestarting.has(rec.id)
        ? { toolsRestarting: true as const }
        : heldByDen.has(`${rec.workspace}/${rec.id}`)
          ? { restartQueued: true as const }
          : {}),
      ...contextFields(d.stateDir(), rec.id, isStoppedState(r.state)),
      ...(() => {
        const live = !isStoppedState(r.state);
        const clearedAt = readClearedAt(agentFilesDir(d.stateDir(), rec.id));
        const h = d.helpersOf
          ? d.helpersOf(rec, live, clearedAt, r.startedAt)
          : rowHelpers(
              rec,
              live,
              helperSettings,
              process.env,
              Date.now(),
              clearedAt,
              r.startedAt,
            );
        return h ? { helpers: h } : {};
      })(),
    });
  }
  for (const s of mine) {
    if (agentSessions.has(s.ref.id)) continue;
    const p = parseSessionName(s.name, dist)!;
    out.push({
      id: s.ref.id,
      name: s.name,
      workspace: p.workspace,
      kind: "session",
      label: p.name,
      softNewline: "\r",
      state: sessionState(s),
      exited: s.exited === true,
      ...(s.exitCode !== undefined ? { exitCode: s.exitCode } : {}),
      ...(s.launchd ? { launchd: s.launchd } : {}),
      startedAt: s.startedAt,
      ...(s.inputAt ? { inputAt: s.inputAt } : {}),
      ...(s.cwd ? { cwd: s.cwd, folder: homeTilde(s.cwd) } : {}),
      attachable: true,
    });
  }
  const order = [...active];
  const saved = new Map<string, readonly string[]>();
  const orderOf = (ws: string) => {
    if (!saved.has(ws)) saved.set(ws, agentOrderOf(ws));
    return saved.get(ws)!;
  };
  annotateRows(out, orderOf);
  return inAgentOrder(
    out.sort(
      (a, b) =>
        order.indexOf(a.workspace) - order.indexOf(b.workspace) ||
        (a.startedAt ?? "").localeCompare(b.startedAt ?? "") ||
        a.label.localeCompare(b.label),
    ),
    (r) =>
      r.kind === "agent" && r.agent
        ? { ws: r.workspace, id: r.agent, startedAt: r.startedAt }
        : null,
    orderOf,
  );
}

type HelpersOf = (
  rec: AgentRecord,
  live: boolean,
  clearedAt: number | undefined,
  liveSince: string | undefined,
) => AgentRow["helpers"];

async function listWithHelpers(
  sessions: SessionInfo[],
  d: Resolved,
  also?: string,
  hubUrl?: string | null,
): Promise<ListedSession[]> {
  const rows = d.helperRows;
  if (!rows) return listedSessions(sessions, d, also, hubUrl);
  const settings = d.helperSettings();
  const all = { ...HELPER_DEFAULTS, ...settings };
  const asks: HelperAsk[] = [];
  const where = [d.stateDir(), process.env.HOME, process.env.CLAUDE_CONFIG_DIR];
  const stampOf = (rec: AgentRecord): string | null => {
    try {
      return getRuntime(rec.runtime)?.helpersStamp?.(rec) ?? null;
    } catch {
      return null;
    }
  };
  const helpersOf: HelpersOf = (rec, live, clearedAt, liveSince) => {
    const ask: HelperAsk = {
      id: rec.id,
      key: JSON.stringify([
        where,
        stampOf(rec),
        rec.runtime,
        rec.resumeToken,
        live,
        clearedAt ?? null,
        liveSince ?? null,
        all,
      ]),
      compute: () =>
        d.rowHelpers(
          rec,
          live,
          settings,
          process.env,
          Date.now(),
          clearedAt,
          liveSince,
        ),
    };
    asks.push(ask);
    return rows.peek(ask);
  };
  const first = listedSessions(sessions, { ...d, helpersOf }, also, hubUrl);
  const fresh = await rows.ensure(
    asks,
    all.refreshSeconds * 1000,
    all.factsCacheMb * 1024 * 1024,
    { waitMs: all.listWaitSeconds * 1000, restMs: all.readerRestMs },
  );
  if (fresh) asks.length = 0;
  const listed = fresh
    ? listedSessions(sessions, { ...d, helpersOf }, also, hubUrl)
    : first;
  const pending = new Set(asks.filter((a) => !rows.known(a)).map((a) => a.id));
  if (!pending.size) return listed;
  return listed.map((r) =>
    r.kind === "agent" && r.agent && pending.has(r.agent)
      ? { ...r, helpersPending: true as const }
      : r,
  );
}

export const SESSION_HELPERS_PATH = "/api/sessions/helpers";

export async function handleSessionList(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  ioAllowed: boolean,
  deps: SessionRouteDeps = {},
): Promise<boolean> {
  if (pathname === "/api/sessions/helpers")
    return helpersRunning(req, res, deps);
  if (pathname !== "/api/sessions") return false;
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET");
    sendJson(res, { ok: false, error: "method not allowed" }, 405);
    return true;
  }
  const d = resolve(deps);
  const pty = d.pty();
  let sessions: SessionInfo[] = [];
  let host = false;
  let hostError: string | undefined;
  const waits = d.listWaits();
  try {
    const c = await d.connectExisting();
    if (c) {
      host = true;
      try {
        const listed = await c.list({
          timeoutMs: waits.host_timeout_seconds * 1000,
        });
        sessions = await leaveExitedShells(c, listed, d);
      } finally {
        c.close();
      }
    }
  } catch (e) {
    hostError = (e as Error).message;
  }
  const asked = new URL(req.url ?? "/", "http://localhost").searchParams.get(
    "ws",
  );
  const wanted =
    asked && WS_NAME.test(asked)
      ? {
          workspace: asked,
          active: d.activeWorkspaces().includes(asked),
          known: d.workspaceExists(asked),
        }
      : null;
  const keep = agentRowFilter(req);
  const listed = await listWithHelpers(
    sessions,
    d,
    wanted?.known ? wanted.workspace : undefined,
    sessions.length ? await d.hubNow().catch(() => undefined) : undefined,
  );
  let states: AgentStateDeps | undefined;
  try {
    states = deps.agentStates?.();
  } catch {
    states = undefined;
  }
  const rows = states
    ? withAgentStates(listed, personKey(req), states)
    : listed;
  sendJson(res, {
    sessions: keep ? rows.filter((r) => keep(r.workspace)) : rows,
    workspaces: keep ? d.activeWorkspaces().filter(keep) : d.activeWorkspaces(),
    ...(wanted ? { requested: wanted } : {}),
    host,
    ...(hostError ? { hostError } : {}),
    ...(rows.some((r) => r.helpersPending) ? { helpersPending: true } : {}),
    refreshTimeoutSeconds: waits.refresh_timeout_seconds,
    backend: pty.available
      ? { id: "den-pty", available: true }
      : { id: "den-pty", available: false, reason: pty.reason },
    io: { allowed: ioAllowed },
    apiOnly: apiOnlyNames(d.stateDir()),
  });
  return true;
}

export function isSessionIoPath(pathname: string): boolean {
  return IO_PATH.test(pathname);
}

const TEXT = (code: number) =>
  code === 400
    ? "Bad Request"
    : code === 404
      ? "Not Found"
      : code === 426
        ? "Upgrade Required"
        : "Service Unavailable";

function servedSession(
  s: SessionInfo,
  target: string,
  d: Resolved,
  active: ReadonlySet<string>,
): boolean {
  const p = parseSessionName(s.name, d.dist());
  return (
    p !== null &&
    (active.has(p.workspace) ||
      isServerScope(p.workspace) ||
      d.workspaceExists(p.workspace)) &&
    (s.ref.id === target || s.name === target)
  );
}

async function ioRefusal(
  target: string,
  d: Resolved,
): Promise<{ status: number; error: string; code: string } | null> {
  let c: HostClient | null;
  try {
    c = await d.connectExisting();
  } catch (e) {
    return {
      status: 503,
      error: `the session host: ${(e as Error).message}`,
      code: "session_host",
    };
  }
  if (!c)
    return {
      status: 404,
      error: `no session "${target}" (no session host is running)`,
      code: "not_found",
    };
  try {
    const active = new Set(d.activeWorkspaces());
    const found = (await c.list()).some((s) =>
      servedSession(s, target, d, active),
    );
    return found
      ? null
      : {
          status: 404,
          error: `no session "${target}" here`,
          code: "not_found",
        };
  } catch (e) {
    return {
      status: 503,
      error: `the session host: ${(e as Error).message}`,
      code: "session_host",
    };
  } finally {
    c.close();
  }
}

function operatorAttachRefusal(
  req: http.IncomingMessage,
  s: SessionInfo,
  target: string,
  d: Resolved,
): { status: number; error: string; code: string } | null {
  if (!operatorActOf(req)) return null;
  if (
    listRecords(d.stateDir()).some(
      (r) => r.session?.id === s.ref.id || r.sessionName === s.name,
    )
  )
    return {
      status: 403,
      error: `${s.name} is an agent's terminal, not a test terminal.`,
      code: "agent_session",
    };
  if (s.exited) forgetOperatorShell(s.ref.id);
  if (s.exited || s.ref.id !== target)
    return {
      status: 403,
      error: "The test operator opens only its own test terminals.",
      code: "fixture_scope",
    };
  return null;
}

async function servedTarget(
  target: string,
  d: Resolved,
): Promise<
  { s: SessionInfo } | { status: number; error: string; code: string }
> {
  let c: HostClient | null;
  try {
    c = await d.connectExisting();
  } catch (e) {
    return {
      status: 503,
      error: `the session host: ${(e as Error).message}`,
      code: "session_host",
    };
  }
  if (!c)
    return {
      status: 404,
      error: `no session "${target}" (no session host is running)`,
      code: "not_found",
    };
  try {
    const active = new Set(d.activeWorkspaces());
    const s = (await c.list()).find((x) => servedSession(x, target, d, active));
    return s
      ? { s }
      : {
          status: 404,
          error: `no session "${target}" here`,
          code: "not_found",
        };
  } catch (e) {
    return {
      status: 503,
      error: `the session host: ${(e as Error).message}`,
      code: "session_host",
    };
  } finally {
    c.close();
  }
}

let lastPrune = 0;

const mb = (n: number) =>
  n >= 1024 * 1024
    ? `${Math.round((n / (1024 * 1024)) * 10) / 10} MB`
    : `${Math.ceil(n / 1024)} KB`;

async function handleUpload(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  target: string,
  d: Resolved,
): Promise<void> {
  const nameAsked = (() => {
    try {
      return new URL(req.url ?? "/", "http://localhost").searchParams.get(
        "name",
      );
    } catch {
      return null;
    }
  })();
  let sessionName = target;
  let ws: string | undefined = undefined;
  const audit = (detail: string, refused?: string) =>
    recordAction(
      auditActorOf(req),
      {
        verb: "upload",
        detail: detail.slice(0, 400),
        ...(refused ? { outcome: "refused" as const, reason: refused } : {}),
        ...(ws ? { targetWorkspace: ws } : {}),
      },
      principalOf(req),
    );
  const refuse = (
    status: number,
    error: string,
    code: string,
    audited = false,
  ) => {
    if (!audited) audit(`${sessionName}: ${nameAsked ?? "(no name)"}`, code);
    req.resume();
    sendJson(res, { ok: false, error, code }, status);
  };
  let set: UploadSettings;
  try {
    set = d.uploadSettings();
  } catch (e) {
    return refuse(500, (e as Error).message, "config");
  }
  const tooBig = (n?: number, audited = false) =>
    refuse(
      413,
      `${n ? `${mb(n)} is` : "That file is"} over agents.uploads.max_bytes (${mb(set.maxBytes)}). ` +
        `Raise it in ${product().configFile}, or send a smaller file.`,
      "too_large",
      audited,
    );
  const len = Number(req.headers["content-length"]);
  if (Number.isFinite(len) && len > set.maxBytes) return tooBig(len);
  const url = new URL(req.url ?? "/", "http://localhost");
  const name = url.searchParams.get("name") ?? "";
  if (!name.trim())
    return refuse(400, "name: the file's name is missing", "bad_request");
  const found = await servedTarget(target, d);
  if (!("s" in found)) return refuse(found.status, found.error, found.code);
  const s = found.s;
  sessionName = s.name;
  ws = parseSessionName(s.name, d.dist())?.workspace;
  if (s.exited)
    return refuse(
      409,
      `${s.name} has ended: nothing to attach a file to`,
      "exited",
    );
  const root = uploadsRoot(set, d.stateDir());
  const now = d.now();
  let file: string;
  try {
    file = uploadPath(root, s.ref.id, name, now);
  } catch (e) {
    return refuse(400, (e as Error).message, "bad_request");
  }
  const dir = path.dirname(file);
  const part = `${file}.part`;
  let fd: number;
  try {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (!fs.lstatSync(dir).isDirectory())
      throw new Error(`${dir} is not a folder`);
    fd = fs.openSync(
      part,
      fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL,
      0o600,
    );
  } catch (e) {
    return refuse(
      500,
      `couldn't write the file: ${(e as Error).message}`,
      "write_failed",
    );
  }
  let bytes = 0;
  let over = false;
  const ok = await new Promise<boolean>((done) => {
    req.on("data", (chunk: Buffer) => {
      if (over) return;
      bytes += chunk.length;
      if (bytes > set.maxBytes) {
        over = true;
        req.pause();
        return done(false);
      }
      try {
        fs.writeSync(fd, chunk);
      } catch {
        done(false);
      }
    });
    req.on("end", () => done(!over));
    req.on("error", () => done(false));
    req.on("aborted", () => done(false));
  });
  try {
    fs.closeSync(fd);
  } catch {
    /* empty */
  }
  if (!ok) {
    try {
      fs.unlinkSync(part);
    } catch {
      /* empty */
    }
    audit(`${s.name}: ${path.basename(file)}`, over ? "too_large" : "aborted");
    if (over) {
      res.setHeader("Connection", "close");
      return tooBig(undefined, true);
    }
    if (!res.headersSent)
      sendJson(
        res,
        { ok: false, error: "the upload didn't finish", code: "aborted" },
        400,
      );
    return;
  }
  try {
    fs.renameSync(part, file);
  } catch (e) {
    return refuse(
      500,
      `couldn't write the file: ${(e as Error).message}`,
      "write_failed",
    );
  }
  audit(`${s.name}: ${path.basename(file)} (${bytes} bytes)`);
  if (now.getTime() - lastPrune > 60 * 60 * 1000) {
    lastPrune = now.getTime();
    try {
      pruneUploads(root, set.keepDays, now.getTime());
    } catch {
      /* empty */
    }
  }
  sendJson(res, { ok: true, path: file, bytes });
}

async function handleClose(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  target: string,
  d: Resolved,
): Promise<void> {
  req.resume();
  let name = target;
  const audit = (detail: string, refused?: string) =>
    recordAction(
      auditActorOf(req),
      {
        verb: "session-close",
        detail: detail.slice(0, 400),
        ...(refused ? { outcome: "refused" as const, reason: refused } : {}),
      },
      principalOf(req),
    );
  const refuse = (status: number, error: string, code: string) => {
    audit(name, code);
    sendJson(res, { ok: false, error, code }, status);
  };
  if (agentPrincipalOf(req))
    return refuse(403, "Closing a terminal is the person's.", "person_only");
  const found = await servedTarget(target, d);
  if (!("s" in found)) return refuse(found.status, found.error, found.code);
  const s = found.s;
  name = s.name;
  if (listRecords(d.stateDir()).some((r) => r.session.id === s.ref.id))
    return refuse(
      409,
      `${s.name} is an agent's: Stop it instead (it keeps its conversation)`,
      "agent_session",
    );
  let c: HostClient | null = null;
  try {
    c = await d.connectExisting();
    if (!c)
      return refuse(503, "the session host isn't running", "session_host"); // words-ok: "session host" as the other errors here
    let grace: number;
    try {
      grace = d.closeGrace();
    } catch (e) {
      return refuse(500, (e as Error).message, "config");
    }
    const result = s.exited
      ? "gone"
      : await stopSession(c, s.ref.id, grace * 1000);
    for (let i = 0; i < 30; i++) {
      const now = (await c.list()).find((x) => x.ref.id === s.ref.id);
      if (!now || now.exited) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const still = (await c.list()).find((x) => x.ref.id === s.ref.id);
    if (still?.exited) await c.forget(s.ref.id);
    audit(`${s.name}: ${result}`);
    if (operatorActOf(req)) forgetOperatorShell(s.ref.id);
    sendJson(res, { ok: true, result, forgotten: !!still?.exited || !still });
  } catch (e) {
    refuse(503, `the session host: ${(e as Error).message}`, "session_host"); // words-ok: "session host" as the other errors here
  } finally {
    c?.close();
  }
}

export async function sendSessionHttp(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: SessionRouteDeps = {},
): Promise<void> {
  const close = CLOSE_PATH.exec(pathname);
  if (close && req.method === "POST") {
    let target = close[1];
    try {
      target = decodeURIComponent(target);
    } catch {
      /* empty */
    }
    await handleClose(req, res, target, resolve(deps));
    return;
  }
  const up = UPLOAD_PATH.exec(pathname);
  if (up && req.method === "POST") {
    let target = up[1];
    try {
      target = decodeURIComponent(target);
    } catch {
      /* empty */
    }
    await handleUpload(req, res, target, resolve(deps));
    return;
  }
  const m = IO_PATH.exec(pathname);
  if (m && (req.method === "GET" || req.method === "HEAD")) {
    let target = m[1];
    try {
      target = decodeURIComponent(target);
    } catch {
      /* empty */
    }
    const rd = resolve(deps);
    let why = await ioRefusal(target, rd);
    if (!why && operatorActOf(req)) {
      const f = await servedTarget(target, rd);
      why = "s" in f ? operatorAttachRefusal(req, f.s, target, rd) : f;
    }
    if (why) {
      sendJson(
        res,
        { ok: false, error: why.error, code: why.code },
        why.status,
      );
      return;
    }
    res.setHeader("Upgrade", "websocket");
    res.setHeader("Connection", "Upgrade");
    sendJson(
      res,
      {
        ok: false,
        error: "This is a WebSocket: open it with an upgrade",
        code: "upgrade_required",
      },
      426,
    );
    return;
  }
  sendJson(
    res,
    { ok: false, error: "No such session route", code: "not_found" },
    404,
  );
}

export async function handleSessionUpgrade(
  req: http.IncomingMessage,
  socket: Duplex,
  head: Buffer,
  pathname: string,
  requestId: string,
  deps: SessionRouteDeps = {},
): Promise<void> {
  const refuse = (status: number, error: string, code: string) =>
    refuseUpgrade(
      socket,
      status,
      { ok: false, error, code, requestId },
      TEXT(status),
    );
  const m = IO_PATH.exec(pathname);
  if (!m) return refuse(404, "No WebSocket route here", "not_found");
  const bad = handshakeRefusal(req);
  if (bad) return refuse(400, bad, "bad_handshake");
  let target = m[1];
  try {
    target = decodeURIComponent(target);
  } catch {
    /* empty */
  }
  const d = resolve(deps);
  let c: HostClient | null;
  try {
    c = await d.connectExisting();
  } catch (e) {
    return refuse(
      503,
      `the session host: ${(e as Error).message}`,
      "session_host",
    );
  }
  if (!c)
    return refuse(
      404,
      `no session "${target}" (no session host is running)`,
      "not_found",
    );
  const client = c;
  let info: SessionInfo | undefined;
  try {
    const active = new Set(d.activeWorkspaces());
    info = (await client.list()).find((s) =>
      servedSession(s, target, d, active),
    );
  } catch (e) {
    client.close();
    return refuse(
      503,
      `the session host: ${(e as Error).message}`,
      "session_host",
    );
  }
  if (!info) {
    client.close();
    return refuse(404, `no session "${target}" here`, "not_found");
  }
  const opWhy = operatorAttachRefusal(req, info, target, d);
  if (opWhy) {
    client.close();
    return refuse(opWhy.status, opWhy.error, opWhy.code);
  }
  if (socket.destroyed) {
    client.close();
    return;
  }
  const s = info;
  const actor = auditActorOf(req);
  const principal = principalOf(req);
  const audit = (detail: string) =>
    recordAction(actor, { verb: "sessions", detail }, principal);
  const ws = acceptWebSocket(req, socket, head, {
    protocol: IO_PROTOCOL,
    pingMs: d.ioPingMs(),
  });
  const since = Date.now();
  audit(`attach ${s.name} (browser)`);
  const p = parseSessionName(s.name, d.dist())!;
  const set = VIEWERS.get(s.ref.id) ?? new Set();
  VIEWERS.set(s.ref.id, set);
  set.add(ws);
  const viewers = set.size;
  const asked = new URL(req.url ?? "/", "http://localhost").searchParams.get(
    "view",
  );
  const asView = asked && VIEW_ID.test(asked) ? asked : `~${++unnamedViews}`;
  const lead =
    LEADS.get(s.ref.id) ??
    new SizeLead<string>({
      graceMs: d.sizeClaimGraceMs,
      leaveMs: d.sizeLeaveGraceMs,
    });
  LEADS.set(s.ref.id, lead);
  for (const v of set)
    if (v !== ws && VIEW_IDS.get(v) === asView) {
      const renamed = `~${++unnamedViews}`;
      VIEW_IDS.set(v, renamed);
      lead.attach(renamed);
    }
  VIEW_IDS.set(ws, asView);
  const view = () => VIEW_IDS.get(ws) ?? asView;
  const ledBefore = lead.leader();
  lead.attach(asView);
  const relead = (f: () => void) => {
    const was = lead.leader();
    f();
    if (lead.leader() !== was) tellLead(s.ref.id);
  };
  let ptySize: { cols: number; rows: number } | null = null;
  const resize = (z: { cols: number; rows: number } | null) => {
    if (z && !exited) client.resize(s.ref.id, z.cols, z.rows);
  };
  ws.send(
    JSON.stringify({
      type: "session",
      id: s.ref.id,
      name: s.name,
      ...claudePane(s.ref.id, d.stateDir),
      workspace: p.workspace,
      label: p.name,
      viewers,
      lead: lead.holds(view()),
      held: lead.held(),
      exited: s.exited === true,
      ...(s.exitCode !== undefined ? { exitCode: s.exitCode } : {}),
    }),
  );
  tellViewers(s.ref.id);
  if (lead.leader() !== ledBefore) tellLead(s.ref.id);
  let exited = s.exited === true;
  const att = client.attach(s.ref.id, {
    onData: (data) => ws.send(data),
    onSize: (cols, rows) => {
      ptySize = { cols, rows };
      if (ws.open) ws.send(JSON.stringify({ type: "size", cols, rows }));
    },
    onExit: (exitCode) => {
      exited = true;
      clearDraft(s.ref.id);
      ws.send(
        JSON.stringify({
          type: "exit",
          ...(exitCode !== undefined ? { exitCode } : {}),
        }),
      );
    },
  });
  answerReplay(att.ready, ws, client, s.ref.id, d.stateDir);
  firstInput(ws, deps.inputSeen, s.name, p.workspace);
  ws.on("message", (data: Buffer, binary: boolean) => {
    if (binary) {
      if (!exited && data.length) {
        if (!terminalReportOnly(data)) relead(() => lead.input(view()));
        client.write(s.ref.id, data);
        if (!terminalReportOnly(data)) {
          d.typed(s.ref.id, ...typedAs(data));
          noteInput(s.ref.id, data);
        }
      }
      return;
    }
    let msg: {
      type?: unknown;
      cols?: unknown;
      rows?: unknown;
      data?: unknown;
      claim?: unknown;
    };
    try {
      msg = JSON.parse(data.toString("utf-8")) as typeof msg;
    } catch {
      return;
    }
    if (msg?.type === "resize") {
      const ok = (n: unknown): n is number =>
        typeof n === "number" && Number.isInteger(n) && n >= 2 && n <= 1000;
      if (!exited && ok(msg.cols) && ok(msg.rows)) {
        const size = { cols: msg.cols, rows: msg.rows };
        const claim = msg.claim === true;
        const was = lead.leader();
        const z = lead.resize(view(), size, claim);
        if (lead.leader() !== was) tellLead(s.ref.id);
        if (z) resize(z);
        else if (ptySize && ws.open)
          ws.send(JSON.stringify({ type: "size", ...ptySize, lead: false }));
      }
    } else if (msg?.type === "input" && typeof msg.data === "string") {
      if (!exited && msg.data) {
        const data = Buffer.from(msg.data, "utf-8");
        if (!terminalReportOnly(data)) relead(() => lead.input(view()));
        client.write(s.ref.id, data);
        if (!terminalReportOnly(data)) {
          d.typed(s.ref.id, ...typedAs(data));
          noteInput(s.ref.id, data);
        }
      }
    }
  });
  let waitingSaid = 0;
  const waitingTimer = setInterval(() => {
    if (!ws.open) return;
    let n = 0;
    try {
      n = draftPending(s.ref.id) ? d.draftWaiting(p.name) : 0;
    } catch {
      n = 0;
    }
    if (n === waitingSaid) return;
    waitingSaid = n;
    ws.send(JSON.stringify({ type: "waiting", n }));
  }, DRAFT_WAITING_LOOK_MS);
  waitingTimer.unref?.();
  let done = false;
  const detach = (code?: number) => {
    if (done) return;
    done = true;
    clearInterval(waitingTimer);
    const viewing = VIEWERS.get(s.ref.id);
    viewing?.delete(ws);
    const held = lead.holds(view());
    relead(() =>
      lead.detach(view(), code !== PANE_CLOSED, code === GOING_AWAY),
    );
    if (viewing?.size) tellViewers(s.ref.id);
    else VIEWERS.delete(s.ref.id);
    if (!lead.held()) LEADS.delete(s.ref.id);
    else if (held && lead.holds(view())) {
      const arm = (ms: number): void => {
        setTimeout(() => {
          const left = lead.left();
          if (left !== null && left > 0) return arm(left + 50);
          if (lead.expire()) tellLead(s.ref.id);
          if (!lead.held() && LEADS.get(s.ref.id) === lead)
            LEADS.delete(s.ref.id);
        }, ms).unref?.();
      };
      arm((lead.left() ?? 0) + 50);
    }
    att.detach();
    client.close();
    audit(
      `detach ${s.name} (browser, ${Math.round((Date.now() - since) / 1000)}s)`,
    );
  };
  ws.on("close", (code: number) => detach(code));
  client.once("close", () => {
    if (ws.open) ws.close(WS_CLOSE.goingAway, "the session host went away");
    detach();
  });
}

async function helpersRunning(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  deps: SessionRouteDeps,
): Promise<true> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET");
    sendJson(res, { ok: false, error: "method not allowed" }, 405);
    return true;
  }
  const d = resolve(deps);
  let sessions: SessionInfo[] = [];
  try {
    const c = await d.connectExisting();
    if (c)
      try {
        sessions = await c.list();
      } finally {
        c.close();
      }
  } catch {
    /* empty */
  }
  const keep = agentRowFilter(req);
  const rows = await listWithHelpers(sessions, d);
  let needs = 0;
  for (const r of keep ? rows.filter((x) => keep(x.workspace)) : rows)
    if (isNeedsYouRow(r)) needs += 1;
  const agents = listRecords(d.stateDir()).filter(
    (r) => !isServerScope(r.workspace) && (!keep || keep(r.workspace)),
  ).length;
  sendJson(res, { running: helpersRunningIn(rows, keep), needs, agents });
  return true;
}

export function helpersRunningIn(
  rows: readonly { workspace: string; helpers?: { running?: number } }[],
  keep: ((ws: string) => boolean) | null,
): number {
  let running = 0;
  for (const r of rows)
    if (!keep || keep(r.workspace)) running += r.helpers?.running ?? 0;
  return running;
}

export function isNeedsYouRow(r: {
  kind?: string;
  state?: string;
  waiting?: boolean;
  waitingWhy?: string;
}): boolean {
  return (
    r.kind === "agent" &&
    r.state === "running" &&
    !!r.waiting &&
    r.waitingWhy !== "input"
  );
}

export async function needsYouNow(deps: SessionRouteDeps): Promise<number> {
  const d = resolve(deps);
  let sessions: SessionInfo[] = [];
  try {
    const c = await d.connectExisting();
    if (!c) return 0;
    try {
      sessions = await c.list();
    } finally {
      c.close();
    }
  } catch {
    return 0;
  }
  let n = 0;
  for (const r of listedSessions(sessions, d)) if (isNeedsYouRow(r)) n += 1;
  return n;
}

const NEEDS_SHARED_MS = 2000;
let needsShared: { at: number; key: unknown; n: Promise<number> } | null = null;

export function needsYouShared(
  deps: SessionRouteDeps,
  now: () => number = Date.now,
  key?: unknown,
): Promise<number> {
  const t = now();
  if (
    needsShared &&
    needsShared.key === key &&
    t - needsShared.at < NEEDS_SHARED_MS
  )
    return needsShared.n;
  needsShared = { at: t, key, n: needsYouNow(deps) };
  return needsShared.n;
}
