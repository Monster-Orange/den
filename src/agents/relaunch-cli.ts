import { type AgentsResolved, refused, usage, AgentError } from "./deps-cli.js";
import { noteHubMcpAwaited } from "../shared/agents/hub-mcp-connect.js";
import {
  type AgentRecord,
  listRecords,
  agentFilesDir,
  readRecord,
  writeRecord,
  removeRecord,
  purgeRemoved,
  restoreRecord,
} from "../shared/agents/records.js";
import type { Persona } from "../shared/agents/personas.js";
import { type Runtime, getRuntime } from "../shared/agents/runtimes.js";
import type { PermissionIntent } from "../shared/agents/permissions.js";
import {
  type EffectiveMode,
  resolveMode,
  type ModeSource,
} from "../shared/agents/effective-mode.js";
import {
  workspacePermissionOf,
  installPermissionOf,
  followedPermissionOf,
  skillPacksFor,
  type Started,
  liveSessionOf,
  runtimeFor,
  sessionOf,
  notQuarantined,
  startAgent,
  plainLines,
} from "./start-cli.js";
import {
  type CommandLineOf,
  psCommandLine,
  runningIntent,
} from "../shared/agents/running-mode.js";
import {
  personaLookup,
  agentsConfig,
  isStoppedState,
  rowState,
  resumesOnRestart,
  resumeRefusal,
  rotatedRefusal,
} from "./rows-cli.js";
import {
  restartAgent,
  lockAgent,
  stopAgent,
  keptChoices,
  resumeAgent,
  agentJob,
  type Resumed,
} from "./lifecycle-cli.js";
import * as fs from "fs";
import * as path from "path";
import { SKILL_PACK_CACHE } from "../projects/skill-packs/build.js";
import { SKILL_PACK_RUNTIMES } from "../projects/skill-packs/launch.js";
import {
  type RelaunchReason,
  type RotationEntry,
  handoffFile,
  readRotation,
  keptHandoffOf,
  writeRotation,
  newestHandoff,
  readHandoff,
  reasonText,
  handoffPrompt,
  archiveHandoff,
} from "../shared/agents/rotation.js";
import type { SessionInfo } from "../sessions/types.js";
import { auditConfig } from "../logs-audit/config-audit.js";
import { agentRecord, recordedInProject } from "./import-create-cli.js";
import { syncCatalog, rotationOf } from "./personas-cli.js";
import { checkHandoff } from "../shared/agents/handoff.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import { personTimeZone } from "../shared/time-zone.js";
import { revokeAgentTokens } from "../sign-in/actor-token.js";
import { removeSessionTmp } from "../shared/agents/sandbox.js";
import { noteHubUnbindFailed } from "../hub-link/hub-agent-tokens.js";
import type { RestartQueue } from "../shared/agents/restart-queue.js";
import { readActivity } from "../shared/agents/activity.js";
import { redactSecrets } from "../secrets/redact.js";
import { NotificationStore } from "../notifications/notifications.js";
import { inputState, sendFirstInstruction } from "./input-cli.js";

export function permissionNow(
  d: AgentsResolved,
  rec: AgentRecord,
  persona: Persona,
  rt: Runtime,
): PermissionIntent | undefined {
  if (!rt.permissions) return rec.permission;
  return effectiveMode(d, rec, persona, rt)!.mode;
}

export function ownModeOf(rec: AgentRecord): PermissionIntent | undefined {
  return rec.permission && rec.overrides?.includes("permission")
    ? rec.permission
    : undefined;
}

export function effectiveMode(
  d: AgentsResolved,
  rec: AgentRecord,
  persona: Persona | undefined,
  rt: Runtime,
  opts: { ignoreOwn?: boolean } = {},
): EffectiveMode | undefined {
  if (!rt.permissions) return undefined;
  const own = opts.ignoreOwn ? undefined : ownModeOf(rec);
  if (own) return resolveMode({ own });
  const project = workspacePermissionOf(d, rec.workspace);
  return resolveMode({
    project,
    install: project ? undefined : installPermissionOf(d),
    persona: persona?.permissionMode,
  });
}

export async function modeDrift(
  d: AgentsResolved,
  commandLineOf: CommandLineOf = psCommandLine,
): Promise<
  {
    id: string;
    workspace: string;
    want: PermissionIntent;
    source: ModeSource;
    running?: PermissionIntent;
  }[]
> {
  const c = await d.connectExisting();
  let live: { ref: { id: string }; pid?: number; exited?: unknown }[] = [];
  try {
    live = c ? (await c.list()).filter((x) => !x.exited) : [];
  } finally {
    c?.close();
  }
  if (!live.length) return [];
  const find = personaLookup(d);
  const out: {
    id: string;
    workspace: string;
    want: PermissionIntent;
    source: ModeSource;
    running?: PermissionIntent;
  }[] = [];
  for (const rec of listRecords(d.stateDir())) {
    const session = live.find((x) => x.ref.id === rec.session.id);
    if (!session) continue;
    const rt = getRuntime(rec.runtime);
    const p = find(rec);
    if (!rt?.permissions || !p) continue;
    let want: PermissionIntent | undefined;
    let source: ModeSource = "default";
    try {
      const eff = effectiveMode(d, rec, p, rt);
      want = eff?.mode;
      if (eff) source = eff.source;
    } catch {
      continue;
    }
    const running = session.pid
      ? runningIntent(session.pid, rec.resumeToken, commandLineOf)
      : undefined;
    const ran = running ?? rec.startedIn ?? rec.permission;
    if (want && ran && want !== ran)
      out.push({
        id: rec.id,
        workspace: rec.workspace,
        want,
        source,
        ...(running ? { running } : {}),
      });
  }
  return out;
}

export interface AgentMode {
  want: PermissionIntent;
  source: ModeSource;
  running?: PermissionIntent;
  own?: true;
  followed?: PermissionIntent;
}

export function modeResolver(
  d: AgentsResolved,
  commandLineOf: CommandLineOf = psCommandLine,
): (rec: AgentRecord, pid?: number) => AgentMode | undefined {
  const find = personaLookup(d);
  return (rec, pid) => {
    const rt = getRuntime(rec.runtime);
    const p = find(rec);
    if (!rt?.permissions || !p) return undefined;
    let eff: EffectiveMode | undefined;
    try {
      eff = effectiveMode(d, rec, p, rt);
    } catch {
      return undefined;
    }
    const want = eff?.mode;
    if (!eff || !want) return undefined;
    const running =
      (pid ? runningIntent(pid, rec.resumeToken, commandLineOf) : undefined) ??
      rec.startedIn ??
      rec.permission;
    const own = eff.source === "own";
    let followed: PermissionIntent | undefined;
    if (own)
      try {
        followed = followedPermissionOf(d, rec.workspace);
      } catch {
        followed = undefined;
      }
    return {
      want,
      source: eff.source,
      ...(running ? { running } : {}),
      ...(own ? { own: true as const, ...(followed ? { followed } : {}) } : {}),
    };
  };
}

export interface ModeRestarted {
  agent: string;
  project: string;
  mode: PermissionIntent;
  source: ModeSource;
}

const MODE_SOURCE_WORDS: Record<ModeSource, string> = {
  own: "its own setting",
  project: "its project",
  install: "the Den-wide default",
  persona: "its persona",
  default: "Den's default",
};

export function modeRestartDetail(e: ModeRestarted): string {
  return `restarted ${e.agent} in ${e.project} at idle to take mode ${e.mode}, from ${MODE_SOURCE_WORDS[e.source]}, by Den itself`;
}

export interface ModeCheck {
  tick(): Promise<string[]>;
  pending(): Promise<void>;
}

export function modeCheck(
  d: AgentsResolved,
  opts: {
    pollMs?: number;
    log?: (line: string) => void;
    commandLineOf?: CommandLineOf;
    onRestarted?: (e: ModeRestarted) => void;
  } = {},
): ModeCheck {
  const running = new Map<string, Promise<void>>();
  return {
    async tick() {
      const began: string[] = [];
      for (const m of await modeDrift(d, opts.commandLineOf)) {
        if (running.has(m.id)) continue;
        began.push(m.id);
        const p = restartAgent(d, m.id, m.workspace, "after-turn", {
          pollMs: opts.pollMs,
        })
          .then((done) => {
            if (done.already) return;
            opts.log?.(`agent ${m.id}: restarted after its turn in ${m.want}`);
            opts.onRestarted?.({
              agent: m.id,
              project: m.workspace,
              mode: m.want,
              source: m.source,
            });
          })
          .catch((e: unknown) =>
            opts.log?.(
              `agent ${m.id}: not restarted for its mode: ${(e as Error)?.message ?? e}`,
            ),
          )
          .finally(() => running.delete(m.id));
        running.set(m.id, p);
      }
      return began;
    },
    async pending() {
      await Promise.all([...running.values()]);
    },
  };
}

export interface SkillPackRestarted {
  agent: string;
  project: string;
}

export function skillPackRestartDetail(e: SkillPackRestarted): string {
  return `restarted ${e.agent} in ${e.project} at idle to take its skill packs, by Den itself`;
}

function launchedPackDirs(filesDir: string): string[] | null {
  let deny: unknown;
  try {
    deny = (
      JSON.parse(
        fs.readFileSync(path.join(filesDir, "settings.json"), "utf-8"),
      ) as {
        permissions?: { deny?: unknown };
      }
    ).permissions?.deny;
  } catch {
    return null;
  }
  if (!Array.isArray(deny)) return [];
  const out: string[] = [];
  for (const r of deny) {
    const m = typeof r === "string" ? /^Edit\(\/(\/.+)\/\*\*\)$/.exec(r) : null;
    if (m && m[1]!.split(path.sep).includes(SKILL_PACK_CACHE))
      out.push(path.resolve(m[1]!));
  }
  return out.sort();
}

export async function skillPackDrift(
  d: AgentsResolved,
): Promise<{ id: string; workspace: string }[]> {
  const c = await d.connectExisting();
  let live: { ref: { id: string }; exited?: unknown }[] = [];
  try {
    live = c ? (await c.list()).filter((x) => !x.exited) : [];
  } finally {
    c?.close();
  }
  if (!live.length) return [];
  const find = personaLookup(d);
  const cfg = agentsConfig(d);
  const out: { id: string; workspace: string }[] = [];
  for (const rec of listRecords(d.stateDir())) {
    if (!live.some((x) => x.ref.id === rec.session.id)) continue;
    const had =
      rec.skillPackDirs?.map((x) => path.resolve(x)).sort() ??
      launchedPackDirs(agentFilesDir(d.stateDir(), rec.id));
    const p = find(rec);
    if (!p || !SKILL_PACK_RUNTIMES.includes(rec.runtime)) continue;
    let want: string[];
    try {
      want = (skillPacksFor(d, cfg, p, rec.id, rec.runtime).skillPacks ?? [])
        .map((x) => path.resolve(x.dir))
        .sort();
    } catch {
      continue;
    }
    if (had === null ? !want.length : want.join("\n") !== had.join("\n"))
      out.push({ id: rec.id, workspace: rec.workspace });
  }
  return out;
}

export function skillPackCheck(
  d: AgentsResolved,
  opts: {
    pollMs?: number;
    log?: (line: string) => void;
    onRestarted?: (e: SkillPackRestarted) => void;
  } = {},
): ModeCheck {
  const running = new Map<string, Promise<void>>();
  return {
    async tick() {
      const began: string[] = [];
      for (const m of await skillPackDrift(d)) {
        if (running.has(m.id)) continue;
        began.push(m.id);
        const p = restartAgent(d, m.id, m.workspace, "after-turn", {
          pollMs: opts.pollMs,
        })
          .then((done) => {
            if (done.already) return;
            opts.log?.(
              `agent ${m.id}: restarted after its turn for its skill packs`,
            );
            opts.onRestarted?.({ agent: m.id, project: m.workspace });
          })
          .catch((e: unknown) =>
            opts.log?.(
              `agent ${m.id}: not restarted for its skill packs: ${(e as Error)?.message ?? e}`,
            ),
          )
          .finally(() => running.delete(m.id));
        running.set(m.id, p);
      }
      return began;
    },
    async pending() {
      await Promise.all([...running.values()]);
    },
  };
}

export interface Relaunched extends Started {
  why: string;
  handoff: string;
  reason: RelaunchReason;
}

export interface FromHandoff {
  file?: string;
  reason?: "manual" | "resume_failed";
}

function unbegunRelaunch(
  d: AgentsResolved,
  rec: AgentRecord,
  sessions: SessionInfo[],
): RotationEntry | null {
  const token = rec.resumeToken;
  const entry = rec.rotations?.[rec.rotations.length - 1];
  if (!token || !entry || entry.next !== token) return null;
  const rt = getRuntime(rec.runtime);
  if (!rt?.conversationExists || rt.conversationExists(token, d.env))
    return null;
  const s = liveSessionOf(sessions, rec);
  if (s && !s.exited) return null;
  return entry;
}

export function undoUnbegunRelaunch(
  d: AgentsResolved,
  rec: AgentRecord,
  sessions: SessionInfo[],
): boolean {
  const entry = unbegunRelaunch(d, rec, sessions);
  if (!entry) return false;
  const files = agentFilesDir(d.stateDir(), rec.id);
  if (fs.existsSync(handoffFile(files))) return false;
  const st = readRotation(files);
  if (st?.due && (!st.conversation || st.conversation === rec.resumeToken))
    return false;
  const kept = keptHandoffOf(files, entry.conversation);
  if (!kept) return false;
  try {
    fs.renameSync(kept, handoffFile(files));
  } catch {
    return false;
  }
  const due =
    entry.reason === "manual" || entry.reason === "resume_failed"
      ? undefined
      : entry.reason;
  writeRotation(files, {
    ...(st ?? { compactions: 0, after: 0 }),
    ...(rec.resumeToken ? { conversation: rec.resumeToken } : {}),
    compactions: entry.compactions,
    ...(due ? { due, dueAt: new Date().toISOString() } : {}),
    relaunchWanted: true,
  });
  auditConfig(
    {
      verb: "agents",
      detail: `relaunch ${rec.id} in ${rec.workspace}: its new conversation was never written; its handoff is back and it can relaunch again`,
    },
    d.stateDir(),
  );
  return true;
}

export async function undoUnbegunRelaunches(
  d: AgentsResolved,
): Promise<string[]> {
  let sessions: SessionInfo[];
  try {
    sessions = await hostSessions(d);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const rec of listRecords(d.stateDir()))
    try {
      if (undoUnbegunRelaunch(d, rec, sessions)) out.push(rec.id);
    } catch {
      /* empty */
    }
  return out;
}

export async function relaunchAgent(
  d: AgentsResolved,
  id: string,
  ws?: string,
  o: { auto?: boolean; fromHandoff?: FromHandoff } = {},
): Promise<Relaunched> {
  return lockAgent(d, id, async () => {
    undoUnbegunRelaunch(d, agentRecord(d, id, ws), await hostSessions(d));
    const rec = agentRecord(d, id, ws);
    syncCatalog(d);
    const rt = runtimeFor(rec.runtime);
    const files = agentFilesDir(d.stateDir(), rec.id);
    const rot = rotationOf(d, rec);
    const fresh = `Start fresh: ${d.cli} agents start -w ${rec.workspace} --persona ${rec.persona} --id ${rec.id}`;
    const resume = `Resume: ${d.cli} agents resume ${rec.id}`;
    const fromLast = `Relaunch from its last handoff: ${d.cli} agents relaunch ${rec.id} --from-handoff`;
    if (!rt.firstPrompt)
      throw refused(
        `${rec.runtime} can't start a conversation from a handoff`,
        [fresh],
      );
    const manual = !rot?.due ? o.fromHandoff : undefined;
    if (!rot?.due && !manual)
      throw refused(`agent ${rec.id} has not rotated: resume it instead`, [
        resume,
        fromLast,
      ]);
    let h: { status: string; text?: string; problems: string[] };
    let source = handoffFile(files);
    if (manual?.file !== undefined) {
      source = path.resolve(manual.file);
      let text: string;
      try {
        text = fs.readFileSync(source, "utf-8");
      } catch {
        throw usage(`agents relaunch: can't read ${source}`, 404);
      }
      const c = checkHandoff(text);
      h = { status: c.ok ? "ok" : "invalid", text, problems: c.problems };
    } else if (manual) {
      const n = newestHandoff(files);
      if (n) source = n.file;
      h = n
        ? { status: "ok", text: n.text, problems: [] }
        : { status: "missing", problems: [] };
    } else h = readHandoff(files);
    if (h.status !== "ok")
      throw new AgentError(
        h.status === "missing"
          ? manual
            ? `agent ${rec.id} has no handoff on file (handoff.md or one kept from a relaunch), so it can't relaunch from one`
            : `agent ${rec.id} has no handoff.md yet, so it can't relaunch from one`
          : `agent ${rec.id}'s ${manual?.file !== undefined ? source : "handoff.md"} is not ready: ${h.problems.join(" ")}`,
        { code: "no_handoff", hints: [fresh, resume] },
      );
    const archive = source === handoffFile(files);
    const s = sessionOf(await hostSessions(d), rec);
    if (s && !s.exited) {
      await notQuarantined(d, rec.runtime, rec.workspace);
      const stopped = await stopAgent(d, rec.id, ws);
      if (stopped.stillStopping)
        throw refused(`agent ${rec.id} is still stopping; try again`);
    }
    const now = new Date().toISOString();
    const reason: RelaunchReason = rot?.due ?? manual?.reason ?? "manual";
    const compactions = rot?.compactions ?? 0;
    const why = reasonText(reason, compactions);
    const entry: RotationEntry = {
      at: now,
      reason,
      compactions,
      ...(rec.resumeToken ? { conversation: rec.resumeToken } : {}),
      ...(o.auto ? { auto: true } : {}),
    };
    let kept = "";
    const before = readRotation(files);
    const undo = (conversation?: string) => {
      if (kept && fs.existsSync(kept) && !fs.existsSync(handoffFile(files)))
        fs.renameSync(kept, handoffFile(files));
      if (before)
        writeRotation(files, {
          ...before,
          ...(rot?.due ? { due: rot.due } : {}),
          ...(conversation ? { conversation } : {}),
        });
    };
    const folder =
      rec.cwd &&
      !rec.outside &&
      !isServerScope(rec.workspace) &&
      fs.statSync(rec.cwd, { throwIfNoEntry: false })?.isDirectory() &&
      recordedInProject(d, rec.workspace, rec.cwd)
        ? rec.cwd
        : undefined;
    const started = await startAgent(
      d,
      {
        workspace: rec.workspace,
        persona: rec.persona,
        runtime: rec.runtime,
        ...keptChoices(rec),
        id: rec.id,
        ...(folder ? { folder } : {}),
      },
      {
        firstPrompt: handoffPrompt(
          h.text!,
          reason,
          compactions,
          manual ? [] : (before?.leftRunning ?? []),
          new Date(),
          personTimeZone(),
        ),
        rotations: [...(rec.rotations ?? []), entry],
        beforeLaunch: () => {
          kept = archive
            ? archiveHandoff(
                files,
                `${now.replace(/[:.]/g, "-")}-${rec.resumeToken ?? "conversation"}`,
              )
            : source;
        },
      },
    ).catch((e: unknown) => {
      if (archive) undo();
      throw e;
    });
    if (started.early && archive) undo(started.rec.resumeToken);
    const token = started.rec.resumeToken;
    const after = readRecord(d.stateDir(), rec.id);
    const last = after?.rotations?.[after.rotations.length - 1];
    if (after && last && token && last.at === now && !started.early) {
      last.next = token;
      writeRecord(d.stateDir(), after);
      started.rec.rotations = after.rotations;
    }
    return { ...started, why, handoff: kept, reason };
  });
}

export async function hostSessions(d: AgentsResolved): Promise<SessionInfo[]> {
  const c = await d.connectExisting();
  try {
    return c ? await c.list() : [];
  } finally {
    c?.close();
  }
}

export interface Removed {
  agent: string;
  workspace: string;
}

export async function removeRecords(
  d: AgentsResolved,
  recs: AgentRecord[],
): Promise<Removed[]> {
  const c = await d.connectExisting();
  try {
    const sessions = c ? await c.list() : [];
    for (const rec of recs) {
      const s = sessionOf(sessions, rec);
      if (!isStoppedState(rowState(rec, s)))
        throw refused(`agent ${rec.id} is running: stop it first`, [
          `${d.cli} agents stop ${rec.id}`,
        ]);
    }
    const out: Removed[] = [];
    for (const rec of recs) {
      const s = sessionOf(sessions, rec);
      revokeAgentTokens(d.stateDir(), rec.id);
      if (c && s?.exited) await c.forget(s.ref.id).catch(() => undefined);
      removeSessionTmp(rec.sessionTmp, d.sessionTmpBase);
      d.forgetSandbox(rec.id);
      const moved = removeRecord(d.stateDir(), rec.id);
      await d
        .hubAgentUnbind(rec.id)
        .catch((e) => noteHubUnbindFailed(d.stateDir(), rec.id, e));
      if (moved) out.push({ agent: rec.id, workspace: rec.workspace });
    }
    purgeRemoved(d.stateDir());
    return out;
  } finally {
    c?.close();
  }
}

export async function removeAgent(
  d: AgentsResolved,
  id: string,
  ws?: string,
): Promise<Removed[]> {
  return removeRecords(d, [agentRecord(d, id, ws)]);
}

export async function removeStopped(
  d: AgentsResolved,
  workspaces: readonly string[],
): Promise<Removed[]> {
  const sessions = await hostSessions(d);
  const recs = listRecords(d.stateDir()).filter(
    (r) =>
      workspaces.includes(r.workspace) &&
      isStoppedState(rowState(r, sessionOf(sessions, r))),
  );
  return removeRecords(d, recs);
}

export function restoreAgents(
  d: AgentsResolved,
  ids: readonly string[],
): string[] {
  return ids.filter((id) => restoreRecord(d.stateDir(), id));
}

export async function pruneStopped(
  d: AgentsResolved,
  days: number,
  now = Date.now(),
): Promise<string[]> {
  if (!(days > 0)) return [];
  const sessions = await hostSessions(d);
  const cutoff = now - days * 86_400_000;
  const old = listRecords(d.stateDir()).filter((r) => {
    const st = rowState(r, sessionOf(sessions, r));
    if (st === "interrupted" || !isStoppedState(st)) return false;
    const at = Date.parse(r.stoppedAt ?? r.endedAt ?? r.startedAt);
    return Number.isFinite(at) && at < cutoff;
  });
  for (const r of old) {
    revokeAgentTokens(d.stateDir(), r.id);
    removeSessionTmp(r.sessionTmp, d.sessionTmpBase);
    d.forgetSandbox(r.id);
    removeRecord(d.stateDir(), r.id);
    await d
      .hubAgentUnbind(r.id)
      .catch((e) => noteHubUnbindFailed(d.stateDir(), r.id, e));
  }
  purgeRemoved(d.stateDir(), 0, now);
  return old.map((r) => r.id);
}

export interface RestartFound {
  interrupted: string[];
  resumed: string[];
  failed: { agent: string; why: string }[];
  withoutHub: string[];
  kept: string[];
}

async function waitUntil(
  ok: () => Promise<boolean>,
  ms: number,
  pollMs = 5000,
): Promise<boolean> {
  const until = Date.now() + ms;
  for (;;) {
    if (await ok().catch(() => false)) return true;
    if (Date.now() >= until) return false;
    await new Promise((r) =>
      setTimeout(r, Math.min(pollMs, Math.max(0, until - Date.now()))),
    );
  }
}

export async function markInterrupted(
  d: AgentsResolved,
  opts: {
    autoResume?: boolean;
    restoreAll?: boolean;
    hubUp?: () => Promise<boolean>;
    hubWaitMs?: number;
    hubPollMs?: number;
    queue?: RestartQueue;
  } = {},
): Promise<RestartFound> {
  const sessions = await hostSessions(d);
  const found: RestartFound = {
    interrupted: [],
    resumed: [],
    failed: [],
    withoutHub: [],
    kept: [],
  };
  const now = new Date().toISOString();
  const marked: AgentRecord[] = [];
  for (const rec of listRecords(d.stateDir())) {
    const st = rowState(rec, sessionOf(sessions, rec));
    if (st === "running") found.kept.push(rec.id);
    if (rec.interruptedAt) continue;
    if (st !== "interrupted") continue;
    const next = { ...rec, interruptedAt: now };
    writeRecord(d.stateDir(), next);
    marked.push(next);
    found.interrupted.push(rec.id);
    await new Promise<void>((r) => setImmediate(r));
  }
  if (opts.autoResume === false || !marked.length) return found;
  const find = personaLookup(d);
  const due = marked.filter((rec) => {
    const p = find(rec);
    const wants = opts.restoreAll
      ? rec.resumeOnRestart !== false
      : !!p && resumesOnRestart(rec, p);
    return wants && !resumeRefusal(rec);
  });
  if (!due.length) return found;
  const hubAnswered = opts.hubUp
    ? await waitUntil(opts.hubUp, opts.hubWaitMs ?? 120_000, opts.hubPollMs)
    : true;
  const bring = (rec: AgentRecord) =>
    rotationOf(d, rec)?.ready
      ? relaunchAgent(d, rec.id)
      : resumeAgent(d, rec.id);
  const note = (rec: AgentRecord, r: { early?: unknown }) => {
    if (r.early) found.failed.push({ agent: rec.id, why: "exited at once" });
    else {
      found.resumed.push(rec.id);
      if (!hubAnswered) {
        found.withoutHub.push(rec.id);
        const started = readRecord(d.stateDir(), rec.id);
        if (started) noteHubMcpAwaited(d.stateDir(), started);
      }
    }
  };
  const failed = (rec: AgentRecord, e: unknown) =>
    found.failed.push({ agent: rec.id, why: (e as Error).message });
  if (opts.queue) {
    const activity = readActivity(d.stateDir());
    const q = opts.queue;
    await Promise.all(
      due.map((rec) =>
        q
          .add({
            id: rec.id,
            why: "resume",
            working: activity[rec.id]?.working === true,
            run: () => bring(rec),
          })
          .then(
            (r) => note(rec, r as { early?: unknown }),
            (e) => failed(rec, e),
          ),
      ),
    );
    return found;
  }
  for (const rec of due) {
    try {
      note(rec, await bring(rec));
    } catch (e) {
      failed(rec, e);
    }
  }
  return found;
}

export async function runningAgentIds(d: AgentsResolved): Promise<string[]> {
  const sessions = await hostSessions(d);
  return listRecords(d.stateDir())
    .filter((rec) => rowState(rec, liveSessionOf(sessions, rec)) === "running")
    .map((rec) => rec.id);
}

export function agentsOfSessions(
  d: AgentsResolved,
  sessions: readonly SessionInfo[],
): string[] {
  const live = sessions.filter((s) => !s.exited);
  return listRecords(d.stateDir())
    .filter((rec) =>
      live.some(
        (s) => s.ref.id === rec.session.id || s.name === rec.sessionName,
      ),
    )
    .map((rec) => rec.id);
}

export async function endedAfterHostRestart(
  d: AgentsResolved,
  ids: readonly string[],
): Promise<{ agent: string; why: string }[]> {
  const c = await d.connectExisting();
  if (!c) return [];
  try {
    const sessions = await c.list();
    const out: { agent: string; why: string }[] = [];
    for (const id of ids) {
      const rec = readRecord(d.stateDir(), id);
      if (!rec) continue;
      const s = sessionOf(sessions, rec);
      const st = rowState(rec, s);
      if (!isStoppedState(st) || st === "stopped") continue;
      let last = "";
      if (s)
        try {
          const lines = plainLines(
            (await c.scrollback(s.ref.id, 16 * 1024)).toString("utf-8"),
          );
          last = lines.length ? redactSecrets(lines[lines.length - 1]) : "";
        } catch {
          /* empty */
        }
      out.push({
        agent: id,
        why: `${st} after its resume${last ? `: ${last}` : ""}`,
      });
    }
    return out;
  } finally {
    c.close();
  }
}

export function noteNotBackAfterHostRestart(
  d: AgentsResolved,
  id: string,
  why: string,
): void {
  const rec = readRecord(d.stateDir(), id);
  if (!rec) return;
  const now = new Date().toISOString();
  const said = `the terminal host restarted; ${why}`;
  writeRecord(d.stateDir(), {
    ...rec,
    restartFailed: { at: now, why: said },
    interruptedAt: rec.interruptedAt ?? now,
  });
  const name = rec.displayName || rec.persona || id;
  try {
    new NotificationStore(d.stateDir()).add({
      kind: "waiting",
      subject: `agent:${id}`,
      scope: `workspace/${rec.workspace}`,
      text: `${name} didn't come back after a restart: ${said}`,
      msg: { key: "bell.m.restartFailed", vars: { name, why: said } },
      link: `/agents?ws=${encodeURIComponent(rec.workspace)}`,
    });
  } catch {
    /* empty */
  }
}

export async function busyAgentIds(
  d: AgentsResolved,
  ids: readonly string[],
): Promise<string[]> {
  return (await busyAgentHolds(d, ids)).map((h) => h.agent);
}

export async function busyAgentHolds(
  d: AgentsResolved,
  ids: readonly string[],
): Promise<{ agent: string; job?: { minutes: number } }[]> {
  const out: { agent: string; job?: { minutes: number } }[] = [];
  for (const id of ids) {
    const rec = readRecord(d.stateDir(), id);
    if (!rec) continue;
    const st = await inputState(d, rec, new Set(), 3000, {
      promptCheck: false,
    });
    if (st === "busy") {
      out.push({ agent: id });
      continue;
    }
    if (st !== "idle") continue;
    const job = await agentJob(d, rec).catch(() => null);
    if (job) out.push({ agent: id, job: { minutes: job.minutes } });
  }
  return out;
}

export async function resumeAfterHostRestart(
  d: AgentsResolved,
  id: string,
  note: string | null = null,
  send: typeof sendFirstInstruction = sendFirstInstruction,
): Promise<void> {
  const rec = readRecord(d.stateDir(), id);
  if (!rec) throw new Error(`no agent "${id}"`);
  const rotated = Boolean(rotationOf(d, rec)?.ready);
  const r = rotated
    ? await relaunchAgent(d, rec.id)
    : await resumeAgent(d, rec.id);
  if (r.early) {
    const code =
      r.early.exitCode === undefined ? "" : ` (exit ${r.early.exitCode})`;
    const last = r.early.tail[r.early.tail.length - 1];
    throw new Error(`exited at once${code}${last ? `: ${last}` : ""}`);
  }
  if (note && !rotated)
    void send(d, r.info.ref.id, r.rec.runtime, note).catch(() => false);
}

export async function resumeInterrupted(
  d: AgentsResolved,
  workspaces?: readonly string[],
): Promise<{
  resumed: Resumed[];
  failed: { agent: string; why: string }[];
}> {
  const sessions = await hostSessions(d);
  const recs = listRecords(d.stateDir()).filter(
    (r) =>
      (!workspaces || workspaces.includes(r.workspace)) &&
      rowState(r, sessionOf(sessions, r)) === "interrupted",
  );
  const resumed: Resumed[] = [];
  const failed: { agent: string; why: string }[] = [];
  for (const rec of recs) {
    const rot = rotationOf(d, rec);
    const why =
      resumeRefusal(rec) ?? (rot?.ready ? rotatedRefusal(rec, rot) : null);
    if (why) {
      failed.push({ agent: rec.id, why });
      continue;
    }
    try {
      const r = await resumeAgent(d, rec.id);
      if (r.early) failed.push({ agent: rec.id, why: "exited at once" });
      else resumed.push(r);
    } catch (e) {
      failed.push({ agent: rec.id, why: (e as Error).message });
    }
  }
  return { resumed, failed };
}
