import { type SubagentModelFrom, INHERIT } from "../shared/agents/subagents.js";
import type { PermissionIntent } from "../shared/agents/permissions.js";
import {
  type Override,
  type AgentRecord,
  agentFilesDir,
  writeRecord,
  listRecords,
  readRecord,
  readConversations,
} from "../shared/agents/records.js";
import {
  type RotationInfo,
  type RotationEntry,
  reasonText,
  type RotationPolicy,
  rotationInfo,
  newestHandoff,
} from "../shared/agents/rotation.js";
import type { SessionInfo } from "../sessions/types.js";
import { readPocs } from "../shared/agents/standing.js";
import { readRotateFile } from "../shared/agents/rotate-settings.js";
import {
  type McpLoadFailure,
  mcpLoadFailures,
} from "../shared/agents/hub-mcp-connect.js";
import {
  type Helper,
  type HelperSettings,
  HELPER_DEFAULTS,
  HELPERS_READ_ONLY_NOTE,
  type HelperTranscript,
} from "../shared/agents/helpers.js";
import * as sessionsCli from "../sessions/sessions-command.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import { agentSessionName } from "../shared/agents/session-name.js";
import { personaChangeRefusal } from "./lifecycle-cli.js";
import { sameMcpUrl } from "./mcp-url.js";
import { handoffQueuedField } from "./handoff-queue.js";
import {
  defaultSessionTmpBase,
  removeSessionTmp,
} from "../shared/agents/sandbox.js";
import { resolveWorkspaceInput } from "../projects/environment-manager/workspaces.js";
import { WORKSPACE_NAME_RE } from "../sign-in/agent-actor.js";
import {
  usage,
  type AgentsResolved,
  AgentError,
  denHubProxy,
  defaultHub,
  defaultDenBase,
  refused,
} from "./deps-cli.js";
import { inWorkspace } from "../sessions/names.js";
import { policyResolver, addPersonaNewer, personas } from "./personas-cli.js";
import {
  inAgentOrder,
  agentOrderOf,
  type AgentMove,
  moveInOrder,
  setAgentOrder,
} from "../shared/agents/order.js";
import { agentRecord } from "./import-create-cli.js";
import { type Persona, serverPersona } from "../shared/agents/personas.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import {
  type DenToolsOld,
  denToolsOld,
} from "../shared/agents/den-tools-version.js";
import * as fs from "fs";
import * as path from "path";
import { HUB_SERVER } from "../hub-link/hub.js";
import { sessionOf, plainLines } from "./start-cli.js";
import {
  type AgentLinks,
  agentLinks,
  addressBriefLine,
  addressNotSetNote,
  peopleAddress,
} from "../shared/agent-links.js";
import {
  readClearedAt,
  splitCleared,
  isEnded,
  writeClearedAt,
} from "../shared/agents/helpers-cleared.js";
import type { HostClient } from "../sessions/client.js";
import { redactSecrets } from "../secrets/redact.js";
import type { ResolvedAgentsConfig } from "../shared/den-config.js";

export interface AgentRow {
  agent: string;
  standing?: true;
  sessionNo?: number;
  poc?: true;
  handoffQueued?: { relaunch: boolean; at: string };
  personaNewer?: { version: string; hash: string };
  displayName?: string;
  subagentModel?: string;
  subagentModelFrom?: SubagentModelFrom;
  sessionTitle?: string;
  persona?: string;
  runtime?: string;
  model?: string;
  version?: string;
  permission?: PermissionIntent;
  allow?: string[];
  overrides?: Override[];
  newer?: string;
  workspace?: string;
  cwd?: string;
  state: string;
  startedAt?: string;
  resumable: boolean;
  personaChange?: boolean;
  noResume?: string;
  stoppedAt?: string;
  ended?: { why: "pr_done"; prs: string[] };
  keeps?: string[];
  endedAt?: string;
  interruptedAt?: string;
  restartFailed?: { at: string; why: string; relaunchTried?: boolean };
  handoffOnFile?: boolean;
  trustWait?: boolean;
  trustDeclined?: boolean;
  autoResume?: boolean;
  resumeOnRestart?: boolean;
  resumesOnRestart?: boolean;
  signIn?: string;
  outcome?: AgentRecord["outcome"];
  usage?: AgentRecord["usage"];
  rotation?: RotationInfo;
  rotations?: number;
  lastRotation?: RotationEntry;
  session?: SessionInfo;
  mcpStale?: McpStale;
  mcpFailed?: McpLoadFailure[];
  outside?: boolean;
  helpers?: {
    running: number;
    idle: number;
    ended: number;
    total: number;
    cleared: number;
    activeCount: number;
    active: Helper[];
  };
}

export function rowState(
  rec: AgentRecord | undefined,
  s?: SessionInfo,
): string {
  if (s && !s.exited)
    return rec?.stoppedAt && rec.stoppedAt >= s.startedAt
      ? "stopping"
      : "running";
  if (rec?.stoppedAt) return "stopped";
  if (rec?.restartFailed) return "interrupted";
  if (rec?.endedAt)
    return rec.exitCode === undefined ? "exited" : `exited (${rec.exitCode})`;
  if (s && s.exitCode !== undefined) return sessionsCli.state(s);
  return "interrupted";
}

export function isStoppedState(st: string): boolean {
  return st !== "running" && st !== "stopping";
}

export function resumeRefusal(rec: AgentRecord): string | null {
  const rt = getRuntime(rec.runtime);
  if (!rt?.resume) return `${rec.runtime} can't resume a conversation`;
  if (!rec.resumeToken) return `${rec.id} has no conversation to resume`;
  return null;
}

function canResume(rec: AgentRecord, st: string): boolean {
  return isStoppedState(st) && resumeRefusal(rec) === null;
}

export function rotatedRefusal(rec: AgentRecord, r: RotationInfo): string {
  return `${rec.id} rotated (${reasonText(r.due!, r.compactions)}): relaunch it from its handoff`;
}

const standingFields = (stateDir: string, rec: AgentRecord, poc?: string) => ({
  standing: true as const,
  sessionNo: readConversations(stateDir, rec).length || 1,
  ...(poc === rec.id ? { poc: true as const } : {}),
});

export function agentRows(
  sessions: SessionInfo[],
  records: AgentRecord[] = [],
  stateDir?: string,
  policyOf?: (rec: AgentRecord) => RotationPolicy | undefined,
): AgentRow[] {
  const bySession = new Map(records.map((r) => [r.session.id, r]));
  const rows: AgentRow[] = [];
  const shown = new Set<string>();
  const pocs = stateDir ? readPocs(stateDir) : {};
  const row = (rec: AgentRecord, s?: SessionInfo): AgentRow => {
    const st = rowState(rec, s);
    const rot = stateDir ? rotationInfo(stateDir, rec, policyOf?.(rec)) : null;
    const resumable =
      canResume(rec, st) && !(rot?.ready && rot.onDue !== "off");
    const why =
      isStoppedState(st) && !resumable
        ? (resumeRefusal(rec) ?? (rot?.ready ? rotatedRefusal(rec, rot) : null))
        : null;
    const named = stateDir ? agentSessionName(rec, stateDir) : undefined;
    return {
      agent: rec.id,
      ...recordFields(rec),
      ...(stateDir && policyOf?.(rec)?.standing
        ? standingFields(stateDir, rec, pocs[rec.workspace])
        : {}),
      ...(named ? { sessionTitle: named } : {}),
      state: st,
      startedAt: s?.startedAt ?? rec.startedAt,
      resumable,
      ...(!(rot?.ready && rot.onDue !== "off") && !personaChangeRefusal(rec)
        ? { personaChange: true }
        : {}),
      ...(why ? { noResume: why } : {}),
      ...(rec.stoppedAt ? { stoppedAt: rec.stoppedAt } : {}),
      ...(rec.endedBy && rec.endedBy.stoppedAt === rec.stoppedAt
        ? { ended: { why: rec.endedBy.why, prs: rec.endedBy.prs } }
        : {}),
      ...(rec.endedAt ? { endedAt: rec.endedAt } : {}),
      ...(rec.interruptedAt ? { interruptedAt: rec.interruptedAt } : {}),
      ...(rec.restartFailed && isStoppedState(st)
        ? { restartFailed: { ...rec.restartFailed } }
        : {}),
      ...(rec.trustAsked && !isStoppedState(st) ? { trustWait: true } : {}),
      ...(rec.trustDeclined && isStoppedState(st)
        ? { trustDeclined: true }
        : {}),
      ...(stateDir &&
      isStoppedState(st) &&
      !rot?.ready &&
      getRuntime(rec.runtime)?.firstPrompt &&
      newestHandoff(agentFilesDir(stateDir, rec.id))
        ? { handoffOnFile: true }
        : {}),
      ...(rec.outcome ? { outcome: rec.outcome } : {}),
      ...(rec.usage ? { usage: rec.usage } : {}),
      ...(rot ? { rotation: rot } : {}),
      ...(stateDir ? handoffQueuedField(stateDir, rec) : {}),
      ...(rec.rotations?.length
        ? {
            rotations: rec.rotations.length,
            lastRotation: rec.rotations[rec.rotations.length - 1],
          }
        : {}),
      ...(s ? { session: sessionsCli.contractInfo(s) } : {}),
    };
  };
  for (const s of sessions) {
    const rec = bySession.get(s.ref.id);
    if (!rec) continue;
    shown.add(rec.id);
    rows.push(row(rec, s));
  }
  for (const rec of records) if (!shown.has(rec.id)) rows.push(row(rec));
  return rows;
}

function recordFields(rec: AgentRecord): Partial<AgentRow> {
  return {
    ...(rec.displayName ? { displayName: rec.displayName } : {}),
    persona: rec.persona,
    runtime: rec.runtime,
    ...(rec.model ? { model: rec.model } : {}),
    ...(rec.subagents
      ? {
          subagentModel: rec.subagents.model ?? INHERIT,
          subagentModelFrom: rec.subagents.from,
        }
      : {}),
    ...(rec.version ? { version: rec.version } : {}),
    ...(rec.permission ? { permission: rec.permission } : {}),
    ...(rec.allow ? { allow: [...rec.allow] } : {}),
    ...(rec.overrides?.length ? { overrides: [...rec.overrides] } : {}),
    ...(rec.resumeOnRestart !== undefined
      ? { resumeOnRestart: rec.resumeOnRestart }
      : {}),
    ...(rec.signIn ? { signIn: rec.signIn.label } : {}),
    ...newerOf(rec),
    workspace: rec.workspace,
    cwd: rec.cwd,
    ...(rec.outside ? { outside: true } : {}),
  };
}

export function newerOf(
  rec: Pick<AgentRecord, "runtime" | "model" | "version">,
): {
  newer?: string;
} {
  if (!rec.version || rec.version === "latest" || !rec.model) return {};
  const m = getRuntime(rec.runtime)
    ?.models?.()
    .find((x) => x.id === rec.model);
  return m && m.latest !== rec.version ? { newer: m.latest } : {};
}

export function noteEnded(
  stateDir: string,
  sessions: SessionInfo[],
  records: AgentRecord[],
  sessionTmpBase = defaultSessionTmpBase(stateDir),
): void {
  const byId = new Map(sessions.map((s) => [s.ref.id, s]));
  for (const rec of records) {
    const s = byId.get(rec.session.id);
    if (s?.exited && rec.sessionTmp) {
      removeSessionTmp(rec.sessionTmp, sessionTmpBase);
      delete rec.sessionTmp;
      writeRecord(stateDir, rec);
    }
    if (!s?.exited || s.exitCode === undefined) continue;
    if (rec.endedAt || rec.stoppedAt || rec.restartFailed) continue;
    rec.endedAt = new Date().toISOString();
    rec.exitCode = s.exitCode;
    writeRecord(stateDir, rec);
  }
}

export function checkWorkspaceName(where: string, ws: unknown): string {
  const k = typeof ws === "string" ? resolveWorkspaceInput(ws) : ws;
  if (typeof k !== "string" || !WORKSPACE_NAME_RE.test(k))
    throw usage(`${where}: "${String(ws)}" is not a project`);
  return k;
}

function addKeeps(
  d: AgentsResolved,
  rows: AgentRow[],
  records: AgentRecord[],
): void {
  const marked = readRotateFile(d.stateDir()).overrides?.agent;
  const byId = new Map(records.map((rec) => [rec.id, rec]));
  for (const row of rows) {
    const rec = row.agent ? byId.get(row.agent) : undefined;
    if (!rec || row.standing) continue;
    const keeps = [
      ...(marked?.[rec.id]?.on_pr_merged === false ? ["marked"] : []),
      ...(row.state === "running" ? (rec.keptFor ?? []) : []),
    ];
    if (keeps.length) row.keeps = keeps;
  }
}

export async function listAgents(
  d: AgentsResolved,
  ws: string,
  opts: { startHost?: boolean; stopped?: boolean } = {},
): Promise<AgentRow[]> {
  checkWorkspaceName("agents list", ws);
  agentsConfigValid(d);
  let all: SessionInfo[];
  if (opts.startHost === false) {
    const c = await d.connectExisting();
    try {
      all = c ? await c.list() : [];
    } finally {
      c?.close();
    }
  } else all = await sessionsCli.withClient(d, (c) => c.list());
  const sessions = all.filter((s) => inWorkspace(s, d.dist, ws));
  const records = listRecords(d.stateDir()).filter((r) => r.workspace === ws);
  noteEnded(d.stateDir(), sessions, records, d.sessionTmpBase);
  const rows = agentRows(sessions, records, d.stateDir(), policyResolver(d));
  addHelperCounts(d, rows, records);
  addRestartResume(d, rows, records);
  addKeeps(d, rows, records);
  await addMcpStale(d, rows);
  addPersonaNewer(d, rows, records, ws);
  const ordered = inAgentOrder(
    rows,
    (r) => ({ ws, id: r.agent, startedAt: r.startedAt }),
    (w) => agentOrderOf(w),
  );
  return opts.stopped
    ? ordered.filter((r) => isStoppedState(r.state))
    : ordered;
}

export async function orderAgent(
  d: AgentsResolved,
  ws: string,
  id: string,
  to: AgentMove,
): Promise<{ order: string[]; position: number; of: number }> {
  agentRecord(d, id, ws);
  const shown = (await listAgents(d, ws, { startHost: false })).map(
    (r) => r.agent,
  );
  let next: string[];
  try {
    next = moveInOrder(shown, id, to);
  } catch (err) {
    throw new AgentError((err as Error).message, { usage: true });
  }
  const order = setAgentOrder(ws, next);
  return { order, position: order.indexOf(id) + 1, of: order.length };
}

function addRestartResume(
  d: AgentsResolved,
  rows: AgentRow[],
  records: AgentRecord[],
): void {
  const of = restartResolver(d);
  const byId = new Map(records.map((r) => [r.id, r]));
  for (const row of rows) {
    const rec = byId.get(row.agent);
    if (rec) row.resumesOnRestart = of(rec);
  }
}

export function restartResolver(
  d: AgentsResolved,
): (rec: AgentRecord) => boolean {
  const find = personaLookup(d);
  return (rec) => resumesOnRestart(rec, find(rec));
}

export function personaLookup(
  d: AgentsResolved,
): (rec: AgentRecord) => Persona | undefined {
  const byWs = new Map<string, Map<string, Persona> | null>();
  return (rec) => {
    if (isServerScope(rec.workspace)) return serverPersona();
    if (!byWs.has(rec.workspace)) {
      try {
        byWs.set(rec.workspace, personas(d, agentsConfig(d), rec.workspace));
      } catch {
        byWs.set(rec.workspace, null);
      }
    }
    return byWs.get(rec.workspace)?.get(rec.persona);
  };
}

export function resumesOnRestart(rec: AgentRecord, p?: Persona): boolean {
  return rec.resumeOnRestart ?? Boolean(p && (p.standing || p.resumeOnRestart));
}

export interface McpStale {
  adds: string[];
  drops: string[];
  den?: DenToolsOld;
}

export function withDenTools(
  st: McpStale | undefined,
  den: DenToolsOld | undefined,
): McpStale | undefined {
  if (!den) return st;
  return { ...(st ?? { adds: [], drops: [] }), den };
}

export const HUB_NOW_TTL_MS = 30_000;
const hubNowCache = new WeakMap<
  AgentsResolved["hub"],
  { at: number; v: Promise<string | null> }
>();

export function hubNow(
  d: Pick<AgentsResolved, "hub" | "denBase">,
  fresh = false,
): Promise<string | null> {
  const had = hubNowCache.get(d.hub);
  if (!fresh && had && Date.now() - had.at < HUB_NOW_TTL_MS) return had.v;
  const v = d
    .hub()
    .then((h) => (h ? `${denHubProxy(d)}/mcp` : null))
    .catch(() => null);
  hubNowCache.set(d.hub, { at: Date.now(), v });
  return v;
}

export const defaultHubNow = (fresh = false): Promise<string | null> =>
  hubNow({ hub: defaultHub, denBase: defaultDenBase }, fresh);

export function mcpStaleOf(
  filesDir: string,
  hubUrl: string | null,
  o: { waiting?: boolean } = {},
): McpStale | undefined {
  let servers: Record<string, { url?: unknown }>;
  try {
    servers =
      (
        JSON.parse(
          fs.readFileSync(path.join(filesDir, "mcp.json"), "utf-8"),
        ) as { mcpServers?: Record<string, { url?: unknown }> }
      ).mcpServers ?? {};
  } catch {
    return undefined;
  }
  const had = servers[HUB_SERVER];
  const adds: string[] = [];
  const drops: string[] = [];
  if (hubUrl && (!had || !sameMcpUrl(had.url, hubUrl))) adds.push(HUB_SERVER);
  if (!hubUrl && had && !o.waiting) drops.push(HUB_SERVER);
  return adds.length || drops.length ? { adds, drops } : undefined;
}

async function addMcpStale(d: AgentsResolved, rows: AgentRow[]): Promise<void> {
  const running = rows.filter((r) => r.state === "running");
  if (!running.length) return;
  const url = await hubNow(d);
  const waiting = d.hubProblem() !== null;
  for (const r of running) {
    const st = withDenTools(
      mcpStaleOf(agentFilesDir(d.stateDir(), r.agent), url, { waiting }),
      (() => {
        const rec = readRecord(d.stateDir(), r.agent);
        return rec ? denToolsOld(rec, r.startedAt, d.stateDir()) : undefined;
      })(),
    );
    if (st) r.mcpStale = st;
    const rec = r.startedAt ? { id: r.agent, startedAt: r.startedAt } : null;
    const failed = rec ? mcpLoadFailures(d.stateDir(), rec) : [];
    if (failed.length) r.mcpFailed = failed;
  }
}

export async function staleAgents(
  d: AgentsResolved,
  opts: { fresh?: boolean } = {},
): Promise<{ id: string; workspace: string; stale: McpStale }[]> {
  const url = await hubNow(d, opts.fresh);
  let live: SessionInfo[] = [];
  const c = await d.connectExisting();
  try {
    live = c ? (await c.list()).filter((s) => !s.exited) : [];
  } finally {
    c?.close();
  }
  const out: { id: string; workspace: string; stale: McpStale }[] = [];
  for (const rec of listRecords(d.stateDir())) {
    const s = sessionOf(live, rec);
    if (!s) continue;
    const st = withDenTools(
      mcpStaleOf(agentFilesDir(d.stateDir(), rec.id), url, {
        waiting: d.hubProblem() !== null,
      }),
      denToolsOld(rec, s.startedAt ?? rec.startedAt, d.stateDir()),
    );
    if (st) out.push({ id: rec.id, workspace: rec.workspace, stale: st });
  }
  return out;
}

export interface AgentTools {
  agent: string;
  workspace: string;
  hub: {
    connected: boolean;
    loaded: boolean;
    restart: boolean;
  };
  note: string;
  webUrl: string | null;
  links?: AgentLinks;
  address: string;
}

export async function agentTools(
  d: AgentsResolved,
  id: string,
  ws: string,
): Promise<AgentTools> {
  const rec = agentRecord(d, id, ws);
  const url = await hubNow(d);
  const files = agentFilesDir(d.stateDir(), rec.id);
  const problem = url === null ? d.hubProblem() : null;
  const st = mcpStaleOf(files, url, { waiting: problem !== null });
  const connected = url !== null;
  let loaded = connected
    ? !st?.adds.includes(HUB_SERVER)
    : Boolean(mcpStaleOf(files, url)?.drops.includes(HUB_SERVER));
  let restart = Boolean(st);
  const failed =
    loaded || connected
      ? (mcpLoadFailures(d.stateDir(), rec).find((f) => f.server === HUB_SERVER)
          ?.error ?? null)
      : null;
  if (failed) {
    loaded = false;
    restart = true;
  }
  const note = problem
    ? `${problem}. Nothing for the person to do: Hub isn't disconnected. Once Den reads the token again, it restarts you to load Hub's tools if you need them (this conversation stays).`
    : failed
      ? `${connected ? "Hub is connected, but" : "Hub was disconnected, and"} you couldn't load its tools when you started (${failed}). Den restarts you to load them once Hub answers (this conversation stays); a person can also restart you from Den now. No token step is needed.`
      : !connected
        ? loaded
          ? "Hub was disconnected; its tools go when the person restarts you from Den."
          : "This Den is not connected to Hub. A person connects it in Settings › Hub."
        : restart
          ? "Hub is connected, but you started without its tools. Ask the person to restart you from Den (Restart keeps this conversation); no token step is needed."
          : "Hub is connected and its tools (hub_*) are yours.";
  const webUrl = safeWebUrl(d);
  const links = agentLinks(webUrl, rec.workspace, rec.id);
  return {
    agent: rec.id,
    workspace: rec.workspace,
    hub: { connected, loaded, restart },
    note,
    webUrl,
    ...(links ? { links } : {}),
    address: webUrl ? addressBriefLine(webUrl) : addressNotSetNote(),
  };
}

export function safeWebUrl(d: AgentsResolved): string | null {
  try {
    return peopleAddress(d.webUrl());
  } catch {
    return null;
  }
}

function agentsConfigValid(d: AgentsResolved): void {
  d.agentsConfig();
}

export function helperSettings(d: AgentsResolved): HelperSettings {
  try {
    return d.agentsConfig().helpers ?? HELPER_DEFAULTS;
  } catch {
    return HELPER_DEFAULTS;
  }
}

function addHelperCounts(
  d: AgentsResolved,
  rows: AgentRow[],
  records: AgentRecord[],
): void {
  const settings = helperSettings(d);
  const byId = new Map(records.map((r) => [r.id, r]));
  for (const row of rows) {
    const rec = byId.get(row.agent);
    if (!rec) continue;
    const h = rowHelpers(
      rec,
      !isStoppedState(row.state),
      settings,
      d.env,
      Date.now(),
      readClearedAt(agentFilesDir(d.stateDir(), rec.id)),
      row.startedAt,
    );
    if (h) row.helpers = h;
  }
}

export const ROW_HELPERS_SENT = 10;

export function rowHelpers(
  rec: AgentRecord,
  live: boolean,
  settings: HelperSettings = HELPER_DEFAULTS,
  env: NodeJS.ProcessEnv = process.env,
  now = Date.now(),
  clearedAt?: number,
  liveSince?: string,
): AgentRow["helpers"] {
  const rt = getRuntime(rec.runtime);
  if (!rt?.helpers) return undefined;
  let all: Helper[] = [];
  try {
    all = rt.helpers(rec, {
      env,
      now,
      settings,
      agentLive: live,
      ...(live && liveSince ? { liveSince: Date.parse(liveSince) } : {}),
    });
  } catch {
    return undefined;
  }
  const { shown: hs, cleared } = splitCleared(all, clearedAt);
  if (!hs.length) return undefined;
  const active = hs.filter((h) => !isEnded(h));
  return {
    running: hs.filter((h) => h.status === "running").length,
    idle: hs.filter((h) => h.status === "idle").length,
    ended: hs.filter((h) => isEnded(h)).length,
    total: hs.length,
    cleared: cleared.length,
    activeCount: active.length,
    active: active
      .filter((h) => h.status === "running")
      .sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0))
      .slice(0, ROW_HELPERS_SENT),
  };
}

export async function agentHelpers(
  d: AgentsResolved,
  id: string,
  ws?: string,
): Promise<{
  rec: AgentRecord;
  supported: boolean;
  live: boolean;
  helpers: Helper[];
  cleared: Helper[];
  clearedAt?: number;
  note: string;
}> {
  agentsConfigValid(d);
  const rec = agentRecord(d, id, ws);
  const rt = getRuntime(rec.runtime);
  const state = await agentLive(d, rec);
  const live = state.agentLive;
  const all =
    rt?.helpers?.(rec, {
      env: d.env,
      settings: helperSettings(d),
      ...state,
    }) ?? [];
  const clearedAt = readClearedAt(agentFilesDir(d.stateDir(), rec.id));
  const { shown, cleared } = splitCleared(all, clearedAt);
  return {
    rec,
    supported: !!rt?.helpers,
    live,
    helpers: shown,
    cleared,
    ...(clearedAt !== undefined ? { clearedAt } : {}),
    note: HELPERS_READ_ONLY_NOTE,
  };
}

export async function runningSubagents(
  d: AgentsResolved,
): Promise<{ agent: string; startedAt?: number }[]> {
  const out: { agent: string; startedAt?: number }[] = [];
  for (const rec of listRecords(d.stateDir())) {
    const rt = getRuntime(rec.runtime);
    if (!rt?.helpers) continue;
    const state = await agentLive(d, rec);
    if (!state.agentLive) continue;
    for (const h of rt.helpers(rec, {
      env: d.env,
      settings: helperSettings(d),
      ...state,
    }))
      if (h.status === "running" && !h.earlier)
        out.push({ agent: rec.id, startedAt: h.startedAt });
  }
  return out;
}

const LAST_LINE_MAX = 300;

export interface AgentDetails {
  agent: string;
  workspace: string;
  lastPrompt: { text: string; at?: string } | null;
  exitCode?: number;
  lastLine?: string;
}

export async function agentDetails(
  d: AgentsResolved,
  id: string,
  ws?: string,
): Promise<AgentDetails> {
  const rec = agentRecord(d, id, ws);
  const rt = getRuntime(rec.runtime);
  let readMaxBytes: number | undefined;
  try {
    readMaxBytes = d.agentsConfig().turnReadMaxBytes;
  } catch {
    /* empty */
  }
  const prompt = rec.resumeToken
    ? (rt?.lastPrompt?.(rec.resumeToken, d.env, { readMaxBytes }) ?? null)
    : null;
  const out: AgentDetails = {
    agent: rec.id,
    workspace: rec.workspace,
    lastPrompt: prompt,
  };
  let c: HostClient | null = null;
  try {
    c = await d.connectExisting();
    const s = c ? sessionOf(await c.list(), rec) : undefined;
    if (c && s?.exited) {
      if (s.exitCode !== undefined) out.exitCode = s.exitCode;
      const lines = plainLines(
        (await c.scrollback(s.ref.id, 64 * 1024)).toString("utf-8"),
      ).filter((l) => l.trim());
      const last = lines[lines.length - 1];
      if (last)
        out.lastLine = [...redactSecrets(last.trim())]
          .slice(0, LAST_LINE_MAX)
          .join("");
    }
  } catch {
    /* empty */
  } finally {
    c?.close();
  }
  return out;
}

export function clearAgentHelpers(
  d: AgentsResolved,
  id: string,
  ws?: string,
  now = Date.now(),
): { rec: AgentRecord; clearedAt: number } {
  const rec = agentRecord(d, id, ws);
  writeClearedAt(agentFilesDir(d.stateDir(), rec.id), now);
  return { rec, clearedAt: now };
}

export async function agentHelperTranscript(
  d: AgentsResolved,
  id: string,
  helperId: string,
  ws?: string,
  limit?: number,
): Promise<HelperTranscript & { note: string }> {
  agentsConfigValid(d);
  const rec = agentRecord(d, id, ws);
  const rt = getRuntime(rec.runtime);
  const t = rt?.helperTranscript?.(rec, helperId, {
    env: d.env,
    settings: helperSettings(d),
    ...(await agentLive(d, rec)),
    ...(limit ? { limit } : {}),
  });
  if (!t) throw refused(`agent ${id} has no helper "${helperId}"`, [], 404);
  return { ...t, note: HELPERS_READ_ONLY_NOTE };
}

async function agentLive(
  d: AgentsResolved,
  rec: AgentRecord,
): Promise<{ agentLive: boolean; liveSince?: number }> {
  try {
    const c = await d.connectExisting();
    if (!c) return { agentLive: false };
    try {
      const s = sessionOf(await c.list(), rec);
      if (!s || s.exited) return { agentLive: false };
      const since = Date.parse(s.startedAt);
      return Number.isFinite(since)
        ? { agentLive: true, liveSince: since }
        : { agentLive: true };
    } finally {
      c.close();
    }
  } catch {
    return { agentLive: false };
  }
}

export function agentsConfig(d: AgentsResolved): ResolvedAgentsConfig {
  try {
    return d.agentsConfig();
  } catch (e) {
    throw refused((e as Error).message, [], 422);
  }
}
