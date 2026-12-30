import { createHash } from "node:crypto";
import * as os from "node:os";
import { deliveryState, turnState } from "../outbox/reach.js";
import {
  agentLinks,
  agentPagePath,
  peopleWebUrl,
} from "../shared/agent-links.js";
import { setLineRelay, setLineLanded } from "./queued-line.js";
import { HeldItems, tapHeld } from "./hub-held-items.js";
import { hubTellsAgents } from "./hub-url.js";
import path from "node:path";
import type { Sender } from "../outbox/outbox.js";
import type * as AgentOps from "../agents/agent-ops.js";
import type { AgentsResolved } from "../agents/agent-ops.js";
import {
  deliveryAlert,
  LOCAL_PREFIX,
  readDeliveryHealth,
  toolsHeldAck,
  SeenDeliveries,
  writeDeliveryHealth,
  type Delivery,
  type DeliveryOwner,
} from "./hub-delivery.js";
import { goneBell, goneKeepMs } from "./hub-delivery-gone.js";
import { appendJournal } from "./hub-delivery-journal.js";
import { hubCommentsBell } from "./hub-comments-bell.js";
import {
  DeliveryLoop,
  HELD_WORDS,
  type AgentHubWork,
  type GoneWhy,
  type HeldCode,
} from "./hub-delivery-loop.js";
import type { DeliveryAgents } from "./hub-delivery-types.js";
import {
  listRecords,
  readRecord,
  type AgentRecord,
} from "../shared/agents/records.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import { hubToolsFailed } from "../shared/agents/hub-mcp-connect.js";
import {
  feedKinds,
  InboxWatcher,
  streamHealthy,
  type InboxSettings,
} from "./hub-inbox-watch.js";
import { inboxOutdateAll, setInboxSource } from "./hub-inbox-answers.js";
import { inboxPollSetByPerson } from "./hub-inbox-config.js";
import { getStateDir } from "../shared/paths.js";
import { readUserConfig } from "../shared/den-config.js";
import { embedSettings } from "../apps/embed-settings.js";
import { deliveryMaxQueueDays, HUB_QUEUE_DAYS } from "./hub-loop.js";
import { recordTurnEnded } from "../outbox/record-reader.js";
import { lastRoute } from "../outbox/send.js";
import { transcriptFile } from "../shared/agents/den-claude.js";
import { fixtureTestInstall } from "../test-installs/fixture-projects.js";

const PUMP_MS = 2000;
const ALERT_CHECK_MS = 30_000;
const healthFile = () =>
  path.join(getStateDir(), "hub", "deliveries-health.json");
let streamUrl: string | null = null;
let alertTimer: NodeJS.Timeout | null = null;
let bell: ReturnType<typeof hubCommentsBell> | null = null;

let loop: DeliveryLoop | null = null;
let ctl: AbortController | null = null;
let pumpTimer: NodeJS.Timeout | null = null;
let notesTimer: NodeJS.Timeout | null = null;
let owner: DeliveryOwner | null = null;
let ownerAsking = false;
let ownerAskedAt = 0;
let ownerWanted: () => void = () => undefined;
let feedCarries: ReadonlySet<string> = new Set();
let ackHeldOn = false;
let installInbox = false;
interface StartOpts {
  heartbeatSeconds: number;
  pollSeconds: number;
  heldNoteSeconds?: number;
  waiting: () => ReadonlySet<string>;
  waitingWhy?: (agent: string) => string | null;
  stateTimeoutSeconds?: number;
  typeTimeoutSeconds?: number;
  heldBellMinutes?: number;
  answerMinutes?: number;
  log: (line: string) => void;
}

const MARK_CODES: ReadonlySet<string> = new Set(["permission", "paused"]);

function agentInstance(id: string): string | null {
  const rec = readRecord(getStateDir(), id);
  return rec ? `${rec.recordId ?? ""}|${rec.workspace}` : null;
}

function queueMaxAgeMs(): number {
  try {
    return deliveryMaxQueueDays(readUserConfig()) * 86_400_000;
  } catch {
    return HUB_QUEUE_DAYS.def * 86_400_000;
  }
}

const heldOps = (
  ops: Pick<typeof AgentOps, "heldNotAtPrompt" | "busyReasonOf">,
) => ({
  notAtPrompt: (id: string) => ops.heldNotAtPrompt(id),
  busyReason: (id: string) => ops.busyReasonOf(id),
});

async function ownsAgent(id: string, project: string): Promise<boolean> {
  const rec = readRecord(getStateDir(), id);
  return !!rec && (rec.workspace === project || rec.project === project);
}

function recordedTurn(id: string, said: readonly string[], since: number) {
  const rec = readRecord(getStateDir(), id);
  const file = transcriptFile(rec?.resumeToken, {
    HOME: os.homedir(),
    CLAUDE_CONFIG_DIR: rec?.claudeConfigDir ?? process.env.CLAUDE_CONFIG_DIR,
  });
  return file !== null && recordTurnEnded(file, said, since);
}

function agentDenLink(id: string): string | null {
  const rec = readRecord(getStateDir(), id);
  return rec
    ? (agentLinks(peopleWebUrl(), rec.workspace, id)?.agent ?? null)
    : null;
}

export async function heldWhyOf(
  ops: Pick<
    typeof AgentOps,
    "agentDialogKind" | "agentScreenShowsDialog" | "heldForDraft"
  >,
  d: AgentsResolved,
  id: string,
  waitingWhy?: (id: string) => string | null,
): Promise<HeldCode | null> {
  const dialog = await ops.agentDialogKind(d, id);
  if (dialog) return dialog;
  const why = waitingWhy?.(id) ?? null;
  if (why && MARK_CODES.has(why)) return why as HeldCode;
  if (ops.heldForDraft(id)) return "draft";
  return (await ops.agentScreenShowsDialog(d, id)) ? "not_at_prompt" : null;
}

function heldBellAfter(why: HeldCode | undefined): number {
  if (!why || why === "not_at_prompt") return lastOpts?.heldNoteSeconds ?? 60;
  return (lastOpts?.heldBellMinutes ?? 5) * 60;
}
let lastOpts: StartOpts | null = null;

function draftBellAfter(d: AgentsResolved): number {
  try {
    return (d.agentsConfig().draftHoldMaxMs ?? 30 * 60_000) / 1000;
  } catch {
    return 30 * 60;
  }
}

export function hubWaitingOnDraft(agent: string): number {
  return loop?.waitingOnDraft(agent) ?? 0;
}
let inbox: InboxWatcher | null = null;
let inboxTimer: NodeJS.Timeout | null = null;

async function hubAndToken(): Promise<{ url: string; token: string } | null> {
  const hub = await import("./hub.js");
  const cfg = hub.readHubConfig();
  if (!cfg) return null;
  const token = await hub.readHubToken(cfg);
  return token ? { url: cfg.url, token } : null;
}

async function syncAgentGrant(url: string): Promise<void> {
  try {
    const g = await import("./hub-agent-grant.js");
    const { getStateDir } = await import("../shared/paths.js");
    const { notificationDeps } =
      await import("../notifications/notification-service.js");
    g.syncAgentGrantNote(notificationDeps().store, {
      connected: true,
      notCovered: g.agentsNotCovered(getStateDir(), url),
    });
  } catch {
    return;
  }
}

async function* chunks(res: Response): AsyncIterable<string> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield dec.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

export function agentHubWork(agent: string): AgentHubWork | null {
  const w = loop?.work(agent);
  if (!w) return null;
  const rec = readRecord(getStateDir(), agent);
  return { ...w, link: agentPagePath(rec?.workspace, agent) };
}

export function stopDeliveries(): void {
  ctl?.abort();
  ctl = null;
  owner = null;
  if (notesTimer) clearInterval(notesTimer);
  notesTimer = null;
  if (inboxTimer) clearInterval(inboxTimer);
  inboxTimer = null;
  if (alertTimer) clearInterval(alertTimer);
  alertTimer = null;
  bell?.(null);
}

export function dropDeliveryState(): void {
  stopDeliveries();
  if (pumpTimer) clearInterval(pumpTimer);
  pumpTimer = null;
  loop = null;
  inbox = null;
  setInboxSource(null);
  streamUrl = null;
  heldSaid.clear();
}

async function alertMinutes(): Promise<number> {
  const hub = await import("./hub.js");
  try {
    return hub.readHubConfig()?.deliveryAlertMinutes ?? 15;
  } catch {
    return 15;
  }
}

function startDeliveryAlert(l: DeliveryLoop): void {
  if (alertTimer) clearInterval(alertTimer);
  const check = async () => {
    const reason = deliveryAlert(l.health(), Date.now(), await alertMinutes());
    const { notificationDeps } =
      await import("../notifications/notification-service.js");
    bell ??= hubCommentsBell(notificationDeps().store);
    bell(reason);
  };
  alertTimer = setInterval(
    () => void check().catch(() => undefined),
    ALERT_CHECK_MS,
  );
  alertTimer.unref();
}

async function inboxSettings(): Promise<InboxSettings> {
  const hub = await import("./hub.js");
  try {
    const c = hub.readHubConfig();
    if (c)
      return {
        on: c.inboxWatch,
        pollSeconds: c.inboxPollSeconds,
        pollSet: inboxPollSetByPerson(),
        backoffMaxSeconds: c.inboxBackoffMaxSeconds,
        readsPerSecond: c.inboxReadsPerSecond,
      };
  } catch {
    /* empty */
  }
  return { on: true, pollSeconds: 30, backoffMaxSeconds: 600 };
}

async function hubPollSeconds(): Promise<number> {
  const { readDenConfig, readUserConfig } =
    await import("../shared/den-config.js");
  const { readNotificationConfig } =
    await import("../notifications/notifications.js");
  try {
    return readNotificationConfig(readDenConfig(), readUserConfig())
      .hubPollSeconds;
  } catch {
    return 60;
  }
}

function startHubNotes(log: (line: string) => void): void {
  let busy = false;
  let lastSaid = "";
  let last = 0;
  const due = async (force: boolean) => {
    if (busy) return;
    const every = await hubPollSeconds();
    if (!force && Date.now() - last < (every || 60) * 1000) return;
    busy = true;
    last = Date.now();
    try {
      await import("./hub-persona-pane.js")
        .then((m) =>
          Promise.allSettled([m.refreshHubPersonas(), m.refreshHubSkills()]),
        )
        .catch(() => undefined);
      if (!every) return;
      const at = await hubAndToken().catch(() => null);
      if (!at) return;
      const hub = await import("./hub.js");
      const { syncHubNotes } = await import("./hub-notes-sync.js");
      const { notificationDeps } =
        await import("../notifications/notification-service.js");
      await syncHubNotes({
        store: notificationDeps().store,
        hubUrl: at.url,
        owner: () => owner?.ownerLogin ?? null,
        list: () => hub.hubNotifications(at.url, at.token),
        markRead: (ids) => hub.hubMarkNotificationsRead(at.url, at.token, ids),
        log: (line) => {
          if (line !== lastSaid) log(line);
          lastSaid = line;
        },
      });
    } finally {
      busy = false;
    }
  };
  void due(true).catch(() => undefined);
  notesTimer = setInterval(
    () => void due(false).catch(() => undefined),
    10_000,
  );
  notesTimer.unref();
}

const heldSaid = new Map<string, number>();

type HeldStore = Pick<
  import("../notifications/notifications.js").NotificationStore,
  "add" | "withdraw"
>;

export function badDeliveryFile(
  aside: string,
  o: {
    held?: number | null;
    code?: string;
    store?: HeldStore;
    log?: (line: string) => void;
  } = {},
): void {
  const file = path.basename(aside).replace(/\.bad-\d+$/, "");
  const moved = path.basename(aside);
  const n = o.held ?? null;
  const kept = moved !== file;
  const key = !kept
    ? "bell.m.deliveryFileBadKept"
    : n === null
      ? "bell.m.deliveryFileBadUncounted"
      : "bell.m.deliveryFileBad";
  const text = !kept
    ? `Den couldn't read ${file} and couldn't move it aside; delivery goes on without what it held.`
    : n === null
      ? `Den couldn't read ${file} or count its held deliveries; kept the file as ${moved}.`
      : `Den couldn't read ${n} held deliver${n === 1 ? "y" : "ies"}; kept the file as ${moved}.`;
  const go = (s: HeldStore) =>
    s.add({
      kind: "service",
      subject: `record:delivery-file-bad:${moved}`,
      scope: "den",
      text,
      msg: { key, vars: n === null ? { file, moved } : { file, moved, n } },
      link: "/settings",
    });
  if (o.store) go(o.store);
  else
    void import("../notifications/notification-service.js")
      .then(({ notificationDeps }) => go(notificationDeps().store))
      .catch(() => undefined);
  try {
    o.log?.(`hub delivery: ${text}${o.code ? ` (${o.code})` : ""}`);
  } catch {
    return;
  }
}

export function heldBell(
  agent: string,
  n: number,
  waitedMs: number,
  afterSeconds: number,
  o: {
    store?: HeldStore;
    recOf?: (id: string) => AgentRecord | null;
    now?: number;
    why?: HeldCode;
  } = {},
): void {
  const subject = `record:not-at-prompt:${agent}`;
  const why = o.why ?? "not_at_prompt";
  const said = heldSaid.get(agent);
  const now = o.now ?? Date.now();
  if (n <= 0) {
    if (said === undefined) return;
    heldSaid.delete(agent);
  } else if (
    waitedMs < afterSeconds * 1000 ||
    (said !== undefined && now - said < 60_000)
  )
    return;
  else heldSaid.set(agent, now);
  const go = (s: HeldStore) => {
    if (n <= 0) {
      s.withdraw(subject, "service");
      return;
    }
    const rec = (o.recOf ?? ((id) => readRecord(getStateDir(), id)))(agent);
    if (!rec) return;
    const name = rec.displayName || rec.persona || rec.id;
    const m = Math.max(1, Math.round(waitedMs / 60_000));
    s.add({
      kind: "service",
      subject,
      scope: `workspace/${rec.workspace}`,
      text: `${name}: ${n} message${n === 1 ? " waits" : "s wait"} for ${m} min. Waiting: ${why === "not_at_prompt" ? "the agent isn't at its prompt" : HELD_WORDS[why]}`,
      msg: {
        key:
          why === "not_at_prompt" ? "bell.m.notAtPrompt" : `bell.m.held.${why}`,
        vars: { name, n, m },
      },
      link: agentPagePath(rec.workspace, rec.id),
    });
  };
  if (o.store) {
    try {
      go(o.store);
    } catch {
      /* empty */
    }
    return;
  }
  void import("../notifications/notification-service.js")
    .then(({ notificationDeps }) => go(notificationDeps().store))
    .catch(() => undefined);
}

function ringGone(agent: string, n: number, why: GoneWhy) {
  void import("../notifications/notification-service.js")
    .then(({ notificationDeps }) =>
      goneBell(agent, n, why, { store: notificationDeps().store }),
    )
    .catch(() => undefined);
}

function streamLimits(
  read: () => {
    deliveryStaleHours?: number;
    deliveryStreamSilenceSeconds?: number;
  } | null,
) {
  const or = (get: () => number | undefined, fallback: number) => () => {
    try {
      return get() ?? fallback;
    } catch {
      return fallback;
    }
  };
  const hours = or(() => read()?.deliveryStaleHours, 6);
  const seconds = or(() => read()?.deliveryStreamSilenceSeconds, 75);
  return {
    staleMs: () => hours() * 3_600_000,
    silenceMs: () => seconds() * 1000,
  };
}

type Outcome = Parameters<DeliveryAgents["type"]>[4];

const onceFor = (deliveryId: string): string =>
  `hub-${createHash("sha256").update(deliveryId).digest("hex").slice(0, 24)}`;

export const holdsIn =
  (
    outbox: () => Promise<{
      status(agent: string): {
        id: string;
        state: string;
        handovers: number;
      }[];
    }>,
  ): NonNullable<DeliveryAgents["holds"]> =>
  async (agent, once) =>
    (await outbox())
      .status(agent)
      .some(
        (m) =>
          m.id === onceFor(once) && (m.state !== "failed" || m.handovers > 0),
      );

export const typeFor =
  (
    ops: Pick<typeof import("../agents/agent-ops.js"), "typeIntoAgent">,
    d: Parameters<typeof ops.typeIntoAgent>[0],
  ) =>
  (
    id: string,
    text: string,
    sender?: Sender,
    deliveryId?: string,
    o?: Outcome,
  ) =>
    ops.typeIntoAgent(d, id, text, {
      onDraft: "refuse",
      ...(deliveryId
        ? { deliveryId, onceId: onceFor(o?.once ?? deliveryId) }
        : {}),
      ...(o ? { onSpent: o.onSpent } : {}),
      ...(lastOpts?.log ? { log: lastOpts.log } : {}),
      ...(sender ? { sender } : {}),
    });

const typingFor = (
  ops: typeof import("../agents/agent-ops.js"),
  d: Parameters<typeof ops.typeIntoAgent>[0],
): Pick<DeliveryAgents, "type" | "holds"> => ({
  type: typeFor(ops, d),
  holds: holdsIn(async () =>
    (await import("../outbox/shared.js")).sharedOutbox(d),
  ),
});

export const statesFor = (
  d: Parameters<typeof deliveryState>[0],
  waiting: () => ReadonlySet<string>,
): Required<Pick<DeliveryAgents, "state" | "turnState">> => ({
  state: (id) => deliveryState(d, id, waiting()),
  turnState: (id) => turnState(d, id, waiting()),
});

export function heldItemsFor(
  ops: typeof import("../agents/agent-ops.js"),
  d: Parameters<typeof ops.agentInputState>[0],
  o: StartOpts,
): HeldItems {
  return new HeldItems({
    file: path.join(d.stateDir(), "hub", "held-told.json"),
    exists: (id) => !!readRecord(d.stateDir(), id),
    state: (id) => deliveryState(d, id, o.waiting()),
    type: (id, text) => ops.typeIntoAgent(d, id, text, { onDraft: "refuse" }),
    log: o.log,
  });
}

export function journalDelivery(e: Parameters<typeof appendJournal>[1]): void {
  if (e.outcome === "received" && !e.id.startsWith(LOCAL_PREFIX))
    inboxOutdateAll();
  appendJournal(path.join(getStateDir(), "hub", "deliveries.jsonl"), e);
}

async function ensureLoop(o: StartOpts): Promise<DeliveryLoop> {
  if (loop && pumpTimer) return loop;
  const hub = await import("./hub.js");
  const ops = await import("../agents/agent-ops.js");
  const { webDeps } = await import("../agents/agent-routes.js");
  if (loop && pumpTimer) return loop;
  const d = webDeps();
  const held = heldItemsFor(ops, d, o);
  loop = new DeliveryLoop({
    hub: {
      stream: (lastId, signal) =>
        (async function* () {
          const a = await hubAndToken();
          if (!a)
            throw Object.assign(new Error("not connected"), {
              kind: "refused",
            });
          streamUrl = a.url;
          const res = await hub.hubOpenDeliveryStream(a.url, a.token, lastId, {
            signal,
          });
          yield "";
          yield* tapHeld(chunks(res), (v) => held.take(v));
        })(),
      list: async (after) => {
        const a = await hubAndToken();
        return a ? hub.hubListDeliveries(a.url, a.token, after, held.sink) : [];
      },
      ack: async (id, body) => {
        const a = await hubAndToken();
        if (a) await hub.hubAckDelivery(a.url, a.token, id, body);
      },
    },
    agents: {
      ...statesFor(d, () => o.waiting()),
      ...typingFor(ops, d),
      route: lastRoute,
      turnEnded: async (id, said, since) => recordedTurn(id, said, since),
      ...heldOps(ops),
      instance: agentInstance,
      owns: ownsAgent,
      why: (id) => heldWhyOf(ops, d, id, (x) => o.waitingWhy?.(x) ?? null),
      agentLink: agentDenLink,
      hubTools: (id) => {
        const rec = readRecord(getStateDir(), id);
        return rec && hubToolsFailed(getStateDir(), rec) ? false : null;
      },
    },
    testInstall: fixtureTestInstall,
    gone: ringGone,
    goneKeepMs,
    answered: (agent) => {
      void import("../notifications/notification-service.js")
        .then(({ notificationDeps }) =>
          notificationDeps().attention.answered(agent),
        )
        .catch(() => undefined);
    },
    approved: (dv) => {
      void Promise.all([
        import("../notifications/notification-service.js"),
        import("./hub-approval.js"),
      ])
        .then(([{ notificationDeps }, { settleApproval }]) =>
          settleApproval(dv, {
            approvedAbout: (a, ws, keys, version) =>
              notificationDeps().attention.approvedAbout(a, ws, keys, version),
            log: (l) => o.log(l),
            workspaceOf: (a) => readRecord(getStateDir(), a)?.workspace ?? null,
            owner: () => owner,
            takeLocal: (x) =>
              loop ? loop.takeLocal(x) : Promise.resolve(false),
          }),
        )
        .catch(() => undefined);
    },
    heldNote: (agent, n, waitedMs, why) =>
      heldBell(
        agent,
        n,
        waitedMs,
        why === "draft" ? draftBellAfter(d) : heldBellAfter(why),
        { why },
      ),
    stateTimeoutMs: (o.stateTimeoutSeconds ?? 60) * 1000,
    typeTimeoutMs: (o.typeTimeoutSeconds ?? 120) * 1000,
    answerTimeoutMs: (o.answerMinutes ?? 30) * 60_000,
    noAnswer: (agent, w) => {
      void import("../notifications/notification-service.js")
        .then(({ notificationDeps }) => {
          const rec = readRecord(getStateDir(), agent);
          if (rec)
            notificationDeps().attention.hubNoAnswer(agent, rec.workspace, w);
        })
        .catch(() => undefined);
    },
    owner: () => owner,
    ownerWanted: () => ownerWanted(),
    ackHeld: () => deliveryAckHeld(),
    seen: new SeenDeliveries(
      path.join(getStateDir(), "hub", "deliveries-seen.json"),
      5000,
      {
        onBad: (aside, held, code) =>
          badDeliveryFile(aside, { held, code, log: o.log }),
      },
    ),
    feedSeen: new SeenDeliveries(
      path.join(getStateDir(), "hub", "feed-pointers-seen.json"),
      5000,
      {
        onBad: (aside, held, code) =>
          badDeliveryFile(aside, { held, code, log: o.log }),
      },
    ),
    pasteMaxChars: () => {
      try {
        return embedSettings(readUserConfig()).paste_max_kb * 1024;
      } catch {
        return 256 * 1024;
      }
    },
    queueMaxAgeMs,
    heartbeatMs: o.heartbeatSeconds * 1000,
    pollMs: o.pollSeconds * 1000,
    log: o.log,
    journal: journalDelivery,
    onHealth: (h) => writeDeliveryHealth(healthFile(), h, streamUrl),
    health0: (() => {
      const h0 = readDeliveryHealth(healthFile());
      return {
        lastDeliveryAt: h0?.lastDeliveryAt ?? null,
        cursorAt: h0?.cursorAt ?? null,
      };
    })(),
    ...streamLimits(() => hub.readHubConfig()),
    held: () => {
      void import("./hub-create-routes.js")
        .then((m) => m.settleAllHubCreates())
        .catch(() => undefined);
    },
    finished: (agent, w) => {
      void import("../notifications/notification-service.js").then(
        ({ notificationDeps }) => {
          const rec = readRecord(getStateDir(), agent);
          if (rec)
            notificationDeps().attention.hubFinished(agent, rec.workspace, w);
        },
      );
    },
  });
  const l = loop;
  let pumping = false;
  pumpTimer = setInterval(() => {
    if (pumping) return;
    pumping = true;
    void Promise.allSettled([l.pump(), held.pump()]).finally(
      () => (pumping = false),
    );
  }, PUMP_MS);
  pumpTimer.unref();
  return l;
}

export function noteWhoami(
  w: { features?: readonly string[] } | null | undefined,
): void {
  feedCarries = feedKinds(w?.features);
  ackHeldOn = toolsHeldAck(w?.features).state === "held";
  installInbox = !!w?.features?.includes("inbox.install");
}

export function deliveryAckHeld(): boolean {
  return ackHeldOn;
}

export async function startDeliveries(o: StartOpts): Promise<void> {
  lastOpts = o;
  setLineRelay(relayMessage);
  setLineLanded(relayLanded);
  stopDeliveries();
  const l = await ensureLoop(o);
  const at = await hubAndToken().catch(() => null);
  if (!at) return;
  const hub = await import("./hub.js");
  const askOwner = async (): Promise<void> => {
    if (ownerAsking) return;
    ownerAsking = true;
    ownerAskedAt = Date.now();
    try {
      const a = await hubAndToken();
      if (!a) return;
      const w = await hub.hubWhoami(a.url, a.token);
      owner = {
        ...(w.personId ? { ownerId: w.personId } : {}),
        ...(w.login ? { ownerLogin: w.login } : {}),
        ...(w.company?.name ? { company: w.company.name } : {}),
        authorUnconfirmed: () => !hubTellsAgents(a.url),
      };
      feedCarries = feedKinds(w.features);
      void syncAgentGrant(a.url);
      noteWhoami(w);
    } catch {
      /* empty */
    } finally {
      ownerAsking = false;
    }
  };
  ownerWanted = () => {
    if (Date.now() - ownerAskedAt >= o.pollSeconds * 1000) void askOwner();
  };
  owner = null;
  loop?.ownerReset();
  ackHeldOn = false;
  ownerAskedAt = 0;
  await askOwner();
  startHubNotes(o.log);
  let settings: InboxSettings = await inboxSettings();
  inbox ??= new InboxWatcher({
    fetchInbox: async (agent) => {
      const a = await hubAndToken();
      if (!a) throw new Error("not connected");
      return hub.hubInbox(a.url, a.token, agent);
    },
    agents: () =>
      listRecords(getStateDir())
        .filter((r) => !isServerScope(r.workspace))
        .map((r) => r.id),
    loop: l,
    owner: () => owner,
    feedCarries: () => feedCarries,
    streamHealthy: () => streamHealthy(l.health(), Date.now()),
    installRead: () => installInbox,
    fetchInstall: async (after) => {
      const a = await hubAndToken();
      if (!a) throw new Error("not connected");
      const { hubInboxInstall } = await import("./hub-inbox-install.js");
      return hubInboxInstall(a.url, a.token, after);
    },
    settings: () => settings,
    stateFile: path.join(getStateDir(), "hub", "inbox-watch.json"),
    log: o.log,
  });
  const w = inbox;
  setInboxSource(w);
  inboxTimer = setInterval(() => {
    void inboxSettings()
      .then((v) => (settings = v))
      .then(() => w.tick())
      .catch(() => undefined);
  }, PUMP_MS);
  inboxTimer.unref();
  const c = (ctl = new AbortController());
  startDeliveryAlert(l);
  void l
    .run(c.signal)
    .catch((e) =>
      o.log(
        `hub deliveries stopped: ${String((e as Error)?.message ?? e).slice(0, 200)}`,
      ),
    );
}

export async function relayMessage(dv: Delivery): Promise<boolean> {
  if (!lastOpts) return false;
  const l = await ensureLoop(lastOpts);
  return l.takeLocal(dv);
}

export function relayLanded(id: string): boolean {
  return loop?.landedLocal(id) ?? false;
}

export function relaySeen(id: string): boolean {
  return loop?.seenLocal(id) ?? false;
}

export function relayHolds(id: string): boolean {
  return loop?.holds(id) ?? false;
}

export function relayedWaiting(agent: string): number {
  return loop?.work(agent)?.queued ?? 0;
}

export function restartDeliveries(): void {
  if (lastOpts) void startDeliveries(lastOpts);
}
