import type * as http from "http";
import {
  type AskLimit,
  type BellPrefs,
  bellPrefs,
  bellView,
  needsYou,
  groupNotifications,
  type Notification,
  type NotificationStore,
  type Which,
} from "./notifications.js";
import type { Approval } from "../approvals/approvals.js";
import { rowWhy, type Attention, type WaitingWhy } from "./attention.js";
import { recordAction } from "../logs-audit/audit.js";
import { heldWaiting } from "./held-bell.js";
import { parseBellPost, postToBell } from "./bell-post.js";
import type { GateOverrunWaiting } from "../gate/gate-overrun-bell.js";
import type { AlertFeed } from "./alert-feed.js";
import type { AlertHandoff } from "./alert-handoff.js";
import { FIXTURE_PRINCIPAL } from "../test-installs/fixture-person.js";
import {
  deviceId,
  deviceOf,
  parseSubscription,
  pushService,
  type PushSubscription,
  type PushSubscriptions,
} from "./web-push.js";
import { readBody, sendJson } from "../ui/server/http-helpers.js";
import {
  agentPrincipalOf,
  agentRowFilter,
  auditActorOf,
  principalOf,
} from "../sign-in/request-guard.js";
import type { SeenMarks } from "../shared/seen-mark.js";
import {
  agentSubject,
  personKey,
  type DoneAgent,
} from "../ui/server/agent-state.js";
import { listRecords } from "../shared/agents/records.js";
import { getStateDir } from "../shared/paths.js";
import { withoutScreens } from "./screen-sample.js";

export const WITHDRAW_REASON_MAX = 200;

export const NOTIFICATION_PATHS = [
  "/api/agents/self/attention",
  "/api/notifications",
  "/api/notifications/read",
  "/api/notifications/clear",
  "/api/notifications/mute",
  "/api/notifications/looking",
  "/api/notifications/withdraw",
  "/api/notifications/post",
  "/api/agents/self/bell-post",
  "/api/alerts",
  "/api/alerts/push-key",
  "/api/alerts/subscribe",
  "/api/alerts/unsubscribe",
  "/api/alerts/devices",
  "/api/alerts/test",
  "/api/alerts/forget",
  "/api/alerts/stream",
  "/api/alerts/presence",
  "/api/alerts/ack",
] as const;

export const isNotificationPath = (p: string) =>
  (NOTIFICATION_PATHS as readonly string[]).includes(p);

export interface NotificationRouteDeps {
  agentProjects?: () => ReadonlyMap<string, string>;
  store: NotificationStore;
  attention: Attention;
  asks?: { limit: AskLimit; perHour: () => number };
  prefs?: () => BellPrefs;
  alerts?: AlertFeed;
  push?: {
    subs: PushSubscriptions;
    publicKey: () => string;
    test?: () => Promise<{ endpoint: string; status: number }[]>;
  };
  handoff?: AlertHandoff;
  held?: () => readonly Approval[];
  gateOverruns?: () => readonly GateOverrunWaiting[];
  seen?: SeenMarks;
  doneAgents?: (person: string) => DoneAgent[];
  seenDone?: (person: string) => DoneAgent[];
  needsYou?: () => number | Promise<number>;
  waitingPartial?: () => boolean;
}

const deviceView = (s: PushSubscription) => ({
  id: deviceId(s.endpoint),
  service: pushService(s.endpoint),
  device: s.device ?? "",
  at: s.at,
});

async function jsonBody(
  req: http.IncomingMessage,
): Promise<Record<string, unknown> | null> {
  try {
    const raw = await readBody(req);
    if (raw.length > 16 * 1024) return null;
    const v: unknown = JSON.parse(raw || "{}");
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const refuse = (
  res: http.ServerResponse,
  status: number,
  code: string,
  error: string,
) => sendJson(res, { ok: false, code, error }, status);

function tabPerson(req: http.IncomingMessage, agent: unknown): string | null {
  if (agent) return null;
  const p = personKey(req);
  if (p === FIXTURE_PRINCIPAL || !p.startsWith("person:")) return null;
  return p;
}

const str = (v: unknown, max = 300) =>
  typeof v === "string" && v ? v.slice(0, max) : undefined;
const inputKeyOf = (v: unknown) =>
  typeof v === "string" && /^[0-9a-f]{16}$/.test(v) ? v : undefined;

function gateOverrunsNow(
  deps: NotificationRouteDeps,
): readonly GateOverrunWaiting[] {
  try {
    return deps.gateOverruns?.() ?? [];
  } catch {
    return [];
  }
}

function heldNow(deps: NotificationRouteDeps): readonly Approval[] {
  try {
    return deps.held?.() ?? [];
  } catch {
    return [];
  }
}

function whichOf(b: Record<string, unknown>): Which | null {
  if (b.all === true) return { all: true };
  if (str(b.id)) return { id: str(b.id)! };
  if (str(b.subject)) return { subject: str(b.subject)! };
  if (str(b.scope)) return { scope: str(b.scope)! };
  return null;
}

export async function handleNotificationRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: NotificationRouteDeps,
): Promise<boolean> {
  if (!isNotificationPath(pathname)) return false;
  const method = (req.method ?? "GET").toUpperCase();
  const agent = agentPrincipalOf(req);

  if (pathname === "/api/agents/self/attention") {
    if (method !== "POST")
      return (refuse(res, 405, "method", "POST only."), true);
    if (!agent) {
      refuse(
        res,
        403,
        "agent_only",
        "Only an agent's own token says it waits.",
      );
      return true;
    }
    const b = await jsonBody(req);
    const ev = b?.event;
    const why = b?.why;
    if (ev !== "waiting" && ev !== "finished" && ev !== "resumed") {
      refuse(
        res,
        400,
        "bad_event",
        'event is "waiting", "resumed" or "finished".',
      );
      return true;
    }
    if (
      ev === "waiting" &&
      why !== "permission" &&
      why !== "input" &&
      why !== "asked"
    ) {
      refuse(res, 400, "bad_why", 'why is "permission", "input" or "asked".');
      return true;
    }
    const id = agent.actor.slice("agent:".length);
    const dialog = ev === "waiting" && why === "asked" && b?.dialog === true;
    if (ev === "waiting" && why === "asked" && deps.asks) {
      let perHour: number;
      try {
        perHour = deps.asks.perHour();
      } catch (err) {
        refuse(res, 500, "bad_config", (err as Error).message);
        return true;
      }
      if (!deps.asks.limit.take(id, perHour)) {
        refuse(
          res,
          429,
          "ask_limit",
          `You asked ${perHour} questions in the last hour (notifications.asks_per_hour). Put the rest in your reply and end your turn.`,
        );
        return true;
      }
    }
    const routed = await deps.attention.event(
      id,
      agent.workspace,
      ev === "waiting"
        ? {
            event: "waiting",
            why: why as WaitingWhy,
            text: str(b?.text),
            what: str(b?.what, 80),
            input: inputKeyOf(b?.input),
            idle: b?.idle === true,
            hooked: b?.hooked === true,
            ...(dialog ? { dialog: true } : {}),
          }
        : ev === "resumed"
          ? {
              event: "resumed",
              from:
                b?.from === "prompt" || b?.from === "session" ? b.from : "tool",
              what: str(b?.what, 80),
              input: inputKeyOf(b?.input),
            }
          : {
              event: "finished",
              text: str(b?.text),
              question: str(b?.question),
            },
    );
    const askId =
      ev === "waiting" && why === "asked" && !routed
        ? deps.store
            .list()
            .find(
              (n) =>
                n.subject === `agent:${id}` &&
                n.kind === "waiting" &&
                !n.settled &&
                rowWhy(n) === "asked",
            )?.id
        : undefined;
    sendJson(res, {
      ok: true,
      ...(routed ? { lead: deps.attention.nameOf(routed.lead) } : {}),
      ...(askId || routed?.askId ? { askId: askId ?? routed?.askId } : {}),
    });
    return true;
  }

  if (await handleBellPost(req, res, pathname, deps)) return true;

  if (pathname === "/api/notifications/withdraw") {
    if (method !== "POST")
      return (refuse(res, 405, "method", "POST only."), true);
    const b = await jsonBody(req);
    const id = typeof b?.id === "string" ? b.id.trim().slice(0, 128) : "";
    const reason =
      typeof b?.reason === "string" ? b.reason.replace(/\s+/g, " ").trim() : "";
    if (!id || !reason || reason.length > WITHDRAW_REASON_MAX) {
      refuse(
        res,
        400,
        "bad_withdraw",
        `Give the question's id and a one-line reason (at most ${WITHDRAW_REASON_MAX} characters).`,
      );
      return true;
    }
    const row = deps.store
      .list()
      .find(
        (n) =>
          n.id === id &&
          n.source === "den" &&
          (n.kind === "waiting" || n.kind === "finished") &&
          n.subject.startsWith("agent:"),
      );
    const isAsk = (n: NonNullable<typeof row>) =>
      n.kind === "waiting"
        ? rowWhy(n) === "asked"
        : n.msg?.key === "bell.m.toLead";
    if (!row || (!row.settled && !isAsk(row))) {
      refuse(res, 404, "not_found", "No question in the bell has that id.");
      return true;
    }
    const asker = row.subject.slice("agent:".length);
    const by = agent ? agent.actor : "person";
    const audit = (outcome: "refused" | undefined, detail: string) =>
      recordAction(
        auditActorOf(req),
        {
          verb: "ask_withdraw",
          detail,
          ...(outcome ? { outcome, reason: detail } : {}),
        },
        principalOf(req),
      );
    if (agent && agent.actor !== `agent:${asker}`) {
      audit(
        "refused",
        `withdraw of ${asker}'s question ${id} refused: only the agent that asked, or the person, may withdraw it`,
      );
      refuse(
        res,
        403,
        "not_yours",
        "Only the agent that asked, or the person, can withdraw a question.",
      );
      return true;
    }
    if (row.settled) {
      refuse(res, 409, "settled", "That question was withdrawn already.");
      return true;
    }
    const out = deps.attention.settle(asker, id, { reason, by });
    if (!out?.settled) {
      refuse(res, 409, "settled", "That question was withdrawn already.");
      return true;
    }
    audit(
      undefined,
      `${asker}'s question ${id} withdrawn by ${by}, settled: ${out.settled.reason}`,
    );
    sendJson(res, { ok: true, id, settled: out.settled });
    return true;
  }

  if (pathname === "/api/alerts") {
    if (method !== "GET")
      return (refuse(res, 405, "method", "GET only."), true);
    if (agent) {
      refuse(res, 403, "person_only", "Alerts are the person's.");
      return true;
    }
    const raw = new URL(req.url ?? "/", "http://x").searchParams.get("after");
    const after = raw !== null && /^\d{1,12}$/.test(raw) ? Number(raw) : null;
    res.setHeader("Cache-Control", "no-store");
    let count = 0;
    try {
      count = (await deps.needsYou?.()) ?? 0;
    } catch {
      count = 0;
    }
    sendJson(res, {
      ok: true,
      ...(deps.alerts?.after(after) ?? { seq: 0, alerts: [] }),
      count,
    });
    return true;
  }

  if (pathname === "/api/alerts/push-key") {
    if (method !== "GET")
      return (refuse(res, 405, "method", "GET only."), true);
    if (agent || !deps.push) {
      refuse(res, 403, "person_only", "Alerts are the person's.");
      return true;
    }
    let publicKey: string;
    try {
      publicKey = deps.push.publicKey();
    } catch {
      refuse(res, 500, "no_key", "This install has no push key.");
      return true;
    }
    sendJson(res, { ok: true, publicKey });
    return true;
  }

  if (pathname === "/api/alerts/stream") {
    if (method !== "GET")
      return (refuse(res, 405, "method", "GET only."), true);
    const person = tabPerson(req, agent);
    if (!person || !deps.handoff) {
      refuse(res, 403, "person_only", "Alerts are the person's.");
      return true;
    }
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    });
    const handoff = deps.handoff;
    let tab = "";
    let beat: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (beat) clearInterval(beat);
      beat = null;
      if (tab) handoff.close(tab);
    };
    tab = handoff.open(
      person,
      (e) => void res.write(`data: ${JSON.stringify(e)}\n\n`),
      () => {
        stop();
        res.end();
      },
    );
    beat = setInterval(() => void res.write(": beat\n\n"), 25_000);
    beat.unref?.();
    req.on("close", stop);
    return true;
  }

  if (pathname === "/api/alerts/devices") {
    if (method !== "GET")
      return (refuse(res, 405, "method", "GET only."), true);
    if (agent) {
      refuse(res, 403, "person_only", "Alerts are the person's.");
      return true;
    }
    res.setHeader("Cache-Control", "no-store");
    sendJson(res, {
      ok: true,
      devices: (deps.push?.subs.list() ?? []).map(deviceView),
    });
    return true;
  }

  if (pathname === "/api/notifications") {
    if (method !== "GET" && method !== "HEAD")
      return (refuse(res, 405, "method", "GET only."), true);
    const prefs = (deps.prefs ?? bellPrefs)(null);
    const all = bellView(agent ? withoutScreens(deps.store.list()) : deps.store.list(), prefs);
    let done: DoneAgent[] = [];
    if (!prefs.finishedChosenOff)
      try {
        done = deps.doneAgents?.(personKey(req)) ?? [];
      } catch {
        /* empty */
      }
    let seenDone: DoneAgent[] = [];
    if (!prefs.finishedChosenOff)
      try {
        seenDone = deps.seenDone?.(personKey(req)) ?? [];
      } catch {
        /* empty */
      }
    const inDone = new Set(
      [...done, ...seenDone].map((d) => agentSubject(d.agent)),
    );
    const once = (ns: Notification[]) =>
      ns.filter((n) => !(n.kind === "finished" && inDone.has(n.subject)));
    const v = { ...all, updates: once(all.updates), older: once(all.older) };
    const keep = agentRowFilter(req);
    const mine = (ds: DoneAgent[]) =>
      keep ? ds.filter((d) => keep(d.workspace)) : ds;
    const bell = {
      ok: true,
      unread: v.unread,
      done: mine(done),
      seenDone: mine(seenDone),
      waiting: [
        ...heldWaiting(heldNow(deps)),
        ...gateOverrunsNow(deps),
        ...[...deps.attention.waitingNow()].map(([a, why]) => {
          const w = deps.attention.waitingDetail(a);
          return {
            agent: a,
            why,
            ...(w?.what ? { what: w.what } : {}),
            ...(w ? { since: w.since } : {}),
          };
        }),
      ],
      coach: v.coach, groups: groupNotifications(v.recent), waitingPartial: deps.waitingPartial?.() || undefined,
      updates: {
        count: v.updates.length,
        unread: v.updates.filter((n) => !n.read).length,
        groups: groupNotifications(v.updates),
      },
      older: { count: v.older.length, groups: groupNotifications(v.older) },
      off: v.off,
      foldDays: v.foldDays,
      mutes: deps.store.mutes(),
    };
    sendJson(res, keep ? narrowBell(bell, keep, deps) : bell);
    return true;
  }

  if (method !== "POST")
    return (refuse(res, 405, "method", "POST only."), true);
  if (agent) {
    refuse(res, 403, "person_only", "The bell is the person's to change.");
    return true;
  }
  const b = (await jsonBody(req)) ?? {};
  if (pathname === "/api/alerts/subscribe") {
    const sub = parseSubscription(b.subscription);
    if (!sub || !deps.push) {
      refuse(
        res,
        400,
        "bad_subscription",
        "subscription is a device's push subscription: an https endpoint and its keys.",
      );
      return true;
    }
    const who = tabPerson(req, agent);
    deps.push.subs.add({
      ...sub,
      device: deviceOf(req.headers["user-agent"]),
      ...(who ? { person: who } : {}),
    });
    sendJson(res, { ok: true });
    return true;
  }
  if (pathname === "/api/alerts/presence" || pathname === "/api/alerts/ack") {
    const person = tabPerson(req, agent);
    const tab = str(b.tab, 64);
    if (!person || !deps.handoff || !tab) {
      refuse(res, 403, "forbidden", "Not this person's tab.");
      return true;
    }
    if (pathname === "/api/alerts/ack") {
      const id = str(b.id, 200);
      const r = id ? deps.handoff.ack(tab, person, id) : "not_pending";
      if (r === "forbidden")
        refuse(res, 403, "forbidden", "Not this person's tab.");
      else if (r === "not_pending")
        refuse(
          res,
          409,
          "not_pending",
          "Nothing of that alert waits on this tab.",
        );
      else sendJson(res, { ok: true });
      return true;
    }
    const endpoint =
      b.endpoint === null ? null : str(b.endpoint, 2048) || undefined;
    const subs = deps.push?.subs.list() ?? [];
    const r = deps.handoff.presence(
      tab,
      person,
      { endpoint, visible: b.visible === true },
      (e) => subs.some((s) => s.endpoint === e && s.person === person),
    );
    if (r === "forbidden")
      refuse(res, 403, "forbidden", "Not this person's tab.");
    else if (r === "not_yours")
      refuse(res, 403, "not_yours", "That device is not one of this person's.");
    else sendJson(res, { ok: true, claimed: !!endpoint });
    return true;
  }
  if (pathname === "/api/alerts/unsubscribe") {
    const endpoint = str(b.endpoint, 2048);
    sendJson(res, {
      ok: true,
      removed: !!endpoint && !!deps.push?.subs.remove(endpoint),
    });
    return true;
  }
  if (pathname === "/api/alerts/test") {
    const before = deps.push?.subs.list() ?? [];
    const answers =
      before.length && deps.push?.test ? await deps.push.test() : [];
    const status = new Map(answers.map((a) => [a.endpoint, a.status]));
    sendJson(res, {
      ok: true,
      devices: before.map((s) => {
        const st = status.get(s.endpoint) ?? 0;
        return {
          ...deviceView(s),
          status: st,
          reached: st >= 200 && st < 300,
          gone: st === 404 || st === 410,
        };
      }),
    });
    return true;
  }
  if (pathname === "/api/alerts/forget") {
    const id = str(b.id, 64);
    const hit = id
      ? deps.push?.subs.list().find((s) => deviceId(s.endpoint) === id)
      : undefined;
    sendJson(res, {
      ok: true,
      removed: !!hit && !!deps.push?.subs.remove(hit.endpoint),
    });
    return true;
  }
  if (pathname === "/api/notifications/looking") {
    const agents = Array.isArray(b.agents)
      ? b.agents.filter((x): x is string => typeof x === "string").slice(0, 16)
      : [];
    deps.attention.lookingAt(agents);
    if (deps.seen) {
      const person = personKey(req);
      for (const a of agents)
        deps.seen.markSeen({ subject: agentSubject(a), person });
    }
    const opened = new Set(agents.map((a) => `agent:${a}`));
    if (opened.size)
      deps.store.remove((n) => opened.has(n.subject) && !needsYou(n.kind));
    sendJson(res, { ok: true });
    return true;
  }
  if (pathname === "/api/notifications/mute") {
    const target = str(b.target, 200);
    const minutes = typeof b.minutes === "number" ? b.minutes : NaN;
    if (
      !target ||
      !/^(agent:|workspace\/|hub\/)/.test(target) ||
      !Number.isFinite(minutes)
    ) {
      refuse(
        res,
        400,
        "bad_mute",
        "Say which agent or project to mute, and for how many minutes.",
      );
      return true;
    }
    if (minutes <= 0) deps.store.unmute(target);
    else deps.store.mute(target, Math.min(minutes, 7 * 24 * 60));
    sendJson(res, { ok: true, mutes: deps.store.mutes() });
    return true;
  }
  const which =
    pathname === "/api/notifications/clear" && !Object.keys(b).length
      ? ({ all: true } as Which)
      : whichOf(b);
  if (!which) {
    refuse(res, 400, "bad_which", "id, subject, scope, or all: true.");
    return true;
  }
  const peek =
    pathname === "/api/notifications/read" &&
    b.seen === true &&
    "subject" in which &&
    /^agent:/.test(which.subject)
      ? which.subject
      : null;
  if (peek) deps.seen?.markSeen({ subject: peek, person: personKey(req) });
  const prefs = (deps.prefs ?? bellPrefs)(null);
  const markShown = (keep: (x: { subject: string }) => boolean) => {
    const v = bellView(deps.store.list(), prefs);
    return deps.store.markReadMany(
      [...v.recent, ...v.coach, ...v.updates, ...v.older]
        .filter((x) => !x.read && keep(x))
        .map((x) => x.id),
    );
  };
  const n = peek
    ? markShown((x) => x.subject === peek)
    : pathname === "/api/notifications/read" && "all" in which
      ? markShown(() => true)
      : pathname === "/api/notifications/read"
        ? deps.store.markRead(which)
        : deps.store.clearRead(which);
  sendJson(res, {
    ok: true,
    changed: n,
    unread: bellView(deps.store.list(), prefs).unread,
  });
  return true;
}

async function handleBellPost(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: NotificationRouteDeps,
): Promise<boolean> {
  const own = pathname === "/api/agents/self/bell-post";
  if (!own && pathname !== "/api/notifications/post") return false;
  const principal = agentPrincipalOf(req);
  const no = (status: number, code: string, error: string) => {
    refuse(res, status, code, error);
    return true;
  };
  if ((req.method ?? "GET").toUpperCase() !== "POST")
    return no(405, "method", "POST only.");
  if (own && !principal)
    return no(403, "agent_only", "Only an agent's own token posts here.");
  if (!own && principal)
    return no(403, "person_only", "An agent posts on its own route.");
  const agent = principal
    ? {
        id: principal.actor.slice("agent:".length),
        ws: principal.workspace,
      }
    : null;
  const post = parseBellPost((await jsonBody(req)) ?? {});
  if (typeof post === "string")
    return no(400, post, "That bell post isn't valid.");
  if (agent && post.agent && post.agent !== agent.id)
    return no(403, "not_yours", "An agent posts for itself only.");
  let workspace = agent?.ws ?? "den-server";
  if (!agent && post.agent) {
    const ws = (deps.agentProjects ?? recordProjects)().get(post.agent);
    if (!ws) return no(400, "bad_agent", "No agent has that id.");
    workspace = ws;
  }
  if (agent && deps.asks) {
    let perHour: number;
    try {
      perHour = deps.asks.perHour();
    } catch (err) {
      return no(500, "bad_config", (err as Error).message);
    }
    if (!deps.asks.limit.take(`post:${agent.id}`, perHour))
      return no(
        429,
        "post_limit",
        `You posted ${perHour} times in the last hour (notifications.asks_per_hour).`,
      );
  }
  sendJson(res, {
    ok: true,
    ...postToBell(deps.store, post, workspace, agent?.id),
  });
  return true;
}

type BellGroups = ReturnType<typeof groupNotifications>;

function recordProjects(): ReadonlyMap<string, string> {
  const m = new Map<string, string>();
  for (const r of listRecords(getStateDir())) {
    m.set(r.id, r.workspace);
    m.set(`agent:${r.id}`, r.workspace);
    if (r.sessionName) m.set(r.sessionName, r.workspace);
  }
  return m;
}

export function narrowBell<
  T extends {
    unread: number;
    coach: { read: boolean }[];
    waiting: { agent?: string }[];
    groups: BellGroups;
    updates: { count: number; unread: number; groups: BellGroups };
    older: { count: number; groups: BellGroups };
    mutes: readonly { target: string }[];
  },
>(
  bell: T,
  keep: (ws: string) => boolean,
  deps: Pick<NotificationRouteDeps, "agentProjects">,
): T {
  const projects = (deps.agentProjects ?? recordProjects)();
  const reach = (target: string | undefined): boolean => {
    if (!target) return false;
    if (target.startsWith("workspace/")) return keep(target.slice(10));
    const ws = projects.get(target);
    return ws !== undefined && keep(ws);
  };
  const groups = (g: BellGroups) => g.filter((x) => reach(x.scope));
  const items = (g: BellGroups) =>
    g.flatMap((x) => x.subjects.flatMap((s) => s.items));
  const recent = groups(bell.groups);
  const updates = groups(bell.updates.groups);
  const older = groups(bell.older.groups);
  return {
    ...bell,
    coach: keep("den") ? bell.coach : [],
    unread: items(recent).filter((n) => !n.read).length,
    waiting: bell.waiting.filter((w) => reach(w.agent)),
    groups: recent,
    updates: {
      count: items(updates).length,
      unread: items(updates).filter((n) => !n.read).length,
      groups: updates,
    },
    older: { count: items(older).length, groups: older },
    mutes: bell.mutes.filter((m) => reach(m.target)),
  };
}
