import { onSaid } from "./said.js";
import { projectDisplayName } from "../projects/workspace-name.js";
import { readWorkspacesFile } from "../projects/environment-manager/workspaces.js";
import crypto from "node:crypto";
import {
  listRecords,
  readRecord,
  type AgentRecord,
} from "../shared/agents/records.js";
import type { SessionInfo } from "../sessions/types.js";
import { readDenConfig, readUserConfig } from "../shared/den-config.js";
import { bellPrefs, type BellPrefs } from "./notifications.js";
import { dialogMinutes } from "./bell-prefs.js";
import {
  AskLimit,
  NotificationStore,
  readNotificationConfig,
} from "./notifications.js";
import { getStateDir } from "../shared/paths.js";
import { Attention, type StatusReport } from "./attention.js";
import { screensOf, StuckDialogs, type ScreenSeen } from "./stuck-dialogs.js";
import { readActivity } from "../shared/agents/activity.js";
import { AlertHandoff } from "./alert-handoff.js";
import { noteActivity } from "../shared/agents/activity.js";
import { AlertFeed } from "./alert-feed.js";
import { ALERT_TEST_WORDS, alertPrefs } from "./alerts.js";
import { uiLanguage } from "../shared/ui-language.js";
import { timeZonePref } from "../ui/server/time-zone-pref.js";
import { product } from "../shared/product.js";
import { readWebUrl } from "../edge/web-url.js";
import { pushContact } from "./push-contact.js";
import { PushSubscriptions, pushAll, pushEach, vapidKeys } from "./web-push.js";
import {
  leadCandidates,
  pickLead,
  tellLead,
  leadStuckText,
} from "../ui/server/lead-routing.js";
import { seenMarks } from "../shared/seen-mark.js";
import {
  agentSubject,
  doneAgents,
  seenDoneAgents,
  type AgentStateDeps,
  type DoneAgent,
} from "../ui/server/agent-state.js";

let store: NotificationStore | null = null;
let attention: Attention | null = null;
let alerts: AlertFeed | null = null;
let timer: NodeJS.Timeout | null = null;
const askLimit = new AskLimit();
const STUCK_EVERY_MS = 30_000;

async function stuckScreens(): Promise<ScreenSeen[] | null> {
  try {
    const { webDeps } = await import("../agents/agent-routes.js");
    const c = await webDeps().connectExisting();
    if (!c) return null;
    try {
      const turns = readActivity(getStateDir());
      return await screensOf(c, listRecords(getStateDir()), {
        waiting: (id) => attention?.waitingKind(id),
        turnAt: (id) => (turns[id] ? Date.parse(turns[id].at) : undefined),
      });
    } finally {
      c.close();
    }
  } catch {
    return null;
  }
}

async function outputMark(agent: string): Promise<string | null> {
  const rec = readRecord(getStateDir(), agent);
  if (!rec) return null;
  try {
    const { webDeps } = await import("../agents/agent-routes.js");
    const c = await webDeps().connectExisting();
    if (!c) return null;
    try {
      const s = (await c.list()).find((x) => x.ref.id === rec.session.id);
      if (!s || s.exited) return null;
      const tail = await c.scrollback(rec.session.id, 4096);
      return crypto.createHash("sha256").update(tail).digest("hex");
    } finally {
      c.close();
    }
  } catch {
    return null;
  }
}

async function endedAsking(agent: string): Promise<string | null> {
  const rec = readRecord(getStateDir(), agent);
  if (!rec || !HOOKED_RUNTIMES.has(rec.runtime ?? "")) return null;
  const [{ transcriptFile }, { lastAnswerQuestion }] = await Promise.all([
    import("../shared/agents/den-claude.js"),
    import("../shared/agents/conversations.js"),
  ]);
  return lastAnswerQuestion(transcriptFile(rec.resumeToken));
}

export function agentEnded(
  rec: Pick<AgentRecord, "stoppedAt" | "session" | "swapping"> | null,
  live: ReadonlyMap<string, string> | null,
): "stopped" | "exited" | null {
  if (!rec) return "stopped";
  const ended = rec.swapping ? undefined : rec.stoppedAt;
  if (live === null) return ended ? "stopped" : null;
  const started = live.get(rec.session.id);
  if (started === undefined) return ended ? "stopped" : "exited";
  return ended && ended >= started ? "stopped" : null;
}

async function endedAgents(
  agents: readonly string[],
): Promise<Map<string, "stopped" | "exited">> {
  let live: Map<string, string> | null = null;
  try {
    const { webDeps } = await import("../agents/agent-routes.js");
    const c = await webDeps().connectExisting();
    if (c)
      try {
        live = new Map(
          (await c.list())
            .filter((x) => !x.exited)
            .map((x) => [x.ref.id, x.startedAt]),
        );
      } finally {
        c.close();
      }
  } catch {
    live = null;
  }
  const out = new Map<string, "stopped" | "exited">();
  for (const a of agents) {
    let rec: AgentRecord | null;
    try {
      rec = readRecord(getStateDir(), a);
    } catch {
      continue;
    }
    const how = agentEnded(rec, live);
    if (how) out.set(a, how);
  }
  return out;
}

async function screenOf(rec: AgentRecord): Promise<string | false | null> {
  try {
    const { webDeps } = await import("../agents/agent-routes.js");
    const c = await webDeps().connectExisting();
    if (!c) return null;
    try {
      const s = (await c.list()).find((x) => x.ref.id === rec.session.id);
      if (!s || s.exited) return false;
      return (await c.scrollback(rec.session.id, 16 * 1024)).toString("utf-8");
    } finally {
      c.close();
    }
  } catch {
    return null;
  }
}

async function dialogOpen(agent: string): Promise<boolean | null> {
  const rec = readRecord(getStateDir(), agent);
  if (!rec) return false;
  const [{ getRuntime }, { promptOnScreen }] = await Promise.all([
    import("../shared/agents/runtimes.js"),
    import("../shared/agents/trust-prompt.js"),
  ]);
  const p = getRuntime(rec.runtime)?.permissionPrompt;
  if (!p) return true;
  const out = await screenOf(rec);
  return typeof out === "string" ? promptOnScreen(out, p) : out;
}

async function promptEmpty(agent: string): Promise<boolean | null> {
  const rec = readRecord(getStateDir(), agent);
  if (!rec) return null;
  const [{ getRuntime }, { emptyPromptShown }] = await Promise.all([
    import("../shared/agents/runtimes.js"),
    import("../shared/agents/trust-prompt.js"),
  ]);
  const out = await screenOf(rec);
  return typeof out === "string"
    ? emptyPromptShown(out, getRuntime(rec.runtime))
    : null;
}

const HOOKED_RUNTIMES = new Set(["den-claude"]);

export function bellsOf(
  sessions: readonly SessionInfo[],
  records: readonly AgentRecord[],
): { agent: string; workspace: string; bellAt: string }[] {
  const rang = new Map(
    sessions
      .filter((x) => x.bellAt && !x.exited)
      .map((x) => [x.ref.id, x.bellAt!]),
  );
  return records
    .filter(
      (r) =>
        !HOOKED_RUNTIMES.has(r.runtime) &&
        !r.stoppedAt &&
        rang.has(r.session.id),
    )
    .map((r) => ({
      agent: r.id,
      workspace: r.workspace,
      bellAt: rang.get(r.session.id)!,
    }));
}

export function statusesOf(
  sessions: readonly SessionInfo[],
  records: readonly AgentRecord[],
): StatusReport[] {
  const said = new Map(
    sessions
      .filter((x) => x.status && !x.exited)
      .map((x) => [x.ref.id, x.status!]),
  );
  return records
    .filter(
      (r) =>
        !HOOKED_RUNTIMES.has(r.runtime) &&
        !r.stoppedAt &&
        said.has(r.session.id),
    )
    .map((r) => {
      const st = said.get(r.session.id)!;
      return {
        agent: r.id,
        workspace: r.workspace,
        state: st.state,
        at: st.at,
      };
    });
}

async function sessionSignals(): Promise<{
  bells: { agent: string; workspace: string; bellAt: string }[];
  statuses: StatusReport[];
}> {
  const none = { bells: [], statuses: [] };
  try {
    const { webDeps } = await import("../agents/agent-routes.js");
    const c = await webDeps().connectExisting();
    if (!c) return none;
    try {
      const sessions = await c.list();
      for (const id of sentLinesOf(sessions)) personTyped(id, true, false);
      if (!sessions.some((x) => x.bellAt || x.status)) return none;
      const records = listRecords(getStateDir());
      return {
        bells: bellsOf(sessions, records),
        statuses: statusesOf(sessions, records),
      };
    } finally {
      c.close();
    }
  } catch {
    return none;
  }
}

function nameOf(id: string): string {
  const r = readRecord(getStateDir(), id);
  return r?.displayName || r?.persona || id;
}

function pushSubject(): string {
  return pushContact(readWebUrl()?.url).subject;
}

let pushSubs: PushSubscriptions | null = null;
export function pushDeps(): {
  subs: PushSubscriptions;
  publicKey: () => string;
  test: () => Promise<{ endpoint: string; status: number }[]>;
} {
  pushSubs ??= new PushSubscriptions(getStateDir());
  const subs = pushSubs;
  return {
    subs,
    publicKey: () => vapidKeys(getStateDir()).publicKey,
    test: () => {
      const user = readUserConfig();
      const prefs = alertPrefs(user);
      return pushEach(
        {
          title: product().title,
          body: ALERT_TEST_WORDS[uiLanguage(user.language)],
          link: "/settings#notifications",
          tag: `test-${crypto.randomUUID()}`,
        },
        {
          subs,
          keys: () => vapidKeys(getStateDir()),
          subject: pushSubject(),
          timeoutMs: prefs.pushTimeoutSeconds * 1000,
          ttlSeconds: prefs.pushTtlSeconds,
        },
      );
    },
  };
}

let handoff: AlertHandoff | null = null;
export function alertHandoff(): AlertHandoff {
  handoff ??= new AlertHandoff({
    windowMs: () => alertPrefs(readUserConfig()).tabFirstSeconds * 1000,
    maxTabs: () => alertPrefs(readUserConfig()).maxStreams,
  });
  return handoff;
}

export function alertFeed(): AlertFeed {
  alerts ??= new AlertFeed({
    prefs: () => alertPrefs(readUserConfig()),
    lang: () => uiLanguage(readUserConfig().language),
    zone: () => timeZonePref(readUserConfig().time_zone),
    title: () => product().title,
    nameOf,
    muted: (agent, workspace) =>
      (store ?? notificationDeps().store).muted(
        `agent:${agent}`,
        `workspace/${workspace}`,
      ),
    push: async (a, prefs) => {
      const send = (only: string[]) =>
        void pushAll(
          { title: a.body, body: a.project, link: a.link, tag: a.id },
          {
            subs: pushDeps().subs,
            keys: () => vapidKeys(getStateDir()),
            subject: pushSubject(),
            timeoutMs: prefs.pushTimeoutSeconds * 1000,
            ttlSeconds: prefs.pushTtlSeconds,
            only,
          },
        ).catch(() => undefined);
      const all = pushDeps()
        .subs.list()
        .map((x) => x.endpoint);
      if (all.length) alertHandoff().deliver(a, all, send);
    },
  });
  return alerts;
}

export function notificationDeps(): {
  store: NotificationStore;
  attention: Attention;
  alerts: AlertFeed;
  push: ReturnType<typeof pushDeps>;
  handoff: AlertHandoff;
  asks: { limit: AskLimit; perHour: () => number };
  prefs: () => BellPrefs;
  seen: ReturnType<typeof seenMarks>;
  doneAgents: (person: string) => DoneAgent[];
  seenDone: (person: string) => DoneAgent[];
  waitingPartial: () => boolean;
} {
  store ??= new NotificationStore(getStateDir());
  attention ??= new Attention({
    store,
    outputMark,
    nameOf,
    activity: (id, working) => {
      noteActivity(getStateDir(), id, working);
    },
    hooked: (id) =>
      HOOKED_RUNTIMES.has(readRecord(getStateDir(), id)?.runtime ?? ""),
    endedAsking,
    ended: endedAgents,
    alert: (n) => void alertFeed().needs(n),
    dialogOpen,
    promptEmpty,
    leadOf: async (id, ws) => pickLead(await leadCandidates(), ws, id),
    tellLead,
    turnEnded: (id, at) =>
      seenMarks(getStateDir()).noteVersion(
        agentSubject(id),
        String(at),
        new Date(at).toISOString(),
      ),
    tell: tellLead,
  });
  onSaid((agent) => attention?.answered(agent));
  if (!timer) {
    let busy = false;
    let stuckAt = 0;
    const stuck = new StuckDialogs({
      store,
      now: Date.now,
      minutes: () => dialogMinutes(readUserConfig()),
      screens: stuckScreens,
      tellLead: async (agent, workspace, name, words) => {
        const lead = pickLead(await leadCandidates(), workspace, agent);
        return lead ? tellLead(lead, leadStuckText(agent, name, words)) : false;
      },
    });
    timer = setInterval(() => {
      if (busy) return;
      busy = true;
      void attention!
        .check()
        .then(async () => {
          const sig = await sessionSignals();
          await attention!.bells(sig.bells);
          await attention!.statuses(sig.statuses);
          if (Date.now() - stuckAt >= STUCK_EVERY_MS) {
            stuckAt = Date.now();
            await stuck.check();
          }
        })
        .catch(() => undefined)
        .finally(() => (busy = false));
    }, 2000);
    timer.unref();
  }
  return {
    handoff: alertHandoff(),
    store,
    attention,
    alerts: alertFeed(),
    push: pushDeps(),
    asks: {
      limit: askLimit,
      perHour: () =>
        readNotificationConfig(readDenConfig(), readUserConfig()).asksPerHour,
    },
    prefs: () => {
      try {
        return bellPrefs(readUserConfig());
      } catch {
        return bellPrefs(null);
      }
    },
    seen: seenMarks(getStateDir()),
    waitingPartial: () => !attention!.refilled(),
    doneAgents: (person) =>
      doneAgents(
        listRecords(getStateDir()),
        person,
        agentStateDeps(),
        busyNow(attention!),
        doneProjectName(),
      ),
    seenDone: (person) =>
      seenDoneAgents(
        listRecords(getStateDir()),
        person,
        agentStateDeps(),
        busyNow(attention!),
        doneProjectName(),
      ),
  };
}

function busyNow(a: Attention): Set<string> {
  return new Set(
    [...a.waitingNow()]
      .filter(([, why]) => why !== "input")
      .map(([agent]) => agent),
  );
}

function doneProjectName(): (ws: string) => string {
  const ws = readWorkspacesFile().workspaces ?? {};
  return (slug) => projectDisplayName(slug, ws[slug]);
}

export function agentStateDeps(): AgentStateDeps {
  const a = notificationDeps().attention;
  return {
    seen: seenMarks(getStateDir()),
    working: () => a.workingNow(),
    waitingSince: (agent) => a.waitingDetail(agent)?.since,
    waitingWhat: (agent) => a.waitingDetail(agent)?.what,
  };
}

const sentSeen = new Map<string, string>();

export function sentLinesOf(
  sessions: readonly SessionInfo[],
  seen: Map<string, string> = sentSeen,
): string[] {
  const out: string[] = [];
  const live = new Set<string>();
  for (const s of sessions) {
    if (s.exited) continue;
    const id = s.ref.id;
    live.add(id);
    const at = s.sentAt ?? "";
    const prev = seen.get(id);
    seen.set(id, at);
    if (prev !== undefined && prev !== at && at) out.push(id);
  }
  for (const id of [...seen.keys()]) if (!live.has(id)) seen.delete(id);
  return out;
}

export function personTyped(
  sessionId: string,
  sent = true,
  moved = false,
): void {
  if (!attention?.waitingNow().size && !attention?.hasSettled()) return;
  try {
    const rec = listRecords(getStateDir()).find(
      (r) => r.session.id === sessionId,
    );
    if (rec) attention.typed(rec.id, sent, moved);
  } catch {
    /* empty */
  }
}

export function agentGone(id: string): void {
  try {
    attention?.gone(id);
  } catch {
    /* empty */
  }
}

export async function reconcileKeptWaits(): Promise<void> {
  try {
    await notificationDeps().attention.reconcile();
  } catch {
    /* empty */
  }
}

export async function refilledAfter(
  gate: Promise<void>,
  ms = 1500,
): Promise<void> {
  await gate;
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    reconcileKeptWaits(),
    new Promise<void>((done) => (timer = setTimeout(done, ms))),
  ]);
  clearTimeout(timer);
}

export function attentionWaiting(): Map<string, string> {
  return attention ? attention.waitingNow() : new Map();
}

export function attentionActivity(): Map<string, "working" | "idle"> {
  return attention ? attention.activityNow() : new Map();
}

export function attentionDetail(
  agent: string,
): { what: string; since: string } | null {
  const w = attention?.waitingDetail(agent);
  return w ? { what: w.what, since: w.since } : null;
}
