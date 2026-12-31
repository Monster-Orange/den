import { type AgentsResolved, refused, usage } from "./deps-cli.js";
import { sendNotice } from "../outbox/notice-send.js";
import { dropDeadTyped } from "./typed-box-cli.js";
import { type sendFirstInstruction, takeBackUnsent } from "./input-cli.js";
import { draftPending } from "../shared/agents/draft-input.js";
import type { SessionInfo } from "../sessions/types.js";
import {
  busyAgentHolds,
  hostSessions,
  type Relaunched,
  relaunchAgent,
  undoUnbegunRelaunch,
} from "./relaunch-cli.js";
import {
  clearQueuedHandoff,
  handoffQueueMsOf,
  tellTurnWaitExpired,
  queueHandoff,
  queuedHandoff,
  readQueuedHandoff,
} from "./handoff-queue.js";
import { policyResolver, rotationOf, listPersonas } from "./personas-cli.js";
import {
  listRecords,
  agentFilesDir,
  type AgentRecord,
  writeRecord,
} from "../shared/agents/records.js";
import { sessionOf } from "./start-cli.js";
import {
  notBackAfterRestart,
  agentTurnBusy,
  leftRunningOf,
  rotationWaitOf,
  resumeAgent,
  type Resumed,
  lockAgent,
} from "./lifecycle-cli.js";
import {
  readRotation,
  writeRotation,
  syncAfter,
  rotationInfo,
  clearWaiting,
  noteWaiting,
  noteLeftRunning,
  readHandoff,
  noteFellBack,
  rotationInstruction,
  noteAsked,
  noteLeftAsked,
  keepConversation,
  markDue,
  standingTriggerDue,
  type RotationPolicy,
} from "../shared/agents/rotation.js";
import { agentRecord } from "./import-create-cli.js";
import {
  setRotateValue,
  ROTATE_DEFAULTS,
  type OrgRotate,
  type RotateValues,
  type RotateFile,
  readRotateFile,
  OVERRIDE_SCOPES,
  type OverrideScope,
} from "../shared/agents/rotate-settings.js";
import { autoRelaunchHeld, noteStartSize } from "./rotation-guard.js";
import { UNASKED_EXIT_WINDOW_MINUTES_DEFAULT } from "../shared/den-config.js";
import { auditConfig } from "../logs-audit/config-audit.js";
import { NotificationStore } from "../notifications/notifications.js";
import { agentRows } from "./rows-cli.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import { endedOnNo } from "./trust-answer.js";
import {
  refreshHubStanding,
  type GroupsAnswer,
} from "../shared/agents/standing.js";
import { endFinishedWorker, type PrLookups } from "./worker-end.js";

export const ROTATION_TICK_MS = 15_000;
export const ROTATION_ASK_GAP_MS = 120_000;
export const ROTATION_MAX_ASKS = 2;

export type RotationEvent =
  | { kind: "asked"; agent: string; workspace: string; asked: number }
  | { kind: "waiting"; agent: string; workspace: string; running: number }
  | { kind: "ended"; agent: string; workspace: string }
  | { kind: "fell-back"; agent: string; workspace: string }
  | {
      kind: "relaunched";
      agent: string;
      workspace: string;
      why: string;
      old?: string;
    }
  | { kind: "failed"; agent: string; workspace: string; why: string };

function tellRelaunched(d: AgentsResolved, rec: AgentRecord): void {
  const name = rec.displayName || rec.persona || rec.id;
  try {
    new NotificationStore(d.stateDir()).add({
      kind: "finished",
      subject: `agent:${rec.id}`,
      scope: `workspace/${rec.workspace}`,
      text: `${name} saved its handoff and Den relaunched it.`,
      msg: { key: "bell.m.handoffRelaunched", vars: { name } },
      link: `/agents?project=${encodeURIComponent(rec.workspace)}`,
    });
  } catch {
    return;
  }
}

const heldByGap = (
  d: AgentsResolved,
  rec: AgentRecord,
  pol: RotationPolicy,
  now: Date,
): boolean =>
  autoRelaunchHeld(
    d.stateDir(),
    rec,
    pol.relaunchGapMinutes ?? ROTATE_DEFAULTS.relaunch_gap_minutes,
    now,
  );

function resumeBaseOf(
  files: string,
  tokens: number,
  started: number | null | undefined,
): number | undefined {
  const s = readRotation(files);
  if (!s?.resumedByPerson || tokens <= 0) return started ?? undefined;
  const base = Math.min(s.resumeBase ?? tokens, tokens);
  if (base !== s.resumeBase) writeRotation(files, { ...s, resumeBase: base });
  return base;
}

function markStandingTrigger(
  d: AgentsResolved,
  rec: AgentRecord,
  pol: RotationPolicy,
  sessionStartedAt: string,
  now: Date,
): void {
  const afterContextTokens = pol.afterContextTokens ?? 0;
  const dailyHour = pol.dailyHour ?? -1;
  if (afterContextTokens <= 0 && dailyHour < 0) return;
  const files = agentFilesDir(d.stateDir(), rec.id);
  const rt = afterContextTokens > 0 ? getRuntime(rec.runtime) : undefined;
  const tokens = rt?.contextTokens?.(rec, d.env) ?? 0;
  const startTokens = resumeBaseOf(
    files,
    tokens,
    rt?.startTokens?.(rec, d.env),
  );
  if (startTokens !== undefined)
    noteStartSize(d.stateDir(), rec, startTokens, afterContextTokens);
  const due = standingTriggerDue(readRotation(files), {
    tokens,
    startTokens,
    afterContextTokens,
    dailyHour,
    now,
    sessionStartedAt,
  });
  if (due) markDue(files, due, rec.resumeToken, now);
}

const RELAUNCH_OWED_TRIES = 3;

async function finishOwedRelaunch(
  d: AgentsResolved,
  rec: AgentRecord,
): Promise<RotationEvent | undefined> {
  const owed = agentRecord(d, rec.id, rec.workspace).relaunchOwed;
  if (!owed || rec.endedAt || !rotationOf(d, rec)?.ready) return;
  let r: Relaunched;
  try {
    r = await relaunchAgent(d, rec.id, rec.workspace, {
      ...(owed.auto ? { auto: true } : {}),
    });
  } catch (e) {
    const tries = (owed.tries ?? 0) + 1;
    if (tries >= RELAUNCH_OWED_TRIES)
      notBackAfterRestart(
        d,
        rec.id,
        rec.workspace,
        `relaunch from its handoff failed: ${(e as Error).message}`,
        { relaunchTried: true },
      );
    else {
      const now = agentRecord(d, rec.id, rec.workspace);
      if (now.relaunchOwed)
        writeRecord(d.stateDir(), {
          ...now,
          relaunchOwed: { ...now.relaunchOwed, tries },
        });
    }
    throw e;
  }
  return {
    kind: "relaunched",
    agent: rec.id,
    workspace: rec.workspace,
    why: r.why,
    ...(rec.resumeToken ? { old: rec.resumeToken } : {}),
  };
}

async function relaunchLostRestart(
  d: AgentsResolved,
  rec: AgentRecord,
  pol: RotationPolicy,
  now: Date,
): Promise<RotationEvent | undefined> {
  const failed = rec.restartFailed;
  if (!failed || failed.relaunchTried || rec.stoppedAt || rec.endedAt) return;
  const rot = rotationOf(d, rec);
  if (!rot?.ready || (rot.onDue !== "auto" && !rot.relaunchWanted)) return;
  if (!rot.relaunchWanted && heldByGap(d, rec, pol, now)) return;
  let r: Relaunched;
  try {
    r = await relaunchAgent(d, rec.id, rec.workspace, {
      ...(rot.onDue === "auto" ? { auto: true } : {}),
    });
  } catch (e) {
    notBackAfterRestart(
      d,
      rec.id,
      rec.workspace,
      `relaunch from its handoff failed: ${(e as Error).message}`,
      { relaunchTried: true },
    );
    throw e;
  }
  return {
    kind: "relaunched",
    agent: rec.id,
    workspace: rec.workspace,
    why: r.why,
    ...(rec.resumeToken ? { old: rec.resumeToken } : {}),
  };
}

export async function rotationTick(
  d: AgentsResolved,
  now: Date = new Date(),
  o: {
    askGapMs?: number;
    send?: typeof sendFirstInstruction;
    groups?: () => Promise<GroupsAnswer>;
    branchPr?: PrLookups["branchPr"];
    prState?: PrLookups["prState"];
    issueState?: PrLookups["issueState"];
    gateActors?: PrLookups["gateActors"];
    tell?: PrLookups["tell"];
  } = {},
): Promise<RotationEvent[]> {
  const events: RotationEvent[] = [];
  let sessions: SessionInfo[];
  try {
    sessions = await hostSessions(d);
  } catch {
    return events;
  }
  dropDeadTyped(
    d.stateDir(),
    new Set(sessions.filter((x) => !x.exited).map((x) => x.ref.id)),
  );
  await refreshHubStanding(d.stateDir(), () => d.hub(), o.groups);
  const policyOf = policyResolver(d);
  const gap = o.askGapMs ?? ROTATION_ASK_GAP_MS;
  const send = o.send ?? sendNotice;
  const records = listRecords(d.stateDir());
  const running = records.filter(
    (r) => !r.stoppedAt && r.session && !sessionOf(sessions, r)?.exited,
  );
  for (const rec of records) {
    const who = { agent: rec.id, workspace: rec.workspace };
    try {
      const s = rec.session ? sessionOf(sessions, rec) : undefined;
      const pol = policyOf(rec);
      if (!pol) continue;
      if (!s || s.exited) {
        const back =
          (await finishOwedRelaunch(d, rec)) ??
          (await relaunchLostRestart(d, rec, pol, now));
        if (back) events.push(back);
        continue;
      }
      if (rec.stoppedAt && !rec.relaunchOwed) continue;
      if (await endFinishedWorker(d, rec, s, pol, running, now, o)) {
        events.push({ kind: "ended", ...who });
        continue;
      }
      const files = agentFilesDir(d.stateDir(), rec.id);
      const st = readRotation(files);
      if (!st) continue;
      if (
        st.conversation &&
        rec.resumeToken &&
        st.conversation !== rec.resumeToken
      )
        continue;
      syncAfter(files, pol.afterCompactions);
      markStandingTrigger(d, rec, pol, s.startedAt, now);
      const rot = rotationInfo(d.stateDir(), rec, pol);
      if (!rot?.due) continue;
      const wanted = rot.relaunchWanted === true;
      const owed = rec.relaunchOwed !== undefined;
      if (!wanted && !owed && (pol.onDue !== "auto" || rot.fellBack)) continue;
      if (!wanted && !owed && heldByGap(d, rec, pol, now)) continue;
      if ((await agentTurnBusy(d, rec, s)) !== false) continue;
      const left = await leftRunningOf(d, rec, s);
      let mustAsk = false;
      if (!left.length) clearWaiting(files);
      else {
        const was = readRotation(files)?.waitingSince;
        const since = noteWaiting(files, now, left.length);
        if (now.getTime() - since < rotationWaitOf(d)) {
          if (!was)
            events.push({ kind: "waiting", ...who, running: left.length });
          continue;
        }
        mustAsk = noteLeftRunning(files, left);
      }
      if (readHandoff(files).status === "ok") {
        const r = await relaunchAgent(d, rec.id, rec.workspace, {
          auto: rec.relaunchOwed ? rec.relaunchOwed.auto === true : true,
        });
        events.push({
          kind: "relaunched",
          ...who,
          why: r.why,
          ...(rec.resumeToken ? { old: rec.resumeToken } : {}),
        });
        if (wanted) tellRelaunched(d, rec);
        continue;
      }
      if (!mustAsk) {
        const last = st.askedAt ? Date.parse(st.askedAt) : 0;
        if (now.getTime() - last < gap) continue;
        if (wanted) continue;
        if ((st.asked ?? 0) >= ROTATION_MAX_ASKS) {
          noteFellBack(files);
          events.push({ kind: "fell-back", ...who });
          continue;
        }
      }
      const text = rotationInstruction(files, rot.due, rot.compactions);
      if (
        await send(d, s.ref.id, rec.runtime, text, {
          quietMs: 500,
          maxMs: 5000,
        })
      ) {
        const n = noteAsked(files, now, wanted);
        if (mustAsk) noteLeftAsked(files);
        events.push({ kind: "asked", ...who, asked: n?.asked ?? 1 });
      }
    } catch (e) {
      events.push({ kind: "failed", ...who, why: (e as Error).message });
    }
  }
  return events;
}

export function setAgentResumeOnRestart(
  d: AgentsResolved,
  id: string,
  ws: string | undefined,
  value: boolean | null,
): AgentRecord {
  const rec = agentRecord(d, id, ws);
  const next = { ...rec };
  if (value === null) delete next.resumeOnRestart;
  else next.resumeOnRestart = value;
  writeRecord(d.stateDir(), next);
  return next;
}

export function keepAgentConversation(
  d: AgentsResolved,
  id: string,
  ws?: string,
  o: { never?: boolean } = {},
): AgentRecord {
  const rec = agentRecord(d, id, ws);
  if (!keepConversation(agentFilesDir(d.stateDir(), rec.id)))
    throw refused(`agent ${rec.id} has no rotation to reset`);
  if (o.never)
    setRotateValue(d.stateDir(), "agent", rec.id, "after_compactions", "never");
  return rec;
}

export async function askForHandoff(
  d: AgentsResolved,
  id: string,
  ws?: string,
  send: typeof sendFirstInstruction = sendNotice,
  o: { relaunch?: boolean; now?: boolean; fromQueue?: boolean } = {},
): Promise<
  AgentRecord & {
    resumed?: boolean;
    queued?: true;
    already?: true;
    relaunchAdded?: true;
  }
> {
  const rec = agentRecord(d, id, ws);
  const s = sessionOf(await hostSessions(d), rec);
  if (!s || s.exited) {
    const files = agentFilesDir(d.stateDir(), rec.id);
    if (!o.relaunch)
      throw refused(
        `agent ${rec.id} is not running: resume it to write its handoff`,
        [`Resume: ${d.cli} agents resume ${rec.id}`],
      );
    const r = await resumeAgent(d, rec.id, ws);
    noteAsked(files, new Date(), true);
    return { ...r.rec, resumed: true };
  }
  const later = () => {
    const q = o.fromQueue
      ? undefined
      : queueHandoff(d, rec, o.relaunch === true);
    return {
      ...rec,
      queued: true as const,
      ...(q?.already ? { already: true as const } : {}),
      ...(q?.relaunchAdded ? { relaunchAdded: true as const } : {}),
    };
  };
  const sid = s.ref.id;
  if (draftPending(sid)) return later();
  if (!o.now && (await agentTurnBusy(d, rec)) === true) return later();
  const rot = rotationOf(d, rec);
  const files = agentFilesDir(d.stateDir(), rec.id);
  const text = rotationInstruction(
    files,
    rot?.due ?? "compactions",
    rot?.compactions ?? readRotation(files)?.compactions ?? 0,
  );
  const sent = await send(d, sid, rec.runtime, text, {
    quietMs: 500,
    maxMs: 5000,
    held: () => draftPending(sid),
  });
  if (!sent) {
    await takeBackUnsent(d, sid, rec.runtime, text);
    return later();
  }
  noteAsked(files, new Date(), o.relaunch === true);
  return rec;
}

export type HandoffQueueEvent = {
  kind: "fired" | "expired" | "dropped" | "failed";
  agent: string;
  workspace: string;
  relaunch: boolean;
  why?: string;
};

export async function handoffQueueTick(
  d: AgentsResolved,
  now: Date = new Date(),
  o: { send?: typeof sendFirstInstruction } = {},
): Promise<HandoffQueueEvent[]> {
  const events: HandoffQueueEvent[] = [];
  for (const rec of listRecords(d.stateDir())) {
    const q = readQueuedHandoff(d, rec.id);
    if (!q) continue;
    const who = { agent: rec.id, workspace: rec.workspace };
    const ev = { ...who, relaunch: q.relaunch };
    try {
      if (!queuedHandoff(d, rec)) {
        clearQueuedHandoff(d, rec.id);
        events.push({ kind: "dropped", ...ev });
        continue;
      }
      if (now.getTime() - Date.parse(q.at) >= handoffQueueMsOf(d)) {
        clearQueuedHandoff(d, rec.id);
        tellTurnWaitExpired(d, rec, "handoff");
        events.push({ kind: "expired", ...ev });
        continue;
      }
      if ((await busyAgentHolds(d, [rec.id])).some((h) => !h.job)) continue;
      const r = await askForHandoff(d, rec.id, rec.workspace, o.send, {
        relaunch: q.relaunch,
        now: true,
        fromQueue: true,
      });
      if (r.queued) continue;
      clearQueuedHandoff(d, rec.id);
      events.push({ kind: "fired", ...ev });
    } catch (e) {
      events.push({ kind: "failed", ...ev, why: (e as Error).message });
    }
  }
  return events;
}

export async function resumeOrRelaunch(
  d: AgentsResolved,
  id: string,
  ws?: string,
  o: { bringBack?: boolean } = {},
): Promise<
  { kind: "resumed"; s: Resumed } | { kind: "relaunched"; s: Relaunched }
> {
  undoUnbegunRelaunch(d, agentRecord(d, id, ws), await hostSessions(d));
  const rec = agentRecord(d, id, ws);
  const rot = rotationOf(d, rec);
  if (o.bringBack && rot?.ready && (rot.onDue === "auto" || rot.relaunchWanted))
    return {
      kind: "relaunched",
      s: await relaunchAgent(d, id, ws, {
        ...(rot.onDue === "auto" ? { auto: true } : {}),
      }),
    };
  return {
    kind: "resumed",
    s: await resumeAgent(d, id, ws, { countAgain: !o.bringBack }),
  };
}

export type ExitEvent = {
  agent: string;
  workspace: string;
  code: number;
} & (
  | { kind: "recorded" }
  | { kind: "resumed" | "relaunched" }
  | { kind: "left"; why: string }
);

const EXIT_SEEN_MS = 5_000;

const exitFirstSeen = new Map<string, number>();

export function exitSeenAt(s: SessionInfo, now: Date): number {
  const t = s.exitedAt ? Date.parse(s.exitedAt) : NaN;
  if (Number.isFinite(t)) return t;
  const seen = exitFirstSeen.get(s.ref.id);
  if (seen !== undefined) return seen;
  exitFirstSeen.set(s.ref.id, now.getTime());
  return now.getTime();
}

function unaskedExitWindowOf(d: AgentsResolved): number {
  try {
    return d.agentsConfig().unaskedExitWindowMs;
  } catch {
    return UNASKED_EXIT_WINDOW_MINUTES_DEFAULT * 60_000;
  }
}

export async function exitTick(
  d: AgentsResolved,
  now: Date = new Date(),
): Promise<ExitEvent[]> {
  const out: ExitEvent[] = [];
  let sessions: SessionInfo[];
  try {
    sessions = await hostSessions(d);
  } catch {
    return out;
  }
  const byId = new Map(sessions.map((x) => [x.ref.id, x]));
  const windowMs = unaskedExitWindowOf(d);
  for (const rec of listRecords(d.stateDir())) {
    const s = rec.session ? byId.get(rec.session.id) : undefined;
    if (!s?.exited || s.exitCode === undefined) continue;
    if (rec.stoppedAt || rec.restartFailed) continue;
    if (rec.unaskedExit?.session === s.ref.id) continue;
    if (now.getTime() - exitSeenAt(s, now) < EXIT_SEEN_MS) continue;
    const e = await lockAgent(d, rec.id, () =>
      unaskedExit(d, s, now, windowMs),
    );
    if (e) out.push(e);
  }
  return out;
}

async function saidNo(
  d: AgentsResolved,
  rec: AgentRecord,
  s: SessionInfo,
): Promise<boolean> {
  const c = await d.connectExisting();
  try {
    return c ? await endedOnNo(c, rec, s, d.env) : false;
  } finally {
    c?.close();
  }
}

async function unaskedExit(
  d: AgentsResolved,
  s: SessionInfo,
  now: Date,
  windowMs: number,
): Promise<ExitEvent | undefined> {
  {
    const rec = listRecords(d.stateDir()).find(
      (r) => r.session?.id === s.ref.id,
    );
    if (!rec || rec.stoppedAt || rec.restartFailed) return undefined;
    if (rec.unaskedExit?.session === s.ref.id) return undefined;
    const code = s.exitCode ?? 0;
    if (rec.trustDeclined || (code !== 0 && rec.trustAsked)) return undefined;
    if (await saidNo(d, rec, s)) return undefined;
    const who = { agent: rec.id, workspace: rec.workspace, code };
    const prev = rec.unaskedExit;
    const at = now.toISOString();
    writeRecord(d.stateDir(), {
      ...rec,
      unaskedExit: { at, session: s.ref.id, code },
    });
    auditConfig(
      {
        verb: "agents",
        detail: `agent ${rec.id} in ${rec.workspace} ended without Den asking (exit ${code})`,
        ...(code === 0 ? {} : { outcome: "refused" as const }),
        ...(code === 0 ? {} : { reason: `exit ${code}` }),
      },
      d.stateDir(),
    );
    if (code === 0) {
      return { kind: "recorded", ...who };
    }
    const name = rec.displayName || rec.persona || rec.id;
    const tell = (kind: "waiting" | "finished", why: string) => {
      try {
        new NotificationStore(d.stateDir()).add({
          kind,
          subject: `agent:${rec.id}`,
          scope: `workspace/${rec.workspace}`,
          text: `${name} ended without Den asking (exit ${code}): ${why}`,
          msg: { key: "bell.m.unaskedExit", vars: { name, code, why } },
          link: `/agents?ws=${encodeURIComponent(rec.workspace)}`,
        });
      } catch {
        /* empty */
      }
    };
    const recent =
      prev !== undefined && now.getTime() - Date.parse(prev.at) < windowMs;
    if (windowMs <= 0 || recent) {
      const why = recent
        ? "it ended again soon after Den brought it back, so it is left down"
        : "bringing it back is off";
      tell("waiting", why);
      return { kind: "left", ...who, why };
    }
    try {
      const r = await resumeOrRelaunch(d, rec.id, rec.workspace, {
        bringBack: true,
      });
      const back = agentRecord(d, rec.id, rec.workspace);
      writeRecord(d.stateDir(), {
        ...back,
        unaskedExit: { at, session: s.ref.id, code, back: true },
      });
      tell(
        "finished",
        r.kind === "relaunched"
          ? "Den relaunched it from its handoff"
          : "Den resumed it",
      );
      return { kind: r.kind, ...who };
    } catch (e) {
      const why = `Den couldn't bring it back: ${(e as Error).message}`;
      tell("waiting", why);
      return { kind: "left", ...who, why };
    }
  }
}

export interface RotationChoices {
  agents: { id: string; name: string; workspace?: string; state: string }[];
  personas: { id: string; name: string; category: string }[];
  workspaces: { id: string; name: string }[];
  services: { id: string; name: string; workspace: string }[];
}

export async function rotationChoices(
  d: AgentsResolved,
  workspaces: string[],
): Promise<RotationChoices> {
  let sessions: SessionInfo[] = [];
  try {
    const c = await d.connectExisting();
    try {
      sessions = c ? await c.list() : [];
    } finally {
      c?.close();
    }
  } catch {
    sessions = [];
  }
  const records = listRecords(d.stateDir());
  const agents = agentRows(sessions, records, d.stateDir())
    .filter((r) => r.agent)
    .map((r) => ({
      id: r.agent,
      name: r.displayName || r.sessionTitle || r.agent,
      ...(r.workspace ? { workspace: r.workspace } : {}),
      state: r.state,
    }));
  let personaList: RotationChoices["personas"] = [];
  try {
    personaList = listPersonas(d).map((p) => ({
      id: p.id,
      name: p.displayName ? `${p.displayName} (${p.id})` : p.id,
      category: p.category,
    }));
  } catch {
    personaList = [];
  }
  const services: RotationChoices["services"] = [];
  for (const ws of workspaces)
    try {
      for (const sv of d.workspaceServices(ws))
        if (!services.some((x) => x.id === sv.address))
          services.push({ id: sv.address, name: sv.address, workspace: ws });
    } catch {
      /* empty */
    }
  return {
    agents,
    personas: personaList,
    workspaces: workspaces.map((w) => ({ id: w, name: w })),
    services,
  };
}

export function rotationSettings(
  d: AgentsResolved,
  agent?: string,
  ws?: string,
): {
  defaults: typeof ROTATE_DEFAULTS;
  org: OrgRotate;
  install: RotateValues;
  overrides: NonNullable<RotateFile["overrides"]>;
  effective?: RotationPolicy & { agent: string };
} {
  const f = readRotateFile(d.stateDir());
  let org: OrgRotate = {};
  try {
    org = d.agentsConfig().rotateOrg ?? {};
  } catch {
    org = {};
  }
  let effective: (RotationPolicy & { agent: string }) | undefined;
  if (agent) {
    const rec = agentRecord(d, agent, ws);
    const pol = policyResolver(d)(rec);
    if (pol) effective = { agent: rec.id, ...pol };
  }
  return {
    defaults: ROTATE_DEFAULTS,
    org,
    install: f.install ?? {},
    overrides: f.overrides ?? {},
    ...(effective ? { effective } : {}),
  };
}

export function setRotationSetting(
  d: AgentsResolved,
  body: Record<string, unknown>,
): { file: RotateFile } {
  const scope = body.scope;
  if (
    scope !== "install" &&
    !(OVERRIDE_SCOPES as readonly unknown[]).includes(scope)
  )
    throw usage(
      `scope: one of install, ${OVERRIDE_SCOPES.join(", ")} (got ${JSON.stringify(scope)})`,
    );
  const target = body.target;
  if (scope !== "install") {
    const ok =
      typeof target === "string" &&
      (scope === "persona-workspace"
        ? /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}@[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(
            target,
          )
        : scope === "service"
          ? /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/.test(target)
          : /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(target));
    if (!ok)
      throw usage(
        scope === "persona-workspace"
          ? "target: <persona>@<project>"
          : `target: the ${String(scope)} it is for`,
      );
  } else if (target !== undefined && target !== null)
    throw usage("target: install takes none");
  if (typeof body.key !== "string") throw usage("key is required");
  try {
    return {
      file: setRotateValue(
        d.stateDir(),
        scope as OverrideScope | "install",
        scope === "install" ? undefined : (target as string),
        body.key,
        body.value === null ? undefined : body.value,
      ),
    };
  } catch (e) {
    throw usage((e as Error).message);
  }
}
