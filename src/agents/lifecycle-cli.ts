import {
  type AgentRecord,
  writeRecord,
  writeRuntimeFiles,
  readRecord,
  listRecords,
} from "../shared/agents/records.js";
import { hubSkillsOffIn } from "../shared/agents/hub-skills-store.js";
import type { SessionInfo } from "../sessions/types.js";
import {
  type AgentsResolved,
  EXIT_POLL_MS,
  refused,
  AgentError,
  agentHub,
  stillBusy,
  usage,
} from "./deps-cli.js";
import {
  agentRecord,
  realOr,
  workspaceRepoFolders,
} from "./import-create-cli.js";
import { withClient } from "../sessions/sessions-command.js";
import {
  sessionOf,
  type Started,
  runtimeFor,
  ptyOrRefuse,
  launchInput,
  launchModel,
  allowedFor,
  launchedFromHandoff,
  launchOrThrow,
  launchAfter,
  measureInstructions,
  startSession,
  subagentsField,
  binDirOf,
  exitedAtOnce,
  notQuarantined,
  startAgent,
  type StartRequest,
} from "./start-cli.js";
import { HostError } from "../sessions/client.js";
import { revokeAgentTokens } from "../sign-in/actor-token.js";
import { removeSessionTmp } from "../shared/agents/sandbox.js";
import {
  rotationOf,
  syncCatalog,
  personas,
  availableOrRefuse,
  detectRuntime,
} from "./personas-cli.js";
import { interactivePathFailed } from "../shared/agents/runtime-search.js";
import type { Runtime, RuntimeDetect } from "../shared/agents/runtime.js";
import { noPersonaError, refuseRetired } from "./persona-missing.js";
import { personaFor, recordedPersonaFields } from "./persona-pin.js";
import { relaunchAgent, permissionNow } from "./relaunch-cli.js";
import {
  type ResolvedAgentsConfig,
  RESTART_WAIT_MINUTES_DEFAULT,
  ROTATION_WAIT_MINUTES_DEFAULT,
} from "../shared/den-config.js";
import * as fs from "fs";
import { openInMessage } from "../shared/agents/open-check.js";
import { resumeRefusal, agentsConfig, helperSettings } from "./rows-cli.js";
import {
  countAgain,
  newestHandoff,
  resumeHandoffPrompt,
  launchRotation,
  handoffFile,
  archiveHandoff,
  type LeftRunning,
} from "../shared/agents/rotation.js";
import { peerSessionName } from "../shared/agents/session-name.js";
import { personTimeZone } from "../shared/time-zone.js";
import { type LaunchOutput, getRuntime } from "../shared/agents/runtimes.js";
import { jobsUnder, jobCommandOf } from "../shared/process/jobs.js";
import {
  LOCK_WAIT_MINUTES_DEFAULT,
  withAgentLock,
  AgentLockBusy,
} from "../shared/agents/agent-lock.js";
import { auditConfig } from "../logs-audit/config-audit.js";
import { openAsksNote } from "../notifications/open-asks.js";
import { agentPagePath } from "../shared/agent-links.js";
import { NotificationStore } from "../notifications/notifications.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import { sessionName } from "../sessions/names.js";
import { handoffQueueMsOf, tellTurnWaitExpired } from "./handoff-queue.js";

export interface Stopped {
  rec: AgentRecord;
  session?: SessionInfo;
  stillStopping?: boolean;
}

export const swapStop = (d: AgentsResolved, id: string, ws: string) =>
  stopAgent(d, id, ws, { wait: true, swap: true });

export async function stopAgent(
  d: AgentsResolved,
  id: string,
  ws?: string,
  opts: {
    wait?: boolean;
    only?: string;
    swap?: boolean;
  } = {},
): Promise<Stopped> {
  return lockAgent(d, id, async () => {
    const rec = agentRecord(d, id, ws);
    return withClient(d, async (c) => {
      const s = sessionOf(await c.list(), rec);
      if (opts.only && s && !s.exited && s.ref.id !== opts.only)
        throw new HostError(
          "not-found",
          `agent ${rec.id} changed while this waited; nothing stopped`,
        );
      revokeAgentTokens(d.stateDir(), rec.id);
      let live = Boolean(s && !s.exited);
      if (live)
        try {
          await c.kill(s!.ref.id, "TERM");
        } catch (e) {
          if (!(e instanceof HostError && e.code === "exited")) throw e;
          live = false;
        }
      const { swapping: _was, ...kept } = rec;
      const next = {
        ...kept,
        stoppedAt: new Date().toISOString(),
        ...(opts.swap ? { swapping: true } : {}),
      };
      writeRecord(d.stateDir(), next);
      let stillStopping = false;
      if (live && opts.wait !== false && d.stopWaitMs > 0) {
        const deadline = Date.now() + d.stopWaitMs;
        for (;;) {
          const now = (await c.list()).find((x) => x.ref.id === s!.ref.id);
          if (!now || now.exited) break;
          if (Date.now() >= deadline) {
            stillStopping = true;
            break;
          }
          await new Promise((r) => setTimeout(r, EXIT_POLL_MS));
        }
      }
      if (!stillStopping && next.sessionTmp) {
        removeSessionTmp(next.sessionTmp, d.sessionTmpBase);
        delete next.sessionTmp;
        writeRecord(d.stateDir(), next);
      }
      return {
        rec: next,
        ...(live ? { session: s! } : {}),
        ...(stillStopping ? { stillStopping } : {}),
      };
    });
  });
}

export interface Resumed extends Started {
  fresh: boolean;
  fromHandoff?: string;
  newConversation?: boolean;
  already?: { at: string; note: string };
  relaunched?: { why: string; handoff: string };
}

async function relaunchIfReady(
  d: AgentsResolved,
  id: string,
  ws: string,
): Promise<Resumed | undefined> {
  const rot = rotationOf(d, agentRecord(d, id, ws));
  if (!rot?.ready || (rot.onDue !== "auto" && !rot.relaunchWanted))
    return undefined;
  const r = await relaunchAgent(d, id, ws, {
    ...(rot.onDue === "auto" ? { auto: true } : {}),
  });
  const { why, handoff, reason: _reason, ...started } = r;
  return {
    ...started,
    fresh: true,
    newConversation: true,
    relaunched: { why, handoff },
  };
}

export function alreadyRestartedNote(at: string): string {
  return `restarted by another request at ${new Date(at).toLocaleString()}; same conversation`;
}

export function resumeGrants(
  rec: AgentRecord,
  cfg: ResolvedAgentsConfig,
): string[] {
  const now = cfg.agents[rec.id]?.grants ?? [];
  if (!rec.grants) return [...now];
  return rec.grants.filter((g) => now.includes(g));
}

function resumeWhereRefusal(
  d: AgentsResolved,
  rt: ReturnType<typeof runtimeFor>,
  rec: AgentRecord,
  denPids: number[],
): { message: string; status: number } | null {
  const where = `agents resume ${rec.id}`;
  if (!fs.statSync(rec.cwd, { throwIfNoEntry: false })?.isDirectory())
    return { message: `${where}: its folder ${rec.cwd} is gone`, status: 409 };
  const token = rec.resumeToken;
  if (!token) return null;
  const ran = rt.conversationCwd?.(token, d.env) ?? null;
  if (ran && realOr(ran) !== realOr(rec.cwd))
    return {
      message: `${where}: the conversation ran in ${ran}, not in ${rec.cwd}`,
      status: 409,
    };
  const holder = rt.openPid?.(token, d.env, denPids) ?? null;
  if (holder !== null) return { message: openInMessage(holder), status: 409 };
  return null;
}

async function resumeLaunchAt(
  d: AgentsResolved,
  cfg: ResolvedAgentsConfig,
  rec: AgentRecord,
  persona: NonNullable<ReturnType<typeof personaFor>>,
  rt: ReturnType<typeof runtimeFor>,
  bin: Parameters<typeof launchInput>[6],
  grants: string[],
) {
  const permission = permissionNow(d, rec, persona, rt);
  const input = launchInput(
    d,
    cfg,
    persona,
    rec.workspace,
    rec.id,
    launchModel(rec.model, rec.version),
    bin,
    grants,
    {
      ...(permission ? { permission } : {}),
      ...(rt.permissions
        ? {
            allow: allowedFor(d, persona, rec.allow ?? persona.allowedCommands),
          }
        : {}),
      ...(rec.skillsOff ? { skillsOff: rec.skillsOff } : {}),
    },
    rt.id,
  );
  const hub = await agentHub(d, rec.workspace);
  const at = {
    ...input,
    ...(hub ? { mcp: { ...input.mcp, hub } } : {}),
    sessionLabel: peerSessionName(d.cli, rec.workspace, rec),
    worktree: rec.cwd,
    ...(rec.resumeToken ? { resumeToken: rec.resumeToken } : {}),
  };
  return { input, at, permission };
}

async function resumable(d: AgentsResolved, rec: AgentRecord): Promise<void> {
  refuseRetired(d, rec);
  await notQuarantined(d, rec.runtime, rec.workspace);
  const cfg = agentsConfig(d);
  const rt = runtimeFor(rec.runtime);
  const persona = personaFor(
    d,
    rec,
    personas(d, rec.workspace),
    rec.persona,
    cfg,
  );
  if (!persona) return;
  let at;
  try {
    const det = await availableOrRefuse(d, rt, rec.workspace);
    const grants = resumeGrants(rec, cfg);
    ({ at } = await resumeLaunchAt(d, cfg, rec, persona, rt, det.path, grants));
  } catch {
    return;
  }
  launchOrThrow(() => rt.resume?.(at) ?? rt.launch(at));
}

async function runtimeOrMarked(
  d: AgentsResolved,
  rt: Runtime,
  rec: AgentRecord,
): Promise<RuntimeDetect> {
  try {
    const det = await availableOrRefuse(d, rt, rec.workspace);
    if (rec.cannotResume) {
      delete rec.cannotResume;
      writeRecord(d.stateDir(), rec);
    }
    return det;
  } catch (e) {
    const missing = !detectRuntime(d, rt, rec.workspace).available;
    if (missing && !interactivePathFailed())
      writeRecord(d.stateDir(), {
        ...rec,
        cannotResume: {
          at: new Date().toISOString(),
          why: (e as Error).message,
        },
      });
    throw e;
  }
}

export async function resumeAgent(
  d: AgentsResolved,
  id: string,
  ws?: string,
  opts: { countAgain?: boolean } = {},
): Promise<Resumed> {
  return lockAgent(d, id, async () => {
    const rec = agentRecord(d, id, ws);
    syncCatalog(d);
    const rt = runtimeFor(rec.runtime);
    const why = resumeRefusal(rec);
    if (why)
      throw refused(why, [
        `Start fresh: ${d.cli} agents start -w ${rec.workspace} --persona ${rec.persona} --id ${rec.id}`,
      ]);
    refuseRetired(d, rec);
    const cfg = agentsConfig(d);
    const grants = resumeGrants(rec, cfg);
    const persona = personaFor(
      d,
      rec,
      personas(d, rec.workspace),
      rec.persona,
      cfg,
    );
    if (!persona)
      throw noPersonaError(
        d.stateDir(),
        rec.persona,
        `agent ${rec.id}'s`,
        refused(`agent ${rec.id}'s persona "${rec.persona}" is gone`),
      );
    const det = await runtimeOrMarked(d, rt, rec);
    ptyOrRefuse(d);
    return withClient(d, async (c) => {
      const sessions = await c.list();
      const old = sessionOf(sessions, rec);
      if (old && !old.exited)
        throw refused(`agent ${rec.id} is running (${old.name})`, [
          `Attach: ${d.cli} sessions attach ${old.name}`,
        ]);
      const no = resumeWhereRefusal(
        d,
        rt,
        rec,
        sessions.filter((s) => !s.exited).map((s) => s.pid),
      );
      if (no) throw refused(no.message, [], no.status);
      const { input, at, permission } = await resumeLaunchAt(
        d,
        cfg,
        rec,
        persona,
        rt,
        det.path,
        grants,
      );
      const token = rec.resumeToken;
      const onDisk =
        rt.conversationExists && token
          ? rt.conversationExists(token, d.env)
          : undefined;
      const known =
        onDisk === undefined
          ? launchedFromHandoff(rec) ||
            Boolean(rec.launched) ||
            !old ||
            Boolean(old.prompted)
          : onDisk ||
            (Boolean(old?.prompted) && !rec.trustAsked && !rec.trustDeclined);
      const handoff = rt.firstPrompt ? newestHandoff(input.filesDir) : null;
      let usedHandoff: string | undefined;
      const launchAs = (asFresh: boolean, newId = false) => {
        const { resumeToken: _same, ...withoutId } = at;
        const fresh = {
          ...(newId ? withoutId : at),
          ...(handoff
            ? {
                firstPrompt: resumeHandoffPrompt(
                  handoff.text,
                  new Date(),
                  personTimeZone(),
                ),
              }
            : {}),
        };
        const out = launchOrThrow<
          (Omit<LaunchOutput, "resumeToken"> & { resumeToken?: string }) | null
        >(() => (asFresh ? rt.launch(fresh) : rt.resume!(at)));
        if (!out) throw refused(`agent ${rec.id} has nothing to resume`);
        usedHandoff = asFresh && handoff ? handoff.file : undefined;
        writeRuntimeFiles(input.filesDir, out.files);
        launchRotation(
          input.filesDir,
          newId ? (out.resumeToken ?? token) : token,
          launchAfter(rt, input),
        );
        if (opts.countAgain && !asFresh) countAgain(input.filesDir);
        const sized = measureInstructions(d, rt, {
          cwd: rec.cwd,
          filesDir: input.filesDir,
          model: rec.model,
          version: rec.version,
        });
        return sized.length
          ? { ...out, warnings: [...(out.warnings ?? []), ...sized] }
          : out;
      };
      const { session: _s, startedAt: _t, resumedAt: _r, ...base } = rec;
      const run = async (
        asFresh: boolean,
        prior: SessionInfo | undefined,
        newId = false,
      ) => {
        const out = launchAs(asFresh, newId);
        const {
          rec: next,
          info,
          signInWarning,
          sandboxWarning,
          signingWarning,
        } = await startSession(
          d,
          c,
          {
            rec: {
              ...base,
              ...(rec.personaPin || persona.origin === "hub"
                ? recordedPersonaFields(persona)
                : {}),
              ...(permission ? { permission } : {}),
              ...subagentsField(rt, persona, cfg),
              skillPackDirs: (input.skillPacks ?? []).map((x) => x.dir),
              cwd: rec.cwd,
              peerName: at.sessionLabel,
              ...(token ? { launched: true } : {}),
              ...(newId && out.resumeToken
                ? { resumeToken: out.resumeToken }
                : {}),
            },
            argv: out.argv,
            env: out.env,
            passthrough: rt.envPassthrough,
            launchEnv: rt.launchEnv,
            tokenEnv: rt.signInTokenEnv,
            grants,
            ...binDirOf(det),
            existing: true,
          },
          prior,
          asFresh ? {} : { resumedAt: new Date().toISOString() },
        );
        const early = await exitedAtOnce(d, c, info);
        return {
          out,
          next,
          info,
          early,
          signInWarning,
          sandboxWarning,
          signingWarning,
        };
      };
      let fresh = !known && Boolean(token);
      let newConversation = false;
      let r = await run(fresh, old);
      const said = r.early?.said ?? "";
      const other = fresh
        ? rt.launchFailures?.idInUse?.test(said)
        : rt.launchFailures?.noConversation?.test(said);
      if (r.early && other && token) {
        const first = r;
        fresh = !fresh;
        revokeAgentTokens(d.stateDir(), rec.id);
        r = await run(
          fresh,
          (await c.list()).find((x) => x.ref.id === first.info.ref.id),
        );
        if (r.early && onDisk === false) {
          const second = r;
          fresh = true;
          revokeAgentTokens(d.stateDir(), rec.id);
          r = await run(
            true,
            (await c.list()).find((x) => x.ref.id === second.info.ref.id),
            true,
          );
          if (!r.early) newConversation = true;
        }
        if (r.early)
          throw new AgentError(
            `agent ${rec.id}: conversation ${token} could not be continued or started (${rt.id} exited at once both ways: ${[...first.early!.tail, ...r.early.tail].slice(-4).join(" / ") || "no output"})`,
            {
              status: 502,
              code: "resume_failed",
              hints: [
                `Start fresh: ${d.cli} agents start -w ${rec.workspace} --persona ${rec.persona} --id ${rec.id} (a new conversation)`,
              ],
            },
          );
      }
      const from = fresh && !r.early ? usedHandoff : undefined;
      if (from && from === handoffFile(input.filesDir))
        try {
          archiveHandoff(
            input.filesDir,
            `${new Date().toISOString().replace(/[:.]/g, "-")}-${token ?? "conversation"}`,
          );
        } catch {
          /* empty */
        }
      return {
        rec: r.next,
        info: r.info,
        warnings: [
          ...(r.out.warnings ?? []),
          ...(r.signInWarning ? [r.signInWarning] : []),
          ...(r.sandboxWarning ? [r.sandboxWarning] : []),
          ...(r.signingWarning ? [r.signingWarning] : []),
        ],
        early: r.early,
        fresh,
        ...(from ? { fromHandoff: from } : {}),
        ...(newConversation ? { newConversation: true } : {}),
      };
    });
  });
}

export const PERSONA_BUSY = "busy";

export interface PersonaRequest {
  persona: string;
  model?: string;
  version?: string;
  when?: "now" | "after-turn";
  skillsOff?: string[];
  by?: string;
}

export interface PersonaChanged extends Resumed {
  from: string;
}

export const FRESH_NOTE =
  "nothing to resume yet; started fresh (same conversation id, folder and scope)";

export function freshNote(s: {
  fromHandoff?: string;
  newConversation?: boolean;
}): string {
  const where = s.newConversation
    ? "started fresh in a new conversation (its runtime refused the old id)"
    : "started fresh (same conversation id, folder and scope)";
  return s.fromHandoff
    ? `its conversation was never written; ${where}, with its last handoff as the first prompt`
    : s.newConversation
      ? `nothing to resume yet; ${where}`
      : FRESH_NOTE;
}

export const TURN_POLL_MS = 1_000;

export async function agentTurnBusy(
  d: AgentsResolved,
  rec: AgentRecord,
  live?: SessionInfo | null,
): Promise<boolean | null> {
  const s =
    live !== undefined
      ? live
      : await withClient(d, async (c) => {
          const x = sessionOf(await c.list(), rec);
          return x && !x.exited ? x : null;
        });
  if (s === null) return false;
  const rt = getRuntime(rec.runtime);
  if (!rt?.turnBusy || !rec.resumeToken) return null;
  let readMaxBytes: number | undefined;
  try {
    readMaxBytes = d.agentsConfig().turnReadMaxBytes;
  } catch {
    /* empty */
  }
  return rt.turnBusy(rec.resumeToken, d.env, {
    readMaxBytes,
    since: liveSince(s, rec),
  });
}

export async function agentBusy(
  d: AgentsResolved,
  rec: AgentRecord,
): Promise<boolean | null> {
  const live = await withClient(d, async (c) => {
    const s = sessionOf(await c.list(), rec);
    return s && !s.exited ? s : null;
  });
  if (live === null) return false;
  const busy = await agentTurnBusy(d, rec, live);
  if (busy !== false) return busy;
  return (await agentJob(d, rec, live.pid)) !== null;
}

async function stillBusyWhy(
  d: AgentsResolved,
  rec: AgentRecord,
  where: string,
  waitedMs: number,
  outcome: string,
): Promise<AgentError> {
  const min = Math.round(waitedMs / 60_000);
  if ((await agentTurnBusy(d, rec).catch(() => null)) === false) {
    const job = await agentJob(d, rec).catch(() => null);
    if (job)
      return stillBusy(
        `${where}: agent ${rec.id}: a background job it started is still running (${job.minutes} min) after a wait of ${min} min; ${outcome}`,
      );
  }
  return stillBusy(
    `${where}: agent ${rec.id} was still working after ${min} min; ${outcome}`,
  );
}

export function liveSince(
  s: SessionInfo,
  rec: AgentRecord,
): number | undefined {
  for (const t of [s.startedAt, rec.resumedAt, rec.startedAt]) {
    const ms = t ? Date.parse(t) : Number.NaN;
    if (Number.isFinite(ms)) return ms;
  }
  return undefined;
}

export async function agentJob(
  d: AgentsResolved,
  rec: AgentRecord,
  pid?: number | null,
): Promise<{ minutes: number } | null> {
  const rt = getRuntime(rec.runtime);
  if (!rt?.jobPattern) return null;
  const root =
    pid ??
    (await withClient(d, async (c) => {
      const s = sessionOf(await c.list(), rec);
      return s && !s.exited ? s.pid : null;
    }));
  if (root === null || root === undefined) return null;
  const jobs = jobsUnder(root, rt.jobPattern, d.processes());
  if (!jobs.length) return null;
  const secs = Math.max(...jobs.map((j) => j.secs ?? 0));
  return { minutes: Math.round(secs / 60) };
}

export async function agentJobDetail(
  d: AgentsResolved,
  rec: AgentRecord,
  pid?: number | null,
): Promise<{ minutes: number; command: string } | null> {
  const rt = getRuntime(rec.runtime);
  if (!rt?.jobPattern) return null;
  const root =
    pid ??
    (await withClient(d, async (c) => {
      const s = sessionOf(await c.list(), rec);
      return s && !s.exited ? s.pid : null;
    }));
  if (root === null || root === undefined) return null;
  const jobs = jobsUnder(root, rt.jobPattern, d.processes());
  if (!jobs.length) return null;
  const top = jobs.reduce((a, b) => ((b.secs ?? 0) > (a.secs ?? 0) ? b : a));
  return {
    minutes: Math.round((top.secs ?? 0) / 60),
    command: jobCommandOf(top.command),
  };
}

export async function askAboutJob(
  d: AgentsResolved,
  id: string,
  ws: string | undefined,
): Promise<void> {
  const rec = agentRecord(d, id, ws);
  const job = await agentJob(d, rec);
  if (job)
    throw new AgentError(
      `agent ${rec.id}: a background job it started is still running (${job.minutes} min). Restart anyway? That ends the job (--now).`,
      { status: 409, code: "job_running", job },
    );
}

async function jobStopsWait(
  d: AgentsResolved,
  rec: AgentRecord,
): Promise<void> {
  if ((await agentTurnBusy(d, rec).catch(() => null)) !== false) return;
  const job = await agentJobDetail(d, rec).catch(() => null);
  if (job)
    throw new AgentError(
      `agent ${rec.id}: its turn ended, but a background job it started is still running (${job.command}, ${job.minutes} min). Restart now ends the job.`,
      { status: 409, code: "job_running", job },
    );
}

export function restartWaitOf(d: AgentsResolved): number {
  try {
    return d.agentsConfig().restartWaitMs;
  } catch {
    return RESTART_WAIT_MINUTES_DEFAULT * 60_000;
  }
}

export function rotationWaitOf(d: AgentsResolved): number {
  try {
    return (
      d.agentsConfig().rotationWaitMs ?? ROTATION_WAIT_MINUTES_DEFAULT * 60_000
    );
  } catch {
    return ROTATION_WAIT_MINUTES_DEFAULT * 60_000;
  }
}

export async function leftRunningOf(
  d: AgentsResolved,
  rec: AgentRecord,
  s: SessionInfo,
): Promise<LeftRunning[]> {
  const rt = getRuntime(rec.runtime);
  const out: LeftRunning[] = [];
  const since = liveSince(s, rec);
  try {
    for (const h of rt?.helpers?.(rec, {
      env: d.env,
      settings: helperSettings(d),
      agentLive: true,
      ...(since !== undefined ? { liveSince: since } : {}),
    }) ?? [])
      if (!h.earlier && (h.status === "running" || h.status === "idle"))
        out.push({
          kind: "helper",
          id: h.id,
          what: h.description ?? h.workflow?.label ?? h.type ?? "",
          ...(h.branch ? { branch: h.branch } : {}),
        });
  } catch {
    /* empty */
  }
  try {
    if (rt?.jobPattern && s.pid)
      for (const j of jobsUnder(s.pid, rt.jobPattern, d.processes()))
        out.push({
          kind: "job",
          id: String(j.pid),
          what: `a background shell, running ${Math.round((j.secs ?? 0) / 60)} min`,
        });
  } catch {
    /* empty */
  }
  return out;
}

function lockWaitOf(d: AgentsResolved): number {
  try {
    return d.agentsConfig().lockWaitMs ?? LOCK_WAIT_MINUTES_DEFAULT * 60_000;
  } catch {
    return LOCK_WAIT_MINUTES_DEFAULT * 60_000;
  }
}

export async function lockAgent<T>(
  d: AgentsResolved,
  id: string,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await withAgentLock(d.stateDir(), id, fn, {
      waitMs: lockWaitOf(d),
    });
  } catch (e) {
    if (e instanceof AgentLockBusy)
      throw new AgentError(e.message, { status: 409, code: "still_busy" });
    throw e;
  }
}

export function personaChangeRefusal(rec: AgentRecord): string | null {
  const rt = getRuntime(rec.runtime);
  if (!rt?.resume)
    return `${rt?.label ?? rec.runtime} can't continue a conversation, so it can't change persona`;
  return resumeRefusal(rec);
}

const sameSkills = (a: string[] = [], b: string[] = []) =>
  a.length === b.length && a.every((x) => b.includes(x));

const skillsOffChanges = (
  stateDir: string,
  rec: AgentRecord,
  req: PersonaRequest,
) =>
  req.skillsOff !== undefined &&
  !sameSkills(hubSkillsOffIn(stateDir)(rec.skillsOff ?? []), req.skillsOff);

export async function changePersona(
  d: AgentsResolved,
  id: string,
  ws: string | undefined,
  req: PersonaRequest,
  opts: { pollMs?: number; maxMs?: number } = {},
): Promise<PersonaChanged> {
  const where = "agents persona";
  const rec = agentRecord(d, id, ws);
  const all = personas(d, rec.workspace);
  if (!all.get(req.persona))
    throw usage(
      `${where}: no persona "${req.persona}" (personas: ${[...all.keys()].sort().join(", ")})`,
    );
  if (
    req.persona === rec.persona &&
    req.model === undefined &&
    !skillsOffChanges(d.stateDir(), rec, req)
  )
    throw usage(`${where}: agent ${rec.id} is already ${rec.persona}`);
  const why = personaChangeRefusal(rec);
  if (why) throw refused(why, [], 422);
  let busy = await agentBusy(d, rec);
  if (busy !== false && req.when === undefined)
    throw new AgentError(
      busy
        ? `agent ${rec.id} is working. Change after this turn, or stop it now?`
        : `agent ${rec.id} is running and Den can't tell whether it is mid-turn. Change after this turn, or stop it now?`,
      {
        status: 409,
        code: PERSONA_BUSY,
        hints: [
          `After this turn: ${d.cli} agents persona ${rec.id} ${req.persona} --after-turn`,
          `Stop it now: ${d.cli} agents persona ${rec.id} ${req.persona} --now`,
        ],
      },
    );
  if (req.when !== "after-turn") return switchPersona(d, rec, req, where);
  const waitMs =
    opts.maxMs ?? (busy === null ? handoffQueueMsOf(d) : restartWaitOf(d));
  writeRecord(d.stateDir(), {
    ...rec,
    pendingPersona: {
      to: req.persona,
      since: new Date().toISOString(),
      ...(req.by ? { by: req.by } : {}),
    },
  });
  try {
    const deadline = Date.now() + waitMs;
    while (busy !== false) {
      if (Date.now() >= deadline) {
        if (busy === null) tellTurnWaitExpired(d, rec, "persona change");
        const r = agentRecord(d, id, ws);
        throw await stillBusyWhy(d, r, where, waitMs, "nothing changed");
      }
      await new Promise((r) => setTimeout(r, opts.pollMs ?? TURN_POLL_MS));
      busy = await agentBusy(d, agentRecord(d, id, ws));
    }
    return await switchPersona(d, rec, req, where);
  } catch (e) {
    clearPendingPersona(d, rec.id);
    throw e;
  }
}

export async function restartAgent(
  d: AgentsResolved,
  id: string,
  ws: string | undefined,
  when: "now" | "after-turn" = "after-turn",
  opts: {
    pollMs?: number;
    maxMs?: number;
    askIfJob?: boolean;
    jobStops?: boolean;
    alsoBusy?: () => Promise<boolean>;
    slot?: () => Promise<() => void>;
  } = {},
): Promise<Resumed> {
  const where = "agents restart";
  const asked = Date.now();
  const rec = agentRecord(d, id, ws);
  const why = personaChangeRefusal(rec);
  if (why)
    throw refused(
      why.replace("change persona", "restart and keep its conversation"),
      [],
      422,
    );
  const seen = await withClient(d, async (c) => {
    const s = sessionOf(await c.list(), rec);
    return s && !s.exited ? s : undefined;
  });
  let busy = await agentBusy(d, rec);
  if (busy === null && when === "after-turn")
    throw refused(
      `${where}: Den can't tell when agent ${rec.id}'s turn ends; restart it now instead (--now)`,
    );
  if (when === "after-turn" && opts.askIfJob)
    await askAboutJob(d, rec.id, rec.workspace);
  if (when === "after-turn") {
    const deadline = Date.now() + (opts.maxMs ?? restartWaitOf(d));
    while (busy || (await opts.alsoBusy?.())) {
      if (Date.now() >= deadline)
        throw await stillBusyWhy(
          d,
          agentRecord(d, id, ws),
          where,
          opts.maxMs ?? restartWaitOf(d),
          "not restarted",
        );
      if (opts.jobStops) await jobStopsWait(d, agentRecord(d, id, ws));
      await new Promise((r) => setTimeout(r, opts.pollMs ?? TURN_POLL_MS));
      busy = await agentBusy(d, agentRecord(d, id, ws));
    }
  }
  const release = opts.slot ? await opts.slot() : undefined;
  try {
    return await lockAgent(d, rec.id, async () => {
      const cur = agentRecord(d, rec.id, rec.workspace);
      const now = await withClient(d, async (c) =>
        sessionOf(await c.list(), cur),
      );
      const live = now && !now.exited ? now : undefined;
      if (
        live &&
        live.ref.id !== seen?.ref.id &&
        Date.parse(live.startedAt) >= asked - 1_000
      )
        return alreadyRestarted(cur, live);
      if (seen) {
        if (!live)
          throw refused(
            `${where}: agent ${rec.id} stopped while this restart waited; not restarted`,
            [`Resume it: ${d.cli} agents resume ${rec.id}`],
          );
      }
      await resumable(d, cur);
      let stopped: Stopped;
      try {
        stopped = await stopAgent(d, rec.id, rec.workspace, {
          swap: true,
          ...(seen ? { only: seen.ref.id } : {}),
        });
      } catch (e) {
        if (!(seen && e instanceof HostError && e.code === "not-found"))
          throw e;
        const cur = agentRecord(d, rec.id, rec.workspace);
        const now = await withClient(d, async (c) =>
          sessionOf(await c.list(), cur),
        );
        if (
          !now ||
          now.exited ||
          now.ref.id === seen.ref.id ||
          Date.parse(now.startedAt) < asked - 1_000
        )
          throw e;
        return alreadyRestarted(cur, now);
      }
      if (stopped.stillStopping && stopped.session) {
        const mins = Math.round(restartWaitOf(d) / 60_000);
        if (
          !(await sessionEnded(d, stopped.session.ref.id, restartWaitOf(d)))
        ) {
          const why = `still stopping after ${mins} min`;
          notBackAfterRestart(d, rec.id, rec.workspace, why);
          throw refused(`${where}: agent ${rec.id} is ${why}; not resumed`, [
            `Resume it: ${d.cli} agents resume ${rec.id}`,
          ]);
        }
      }
      let out: Resumed;
      try {
        out =
          (await relaunchIfReady(d, rec.id, rec.workspace)) ??
          (await resumeAgent(d, rec.id, rec.workspace));
      } catch (e) {
        if (stopped.session)
          notBackAfterRestart(d, rec.id, rec.workspace, (e as Error).message);
        else restoreStopped(d, rec.id, rec.workspace, cur);
        throw e;
      }
      if (out.early && stopped.session)
        notBackAfterRestart(
          d,
          rec.id,
          rec.workspace,
          `exited at once${out.early.exitCode === undefined ? "" : ` (code ${out.early.exitCode})`}`,
        );
      return out;
    });
  } finally {
    release?.();
  }
}

async function sessionEnded(
  d: AgentsResolved,
  ref: string,
  maxMs: number,
): Promise<boolean> {
  const deadline = Date.now() + maxMs;
  return withClient(d, async (c) => {
    for (;;) {
      const s = (await c.list()).find((x) => x.ref.id === ref);
      if (!s || s.exited) return true;
      if (Date.now() >= deadline) return false;
      await new Promise((r) => setTimeout(r, EXIT_POLL_MS));
    }
  });
}

export function notBackAfterRestart(
  d: AgentsResolved,
  id: string,
  ws: string,
  why: string,
  o: { relaunchTried?: boolean } = {},
): void {
  const rec = readRecord(d.stateDir(), id);
  if (!rec) return;
  const { stoppedAt: _s, swapping: _w, ...rest } = rec;
  writeRecord(d.stateDir(), {
    ...rest,
    restartFailed: {
      at: new Date().toISOString(),
      why,
      ...(o.relaunchTried ? { relaunchTried: true } : {}),
    },
  });
  auditConfig(
    {
      verb: "agents",
      detail: `restart ${id} in ${ws}: stopped, not back; marked interrupted`,
      outcome: "refused",
      reason: why,
    },
    d.stateDir(),
  );
  const name = rec.displayName || rec.persona || id;
  try {
    new NotificationStore(d.stateDir()).add({
      kind: "waiting",
      subject: `agent:${id}`,
      scope: `workspace/${ws}`,
      text: `${name} didn't come back after a restart: ${why}`,
      msg: { key: "bell.m.restartFailed", vars: { name, why } },
      link: `/agents?ws=${encodeURIComponent(ws)}`,
    });
  } catch {
    /* empty */
  }
}

function restoreStopped(
  d: AgentsResolved,
  id: string,
  ws: string,
  { stoppedAt, swapping }: AgentRecord,
): void {
  const rec = readRecord(d.stateDir(), id);
  if (!rec || rec.workspace !== ws) return;
  const { stoppedAt: _s, swapping: _w, ...rest } = rec;
  writeRecord(
    d.stateDir(),
    stoppedAt ? { ...rest, stoppedAt, ...(swapping && { swapping }) } : rest,
  );
}

function alreadyRestarted(rec: AgentRecord, live: SessionInfo): Resumed {
  return {
    rec,
    info: live,
    warnings: [],
    early: null,
    fresh: false,
    already: { at: live.startedAt, note: alreadyRestartedNote(live.startedAt) },
  };
}

export interface Moved {
  rec: AgentRecord;
  from: string;
  resumed?: Resumed;
}

function rehomeAsks(
  d: AgentsResolved,
  id: string,
  from: string,
  to: string,
): void {
  try {
    new NotificationStore(d.stateDir()).rehome(id, from, to, {
      from: agentPagePath(from, id),
      to: agentPagePath(to, id),
    });
  } catch {
    return;
  }
}

export async function moveAgent(
  d: AgentsResolved,
  id: string,
  from: string | undefined,
  to: string,
  when: "now" | "after-turn" = "after-turn",
  opts: { pollMs?: number; maxMs?: number } = {},
): Promise<Moved> {
  const where = "agents move";
  const rec = agentRecord(d, id, from);
  if (rec.workspace === to)
    throw usage(`${where}: agent ${rec.id} is already in ${to}`);
  if (isServerScope(to) || isServerScope(rec.workspace))
    throw usage(`${where}: Den's own agents stay in its own scope`);
  if (!d.workspaceExists(to))
    throw refused(`${where}: there is no project "${to}"`, [], 404);
  const live = await withClient(d, async (c) => {
    const s = sessionOf(await c.list(), rec);
    return Boolean(s && !s.exited);
  });
  const moveRecord = (cur: AgentRecord): AgentRecord => {
    const next: AgentRecord = {
      ...cur,
      workspace: to,
      sessionName: sessionName(d.dist, to, cur.id),
      project: to,
    };
    delete next.peerName;
    if (next.repo && !workspaceRepoFolders(d, to).has(next.repo)) {
      delete next.repo;
      delete next.subpath;
    }
    writeRecord(d.stateDir(), next);
    return next;
  };
  if (!live) {
    const moved = moveRecord(rec);
    rehomeAsks(d, rec.id, rec.workspace, to);
    return { rec: moved, from: rec.workspace };
  }
  const why = personaChangeRefusal(rec);
  if (why)
    throw refused(
      why.replace(
        "change persona",
        "move while it runs; stop it first, then move it",
      ),
      [],
      422,
    );
  let busy = await agentBusy(d, rec);
  if (busy === null && when === "after-turn")
    throw refused(
      `${where}: Den can't tell when agent ${rec.id}'s turn ends; move it now instead (--now)`,
    );
  if (when === "after-turn") {
    const deadline = Date.now() + (opts.maxMs ?? restartWaitOf(d));
    while (busy) {
      if (Date.now() >= deadline)
        throw await stillBusyWhy(
          d,
          agentRecord(d, id, rec.workspace),
          where,
          opts.maxMs ?? restartWaitOf(d),
          "not moved",
        );
      await new Promise((r) => setTimeout(r, opts.pollMs ?? TURN_POLL_MS));
      busy = await agentBusy(d, agentRecord(d, id, rec.workspace));
    }
  }
  return lockAgent(d, rec.id, async () => {
    const there = { ...agentRecord(d, rec.id, rec.workspace), workspace: to };
    await resumable(d, there);
    const stopped = await stopAgent(d, rec.id, rec.workspace, { swap: true });
    if (stopped.stillStopping)
      throw refused(
        `${where}: agent ${rec.id} is still stopping; try again in a moment`,
      );
    moveRecord(agentRecord(d, rec.id, rec.workspace));
    rehomeAsks(d, rec.id, rec.workspace, to);
    const resumed = await resumeAgent(d, rec.id, to);
    return { rec: resumed.rec, from: rec.workspace, resumed };
  });
}

function clearPendingPersona(d: AgentsResolved, id: string): void {
  const cur = readRecord(d.stateDir(), id);
  if (!cur?.pendingPersona) return;
  const { pendingPersona: _pp, ...rest } = cur;
  writeRecord(d.stateDir(), rest);
}

export function cancelStalePersonaChanges(d: AgentsResolved): {
  id: string;
  workspace: string;
  from: string;
  to: string;
  by?: string;
}[] {
  const out: ReturnType<typeof cancelStalePersonaChanges> = [];
  for (const rec of listRecords(d.stateDir())) {
    const p = rec.pendingPersona;
    if (!p) continue;
    clearPendingPersona(d, rec.id);
    out.push({
      id: rec.id,
      workspace: rec.workspace,
      from: rec.persona,
      to: p.to,
      ...(p.by ? { by: p.by } : {}),
    });
  }
  return out;
}

async function switchPersona(
  d: AgentsResolved,
  rec: AgentRecord,
  req: PersonaRequest,
  where: string,
): Promise<PersonaChanged> {
  await notQuarantined(d, rec.runtime, rec.workspace);
  const stopped = await stopAgent(d, rec.id, rec.workspace, { swap: true });
  if (stopped.stillStopping)
    throw refused(
      `${where}: agent ${rec.id} is still stopping; try again in a moment`,
    );
  const {
    permission: _p,
    allow: _a,
    overrides: _o,
    pendingPersona: _pp,
    personaHash: _ph,
    personaPin: _pin,
    skillsOff: _so,
    personaHubTag: _tag,
    ...base
  } = stopped.rec;
  const skillsOff = req.skillsOff ?? _so;
  const to = personas(d, rec.workspace).get(req.persona);
  const keptOverrides = (rec.overrides ?? []).filter(
    (o) => o === "runtime" || o === "model" || o === "version",
  );
  const next: AgentRecord = {
    ...base,
    persona: req.persona,
    ...(skillsOff?.length ? { skillsOff } : {}),
    ...(to ? recordedPersonaFields(to) : {}),
    ...(req.model !== undefined
      ? { model: req.model, version: req.version ?? "latest" }
      : {}),
    ...(keptOverrides.length || req.model !== undefined
      ? {
          overrides: [
            ...new Set([
              ...keptOverrides,
              ...(req.model !== undefined ? (["model"] as const) : []),
            ]),
          ],
        }
      : {}),
    personaChanges: [
      ...(rec.personaChanges ?? []),
      {
        from: rec.persona,
        to: req.persona,
        at: new Date().toISOString(),
        ...(req.by ? { by: req.by } : {}),
      },
    ],
  };
  writeRecord(d.stateDir(), next);
  const r = await resumeAgent(d, rec.id, rec.workspace);
  return { ...r, from: rec.persona };
}

export async function startFresh(
  d: AgentsResolved,
  id: string,
  ws?: string,
  o: { withAsks?: boolean } = {},
): Promise<Started> {
  const rec = agentRecord(d, id, ws);
  const note = o.withAsks ? openAsksNote(d.stateDir(), rec.id).trim() : "";
  return startAgent(
    d,
    {
      workspace: rec.workspace,
      persona: rec.persona,
      runtime: rec.runtime,
      ...keptChoices(rec),
      id: rec.id,
    },
    note ? { firstPrompt: note } : {},
  );
}

export function keptChoices(rec: AgentRecord): Partial<StartRequest> {
  return {
    ...(rec.model ? { model: rec.model } : {}),
    ...(rec.version ? { version: rec.version } : {}),
    ...(rec.permission && rec.overrides?.includes("permission")
      ? { permission: rec.permission }
      : {}),
    ...(rec.allow ? { allow: [...rec.allow] } : {}),
    ...(rec.skillsOff ? { skillsOff: rec.skillsOff } : {}),
  };
}
