import type { JournalEntry } from "./hub-delivery-journal.js";
import { HeldWaits, isQueued, waitedSeconds } from "./held-wait.js";
import { redactSecrets } from "../secrets/redact.js";
import {
  ackBody,
  deliveryRaw,
  cleanBody,
  deliveryText,
  EMBED_PREFIX,
  FEED_PREFIX,
  heldIdsIn,
  isApproval,
  isOwner,
  mayBeApproval,
  LOCAL_PREFIX,
  parseDelivery,
  SseReader,
  toolsHeldAck,
  ACK_HELD_FEATURE,
  TROUBLE_TEXT,
  troubleOf,
  type AckState,
  type Delivery,
  type DeliveryHealth,
  type DeliveryOwner,
  type ReadOpts,
  type DeliveryTrouble,
  type SeenDeliveries,
} from "./hub-delivery.js";

const EARLY_MAX = 500;

export type AgentState = "missing" | "stopped" | "busy" | "idle";

export interface DeliveryHub {
  stream(lastId: string | null, signal: AbortSignal): AsyncIterable<string>;
  list(after: string | null): Promise<unknown[]>;
  ack(id: string, body: Record<string, unknown>): Promise<void>;
}

export interface DeliveryAgents {
  state(agent: string): Promise<AgentState>;
  type(agent: string, text: string): Promise<boolean>;
  notAtPrompt?(agent: string): boolean;
  why?(agent: string): Promise<HeldCode | null>;
  hubTools?(agent: string): boolean | null;
}

export type HeldWhy = "not_at_prompt";

export const HELD_CODES = [
  "busy",
  "not_at_prompt",
  "trust",
  "permission",
  "approval",
  "paused",
  "stopped",
  "owner",
  "unread",
  "draft",
  "hub_tools",
] as const;
export type HeldCode = (typeof HELD_CODES)[number];

export const HELD_WORDS: Record<HeldCode, string> = {
  busy: "the agent is busy with a turn",
  not_at_prompt:
    "the agent's turn is over, but its input prompt isn't on its screen yet",
  trust: "a question about trusting its folder is on its screen",
  permission: "a permission question is on its screen",
  approval: "it waits for its person to Allow a change",
  paused: "it is paused after a compaction loop until its person goes on",
  stopped: "the agent isn't running; typed when it next runs",
  owner: "still asking Hub who its person is; typed once Hub answers",
  unread: "couldn't read the agent's state in time; trying again",
  draft:
    "its person is typing a message to it; typed once they send or clear it",
  hub_tools: "its Hub tools didn't load; typed once it restarts",
};

export type GoneWhy = "agent_removed" | "no_agent";

export interface NotDelivered {
  id: string;
  agent: string;
  why: GoneWhy;
  at: number;
  url: string;
}

interface Gone {
  dv: Delivery;
  why: GoneWhy;
  at: number;
  told: boolean;
}

type Acked = "ok" | "gone" | "failed";

export const ACK_WORDS = {
  agent_removed: "the agent was removed before it got this",
  no_agent: "this install has no agent with that id",
  stopped: "the agent stopped before it finished",
  noAnswer: "typed in; no answer yet",
} as const;

const LATE = Symbol("late");

export interface DeliveryLoopDeps {
  hub: DeliveryHub;
  agents: DeliveryAgents;
  ackHeld?: () => boolean;
  owner: () => DeliveryOwner | null;
  ownerWanted?: () => void;
  seen: SeenDeliveries;
  feedSeen?: SeenDeliveries;
  pasteMaxChars?: () => number;
  heartbeatMs?: number;
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  retryMs?: { first: number; max: number };
  pollMs?: number;
  log?: (line: string) => void;
  held?: (dv: Delivery) => void;
  heldNote?: (
    agent: string,
    n: number,
    waitedMs: number,
    why?: HeldCode,
  ) => void;
  stateTimeoutMs?: number;
  typeTimeoutMs?: number;
  answerTimeoutMs?: number;
  noAnswer?: (
    agent: string,
    w: { count: number; minutes: number; artifact?: string; url?: string },
  ) => void;
  answered?: (agent: string) => void;
  testInstall?: () => boolean;
  approved?: (dv: Delivery) => void;
  journal?: (e: JournalEntry) => void;
  finished?: (
    agent: string,
    w: { count: number; artifact?: string; url?: string },
  ) => void;
  onHealth?: (h: DeliveryHealth) => void;
  health0?: { lastDeliveryAt?: number | null; cursorAt?: number | null };
  gone?: (agent: string, n: number, why: GoneWhy) => void;
  goneKeepMs?: () => number;
  staleMs?: () => number;
  silenceMs?: () => number;
}

const SHORT_LIFE_MS = 5_000;
const HEALTH_EVERY_MS = 60_000;

export interface AgentHubWork {
  working: number;
  queued: number;
  artifact?: string;
  url?: string;
  held?: HeldWhy;
}

interface Active {
  ids: string[];
  artifact?: string;
  url?: string;
  sawBusy: boolean;
  typedAt: number;
  lastBeat: number;
}

const NO_START_MS = 2 * 60_000;

const heldWhy = new WeakMap<Delivery, string>();

function parseHeld(r: unknown, opts: ReadOpts): Delivery | null {
  const dv = parseDelivery(r, opts);
  if (!dv) return null;
  const why = (r as { held_reason?: unknown }).held_reason;
  if (typeof why === "string") heldWhy.set(dv, why.slice(0, 300));
  const text = (r as { text?: unknown }).text;
  if (dv.id.startsWith(LOCAL_PREFIX) && typeof text === "string")
    dv.text = text.slice(0, 40_000);
  return dv;
}

export class DeliveryLoop {
  private readonly queue = new Map<string, Delivery[]>();
  private readonly active = new Map<string, Active>();
  private readonly states = new Map<string, AckState>();
  private readonly waits = new HeldWaits();
  private readonly jmeta = new Map<
    string,
    Omit<JournalEntry, "at" | "id" | "outcome">
  >();
  private readonly heldLogged = new Map<string, string>();

  private note(
    id: string,
    outcome: JournalEntry["outcome"],
    dv?: Delivery,
    why?: string,
  ): void {
    if (!this.d.journal) return;
    if (dv && !this.jmeta.has(id))
      this.jmeta.set(id, {
        agent: dv.agent,
        ...(dv.kind ? { kind: dv.kind } : {}),
        ...(dv.version !== undefined ? { version: dv.version } : {}),
        ...(dv.thread.id ? { thread: dv.thread.id } : {}),
        ...(dv.thread.url ? { url: dv.thread.url } : {}),
        ...(heldIdsIn(dv.body).length ? { held: heldIdsIn(dv.body) } : {}),
      });
    const m = this.jmeta.get(id) ?? { agent: dv?.agent ?? "" };
    try {
      this.d.journal({
        at: new Date(this.now()).toISOString(),
        id,
        outcome,
        ...m,
        ...(why ? { why } : {}),
      });
    } catch {
      /* empty */
    }
    if (
      outcome === "done" ||
      outcome === "failed" ||
      outcome === "no-answer" ||
      outcome === "refused" ||
      outcome === "passed"
    ) {
      this.jmeta.delete(id);
      this.heldLogged.delete(id);
    }
  }

  private approvalLater: Delivery[] = [];
  private earlyDropSaid = false;
  private readonly superseded = new Set<string>();
  private readonly heldReason = new Map<string, string>();
  private readonly unclaimed = new Set<string>();
  private gone: Gone[] = [];
  private goneToldAt = Number.NEGATIVE_INFINITY;
  private readonly replaced = new Map<string, string[]>();
  private readonly typing = new Set<string>();
  private readonly threadsAt = new Map<string, number>();
  private readonly waitSaid = new Set<string>();
  private readonly notAtPrompt = new Map<string, number>();
  private readonly heldCode = new Map<string, HeldCode>();
  private readonly heldSince = new Map<string, number>();
  private readonly inflight = new Set<string>();
  private readonly unread = new Set<string>();
  private persisted = "null";
  private readonly hb: number;
  private readonly stateMs: number;
  private readonly typeMs: number;
  private readonly answerMs: number;
  private readonly now: () => number;

  private readonly h: DeliveryHealth;
  private healthSaid = "";
  private healthOkSaid = 0;
  private readonly troubleSaid = new Set<DeliveryTrouble>();
  private pollSaid = "";
  private staleCheckedAt = Number.NEGATIVE_INFINITY;
  private staleGap = 0;

  private readOpts(): ReadOpts {
    try {
      return { testInstall: this.d.testInstall?.() === true };
    } catch {
      return { testInstall: false };
    }
  }

  constructor(private readonly d: DeliveryLoopDeps) {
    this.hb = d.heartbeatMs ?? 15_000;
    this.stateMs = d.stateTimeoutMs ?? 60_000;
    this.typeMs = d.typeTimeoutMs ?? 120_000;
    this.answerMs = d.answerTimeoutMs ?? 30 * 60_000;
    this.now = d.now ?? Date.now;
    this.h = {
      since: this.now(),
      streamOpen: false,
      lastOkAt: null,
      lastDeliveryAt: d.health0?.lastDeliveryAt ?? null,
      trouble: null,
      troubleAt: null,
      streamSince: null,
      lastPoll: null,
      cursorAt: d.health0?.cursorAt ?? this.now(),
      stale: null,
    };
    this.restore();
  }

  health(): DeliveryHealth {
    return { ...this.h };
  }

  private healthChanged(): void {
    const key = JSON.stringify([
      this.h.since,
      this.h.streamOpen,
      this.h.trouble,
      this.h.lastDeliveryAt,
      this.h.cursorAt,
      this.h.stale?.waiting ?? null,
      this.h.lastPoll ? [this.h.lastPoll.ok, this.h.lastPoll.count] : null,
    ]);
    const ok = this.h.lastOkAt ?? 0;
    if (key === this.healthSaid && ok - this.healthOkSaid < HEALTH_EVERY_MS)
      return;
    this.healthSaid = key;
    this.healthOkSaid = ok;
    try {
      this.d.onHealth?.(this.health());
    } catch {
      /* empty */
    }
  }

  private readOk(how: "list" | "open" | "bytes"): void {
    this.h.lastOkAt = this.now();
    this.h.trouble = null;
    this.h.troubleAt = null;
    const keep: DeliveryTrouble[] =
      how === "list"
        ? ["refused", "closed", "silent"]
        : how === "open"
          ? ["closed", "silent"]
          : [];
    for (const t of [...this.troubleSaid])
      if (!keep.includes(t)) this.troubleSaid.delete(t);
    this.healthChanged();
  }

  private troubled(t: DeliveryTrouble, why: string): void {
    this.h.trouble = t;
    this.h.troubleAt = this.now();
    if (!this.troubleSaid.has(t)) {
      this.troubleSaid.add(t);
      this.d.log?.(`hub deliveries: ${why.slice(0, 200)}`);
    }
    this.healthChanged();
  }

  private streamIs(open: boolean): void {
    if (this.h.streamOpen === open) return;
    this.h.streamOpen = open;
    if (open) {
      this.h.streamSince = this.now();
      this.d.log?.("hub deliveries: the comment stream opened");
    } else {
      const lived = this.now() - (this.h.streamSince ?? this.now());
      this.h.streamSince = null;
      this.d.log?.(
        `hub deliveries: the comment stream closed after ${Math.round(lived / 1000)}s`,
      );
    }
    this.healthChanged();
  }

  private cursorTo(id: string): void {
    this.d.seen.setLast(id);
    this.h.cursorAt = this.now();
    this.staleGap = 0;
    if (this.h.stale) {
      this.h.stale = null;
      this.d.log?.("hub deliveries: the comment cursor moved again");
    }
    this.healthChanged();
  }

  private notePoll(r: { list: unknown[] } | { error: string }): void {
    const at = this.now();
    if ("error" in r) {
      this.h.lastPoll = {
        at,
        ok: false,
        error: redactSecrets(r.error).slice(0, 200),
      };
      this.pollSaid = "error";
      this.healthChanged();
      return;
    }
    const n = r.list.length;
    const lastId =
      (n ? parseDelivery(r.list[n - 1], this.readOpts())?.id : null) ??
      this.d.seen.last ??
      null;
    this.h.lastPoll = { at, ok: true, count: n, lastId };
    const key = n ? `${n}:${lastId}` : "none";
    if (key !== this.pollSaid) {
      this.pollSaid = key;
      this.d.log?.(
        n
          ? `hub deliveries: the comment list answered: ${n}, last ${lastId}`
          : "hub deliveries: the comment list answered: none waiting",
      );
    }
    this.healthChanged();
  }

  private async checkStale(): Promise<void> {
    const ms = this.d.staleMs?.() ?? 0;
    const poll = this.d.pollMs ?? 30_000;
    const now = this.now();
    if (!(ms > 0) || now - (this.h.cursorAt ?? now) < ms) return;
    if (this.h.streamSince == null || now - this.h.streamSince < poll) return;
    if (now - this.staleCheckedAt < (this.staleGap || poll)) return;
    this.staleCheckedAt = now;
    const backOff = () =>
      (this.staleGap = Math.min(
        (this.staleGap || poll) * 2,
        Math.max(ms / 6, 10 * 60_000),
      ));
    let list: unknown[];
    try {
      list = await this.d.hub.list(this.d.seen.last);
    } catch (e) {
      this.notePoll({ error: String((e as Error)?.message ?? e) });
      backOff();
      return;
    }
    this.notePoll({ list });
    if (list.length) this.staleGap = 0;
    else backOff();
    if (!list.length) {
      if (this.h.stale) ((this.h.stale = null), this.healthChanged());
      return;
    }
    if (!this.h.stale) {
      this.h.stale = { since: now, waiting: list.length };
      const hours = Math.round((now - (this.h.cursorAt ?? now)) / 3_600_000);
      this.d.log?.(
        `hub deliveries: the comment cursor hasn't moved for ${hours}h with the stream open; ${list.length} waiting in Hub's list`,
      );
    } else this.h.stale.waiting = list.length;
    this.healthChanged();
  }

  private restore(): void {
    this.persisted = JSON.stringify(this.d.seen.held ?? null);
    const h = this.d.seen.held as {
      queue?: Record<string, unknown[]>;
      active?: Record<string, Partial<Active>>;
      gone?: unknown[];
    } | null;
    if (!h || typeof h !== "object") return;
    for (const r of Array.isArray(h.gone) ? h.gone : []) {
      const dv = parseHeld(r, this.readOpts());
      const g = r as { why?: unknown; at?: unknown; told?: unknown };
      if (!dv || typeof g.at !== "number") continue;
      if (g.why !== "agent_removed" && g.why !== "no_agent") continue;
      this.gone.push({ dv, why: g.why, at: g.at, told: g.told === true });
    }
    for (const [agent, list] of Object.entries(h.queue ?? {})) {
      if (!Array.isArray(list)) continue;
      const q = list
        .map((r) => parseHeld(r, this.readOpts()))
        .filter((x): x is Delivery => !!x && x.agent === agent);
      for (const dv of q) {
        const why = heldWhy.get(dv);
        if (why) this.heldReason.set(dv.id, why);
        if (why === HELD_WORDS.stopped) this.unclaimed.add(dv.id);
      }
      if (q.length) this.queue.set(agent, q);
    }
    for (const list of Object.values(h.queue ?? {}))
      for (const r of Array.isArray(list) ? list : []) {
        const x = r as { id?: unknown; unclaimed?: unknown };
        if (x?.unclaimed === true && typeof x.id === "string")
          this.unclaimed.add(x.id);
      }
    for (const [agent, a] of Object.entries(h.active ?? {})) {
      if (!a || !Array.isArray(a.ids) || !a.ids.length) continue;
      const ids = a.ids.filter((x): x is string => typeof x === "string");
      const typedAt = typeof a.typedAt === "number" ? a.typedAt : this.now();
      this.active.set(agent, {
        ids,
        ...(typeof a.artifact === "string" ? { artifact: a.artifact } : {}),
        ...(typeof a.url === "string" ? { url: a.url } : {}),
        sawBusy: a.sawBusy === true,
        typedAt,
        lastBeat: this.now(),
      });
      for (const id of ids) this.states.set(id, "working");
    }
    for (const [agent, q] of this.queue)
      this.d.log?.(
        `hub delivery: restored ${q.length} held Hub item${q.length === 1 ? "" : "s"} for ${agent}; typed when it's idle`,
      );
    for (const [agent, a] of this.active)
      this.d.log?.(
        `hub delivery: restored ${a.ids.length} typed Hub item${a.ids.length === 1 ? "" : "s"} for ${agent}; done when its turn ends`,
      );
  }

  private persist(): void {
    const queue: Record<string, unknown[]> = {};
    for (const [a, q] of this.queue)
      if (q.length)
        queue[a] = q.map((dv) => {
          const why = this.heldReason.get(dv.id);
          return {
            ...deliveryRaw(dv),
            ...(why ? { held_reason: why } : {}),
            ...(this.unclaimed.has(dv.id) ? { unclaimed: true } : {}),
          };
        });
    const active: Record<string, Active> = {};
    for (const [a, v] of this.active) active[a] = v;
    const gone = this.gone.map(({ dv, why, at, told }) => ({
      ...deliveryRaw(dv),
      why,
      at,
      told,
    }));
    const empty =
      !Object.keys(queue).length && !Object.keys(active).length && !gone.length;
    const next = empty
      ? null
      : { queue, active, ...(gone.length ? { gone } : {}) };
    const key = JSON.stringify(next);
    if (key === this.persisted) return;
    this.persisted = key;
    this.d.seen.setHeld(next);
  }

  work(agent: string): AgentHubWork | null {
    const a = this.active.get(agent);
    const q = this.queue.get(agent)?.length ?? 0;
    if (!a && !q) return null;
    const first = a ?? undefined;
    const next = this.queue.get(agent)?.[0];
    return {
      working: a?.ids.length ?? 0,
      queued: q,
      ...(q &&
      (this.notAtPrompt.has(agent) ||
        this.heldCode.get(agent) === "not_at_prompt")
        ? { held: "not_at_prompt" as const }
        : {}),
      ...((first?.artifact ?? next?.thread.artifact)
        ? { artifact: first?.artifact ?? next?.thread.artifact }
        : {}),
      ...((first?.url ?? next?.thread.url)
        ? { url: first?.url ?? next?.thread.url }
        : {}),
    };
  }

  private async ack(
    id: string,
    state: AckState,
    o: { reason?: string; version?: number; code?: string } = {},
  ): Promise<Acked> {
    if (this.superseded.has(id)) return "gone";
    if (id.startsWith(LOCAL_PREFIX)) {
      this.states.set(id, state);
      return "ok";
    }
    for (const old of this.replaced.get(id) ?? [])
      await this.ack(old, state, o);
    this.states.set(id, state);
    try {
      await this.d.hub.ack(id, ackBody(state, o));
      return "ok";
    } catch (e) {
      const sup = (e as { status?: number; body?: Record<string, unknown> })
        ?.body?.superseded_by;
      if (
        (e as { status?: number })?.status === 410 &&
        typeof sup === "string"
      ) {
        this.drop(id);
        this.d.log?.(
          `hub delivery ${id}: ${sup === "withdrawn" ? "withdrawn on Hub" : sup === "rerouted" ? "rerouted on Hub" : `sent again as ${sup.slice(0, 64)}`}: dropped`,
        );
        return "gone";
      }
      if ((e as { status?: number })?.status === 404) {
        this.drop(id);
        this.d.log?.(`hub delivery ${id}: not on Hub (404): dropped`);
        return "gone";
      }
      this.d.log?.(
        `hub delivery ${id}: ack ${state} failed: ${String((e as Error)?.message ?? e).slice(0, 200)}`,
      );
      return "failed";
    }
  }

  private drop(id: string): void {
    this.superseded.add(id);
    this.heldReason.delete(id);
    this.unclaimed.delete(id);
    for (const [agent, q] of this.queue) {
      const left = q.filter((dv) => dv.id !== id);
      if (left.length === q.length) continue;
      if (left.length) this.queue.set(agent, left);
      else this.queue.delete(agent);
    }
    for (const [agent, act] of this.active) {
      if (!act.ids.includes(id)) continue;
      act.ids = act.ids.filter((x) => x !== id);
      if (!act.ids.length) this.active.delete(agent);
    }
    this.persist();
  }

  async take(raw: unknown): Promise<void> {
    const dv = parseDelivery(raw, this.readOpts());
    if (!dv) return;
    if (this.d.seen.has(dv.id) || this.states.has(dv.id)) {
      this.note(dv.id, "repeat", dv);
      const st = this.states.get(dv.id);
      const why = this.heldReason.get(dv.id);
      if (st)
        await this.ack(
          dv.id,
          st,
          (st === "queued" || st === "held") && why ? { reason: why } : {},
        );
      return;
    }
    this.h.lastDeliveryAt = this.now();
    this.healthChanged();
    this.note(dv.id, "received", dv);
    if (dv.kind === "held") {
      try {
        this.d.held?.(dv);
      } catch {
        /* empty */
      }
    }
    this.checkApproval(dv);
    const at = Date.parse(dv.createdAt);
    if (dv.thread.id && Number.isFinite(at))
      this.threadsAt.set(
        dv.thread.id,
        Math.max(at, this.threadsAt.get(dv.thread.id) ?? 0),
      );
    await this.hold(dv);
  }

  async takeLocal(dv: Delivery): Promise<boolean> {
    if (!dv.id.startsWith(LOCAL_PREFIX)) return false;
    if (this.seenOf(dv.id).has(dv.id) || this.states.has(dv.id)) return false;
    if ((await this.stateOf(dv.agent)) === "missing") return false;
    this.note(dv.id, "received", dv);
    return this.hold(dv).then(() => true);
  }

  seenLocal(id: string): boolean {
    return this.seenOf(id).has(id);
  }

  landedLocal(id: string): boolean {
    return (
      this.seenLocal(id) &&
      !isQueued(this.queue, id) &&
      !this.gone.some((g) => g.dv.id === id)
    );
  }

  passLocal(id: string): void {
    if (!id.startsWith(LOCAL_PREFIX)) return;
    this.seenOf(id).add(id);
    this.note(id, "passed");
  }

  coveredThread(thread: string, at: number): boolean {
    const t = this.threadsAt.get(thread);
    return t !== undefined && t >= at;
  }

  private seenOf(id: string): SeenDeliveries {
    return id.startsWith(FEED_PREFIX) && this.d.feedSeen
      ? this.d.feedSeen
      : this.d.seen;
  }

  holds(id: string): boolean {
    for (const q of this.queue.values())
      if (q.some((dv) => dv.id === id)) return true;
    for (const a of this.active.values()) if (a.ids.includes(id)) return true;
    return false;
  }

  private async hold(dv: Delivery): Promise<void> {
    const same = (a: Delivery) =>
      !dv.id.startsWith(LOCAL_PREFIX) &&
      !a.id.startsWith(LOCAL_PREFIX) &&
      a.thread.id === dv.thread.id &&
      a.kind === dv.kind &&
      a.version === dv.version &&
      a.author.id === dv.author.id &&
      a.body === dv.body &&
      (a.forwarded?.body ?? "") === (dv.forwarded?.body ?? "");
    const q = (this.queue.get(dv.agent) ?? []).filter((a) => {
      if (a.id === dv.id) return false;
      if (!same(a)) return true;
      this.replaced.set(dv.id, [...(this.replaced.get(dv.id) ?? []), a.id]);
      this.note(a.id, "replaced", a);
      this.d.log?.(
        `hub delivery ${dv.id}: repeats held ${a.id} for ${dv.agent} (Hub's Try again): typed once`,
      );
      return false;
    });
    q.push(dv);
    this.queue.set(dv.agent, q);
    this.persist();
    this.seenOf(dv.id).add(dv.id);
    const s = await this.stateOf(dv.agent);
    if (!this.queue.get(dv.agent)?.includes(dv)) return;
    if (s === "missing") return this.giveUp(dv.agent, [dv], "no_agent");
    if (s === "stopped") await this.ackHeld([dv], "stopped");
    await this.pumpAgent(dv.agent, s);
  }

  private async giveUp(
    agent: string,
    items: Delivery[],
    why: GoneWhy,
  ): Promise<void> {
    const left = (this.queue.get(agent) ?? []).filter(
      (dv) => !items.includes(dv),
    );
    if (left.length) this.queue.set(agent, left);
    else this.queue.delete(agent);
    for (const dv of items) {
      this.gone.push({ dv, why, at: this.now(), told: false });
      this.heldReason.delete(dv.id);
      this.unclaimed.delete(dv.id);
      this.note(dv.id, "refused", dv, why);
    }
    this.persist();
    try {
      this.d.gone?.(
        agent,
        this.gone.filter((g) => g.dv.agent === agent && g.why === why).length,
        why,
      );
    } catch {
      /* empty */
    }
    await this.tellGone(items);
  }

  private async tellGone(only?: Delivery[]): Promise<void> {
    for (const g of [...this.gone]) {
      if (g.told || (only && !only.includes(g.dv))) continue;
      const r = await this.ack(g.dv.id, "refused", {
        code: g.why,
        reason: ACK_WORDS[g.why],
      });
      if (r !== "failed") g.told = true;
    }
    this.persist();
  }

  private async tendGone(): Promise<void> {
    const keep = this.d.goneKeepMs?.() ?? 0;
    const now = this.now();
    if (keep > 0) {
      const left = this.gone.filter((g) => now - g.at < keep);
      if (left.length !== this.gone.length) {
        this.gone = left;
        this.persist();
      }
    }
    if (!this.gone.some((g) => !g.told)) return;
    if (now - this.goneToldAt < (this.d.pollMs ?? 30_000)) return;
    this.goneToldAt = now;
    await this.tellGone();
  }

  notDelivered(): NotDelivered[] {
    return this.gone.map(({ dv, why, at }) => ({
      id: dv.id,
      agent: dv.agent,
      why,
      at,
      url: dv.thread.url,
    }));
  }

  private async claim(q: Delivery[]): Promise<Delivery[]> {
    const mine: Delivery[] = [];
    for (const dv of [...q]) {
      if (!this.unclaimed.has(dv.id) || dv.id.startsWith(LOCAL_PREFIX)) {
        mine.push(dv);
        continue;
      }
      const r = await this.ack(dv.id, "queued", { code: "claim" });
      if (r === "failed") break;
      if (r === "gone") continue;
      this.unclaimed.delete(dv.id);
      mine.push(dv);
    }
    return mine;
  }

  private checkApproval(dv: Delivery): void {
    const o = this.d.owner();
    if (!o) {
      if (!mayBeApproval(dv)) return;
      if (this.approvalLater.length < EARLY_MAX) this.approvalLater.push(dv);
      else if (!this.earlyDropSaid) {
        this.earlyDropSaid = true;
        this.d.log?.(
          `hub delivery: early approval ${dv.id} dropped: ${EARLY_MAX} already wait for Den to learn its person`,
        );
      }
      return;
    }
    if (!isApproval(dv, o)) return;
    try {
      this.d.approved?.(dv);
    } catch {
      /* empty */
    }
  }

  ownerReset(): void {
    this.approvalLater = [];
    this.earlyDropSaid = false;
  }

  async pump(): Promise<void> {
    if (this.approvalLater.length) {
      if (this.d.owner()) {
        const later = this.approvalLater;
        this.approvalLater = [];
        for (const dv of later) this.checkApproval(dv);
      } else this.d.ownerWanted?.();
    }
    await this.tendGone();
    const agents = new Set([...this.queue.keys(), ...this.active.keys()]);
    await Promise.all([...agents].map((a) => this.pumpAgent(a)));
  }

  private within<T>(p: Promise<T>, ms: number): Promise<T | typeof LATE> {
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve(LATE), ms);
      (t as { unref?: () => void }).unref?.();
      p.then(
        (v) => (clearTimeout(t), resolve(v)),
        () => (clearTimeout(t), resolve(LATE)),
      );
    });
  }

  private async stateOf(agent: string): Promise<AgentState> {
    const s = await this.within(this.d.agents.state(agent), this.stateMs);
    if (s !== LATE) {
      this.unread.delete(agent);
      return s;
    }
    if (!this.unread.has(agent))
      this.d.log?.(
        `hub delivery: couldn't read ${agent}'s state in ${Math.round(this.stateMs / 1000)}s; held, tried again`,
      );
    this.unread.add(agent);
    return "busy";
  }

  private async pumpAgent(agent: string, known?: AgentState): Promise<void> {
    if (this.inflight.has(agent)) return;
    this.inflight.add(agent);
    const run = (async () => {
      const s = known ?? (await this.stateOf(agent));
      await this.pumpOne(agent, s);
    })()
      .catch((e) =>
        this.d.log?.(
          `hub delivery: ${agent}: ${String((e as Error)?.message ?? e).slice(0, 200)}`,
        ),
      )
      .finally(() => this.inflight.delete(agent));
    await this.within(run, this.stateMs * 2 + this.typeMs);
  }

  private async pumpOne(agent: string, s: AgentState): Promise<void> {
    if (this.typing.has(agent)) return;
    try {
      await this.pumpOneNow(agent, s);
    } finally {
      this.noteHeld(agent, s);
      this.persist();
    }
  }

  private noteHeld(agent: string, s: AgentState): void {
    const q = this.queue.get(agent)?.length ?? 0;
    const code = q > 0 ? this.heldCode.get(agent) : undefined;
    const away =
      q > 0 &&
      s === "busy" &&
      !this.active.has(agent) &&
      (this.d.agents.notAtPrompt?.(agent) === true || code === "not_at_prompt");
    const since = this.notAtPrompt.get(agent);
    if (away) {
      if (since === undefined) {
        this.notAtPrompt.set(agent, this.now());
        this.d.log?.(
          `hub delivery: holding ${q} item${q === 1 ? "" : "s"} for ${agent}: it isn't at its prompt`,
        );
      }
    } else if (since !== undefined) this.notAtPrompt.delete(agent);
    const heldAt = this.heldSince.get(agent);
    try {
      if (code && !this.active.has(agent)) {
        const at = heldAt ?? this.now();
        if (heldAt === undefined) this.heldSince.set(agent, at);
        this.d.heldNote?.(agent, q, this.now() - at, code);
      } else if (heldAt !== undefined) {
        this.heldSince.delete(agent);
        this.heldCode.delete(agent);
        this.d.heldNote?.(agent, 0, 0);
      }
    } catch {
      /* empty */
    }
  }

  private async pumpOneNow(agent: string, s: AgentState): Promise<void> {
    const now = this.now();
    const act = this.active.get(agent);
    if (act && now - act.typedAt >= this.answerMs && s !== "idle") {
      this.active.delete(agent);
      for (const id of act.ids) this.note(id, "no-answer");
      const minutes = Math.round((now - act.typedAt) / 60_000);
      for (const id of act.ids)
        await this.ack(id, "delivered", {
          reason: ACK_WORDS.noAnswer,
        });
      this.d.log?.(
        `hub delivery: ${act.ids.length} Hub item${act.ids.length === 1 ? "" : "s"} typed into ${agent} ${minutes} min ago, no answer yet: its next ones go on`,
      );
      const hubIds = act.ids.filter((id) => !id.startsWith(LOCAL_PREFIX));
      try {
        if (hubIds.length)
          this.d.noAnswer?.(agent, {
            count: hubIds.length,
            minutes,
            ...(act.artifact ? { artifact: act.artifact } : {}),
            ...(act.url ? { url: act.url } : {}),
          });
      } catch {
        /* empty */
      }
    } else if (act) {
      if (s === "busy") {
        act.sawBusy = true;
        if (now - act.lastBeat >= this.hb) {
          act.lastBeat = now;
          for (const id of act.ids) await this.ack(id, "working");
        }
        return;
      }
      if (s === "idle" && (act.sawBusy || now - act.typedAt >= NO_START_MS)) {
        this.active.delete(agent);
        for (const id of act.ids) this.note(id, "done");
        for (const id of act.ids) await this.ack(id, "done");
        const hubIds = act.ids.filter((id) => !id.startsWith(EMBED_PREFIX));
        try {
          if (hubIds.length)
            this.d.finished?.(agent, {
              count: hubIds.length,
              ...(act.artifact ? { artifact: act.artifact } : {}),
              ...(act.url ? { url: act.url } : {}),
            });
        } catch {
          /* empty */
        }
      } else if (s === "stopped" || s === "missing") {
        this.active.delete(agent);
        for (const id of act.ids) this.note(id, "failed");
        for (const id of act.ids)
          await this.ack(id, "failed", {
            reason: ACK_WORDS.stopped,
          });
        return;
      } else return;
    }
    const waiting = this.queue.get(agent);
    if (!waiting?.length) {
      this.queue.delete(agent);
      return;
    }
    if (s === "missing") {
      await this.giveUp(agent, [...waiting], "agent_removed");
      return;
    }
    if (s === "stopped") {
      await this.ackHeld(waiting, "stopped");
      return;
    }
    let q = waiting;
    let toolsHeld: Delivery[] = [];
    if (this.d.agents.hubTools?.(agent) === false) {
      toolsHeld = waiting.filter((dv) => !dv.id.startsWith(LOCAL_PREFIX));
      if (toolsHeld.length) {
        await this.ackHeld(toolsHeld, "hub_tools");
        q = waiting.filter((dv) => dv.id.startsWith(LOCAL_PREFIX));
        if (!q.length) return;
      }
    }
    if (s !== "idle") {
      let why: HeldCode | null = null;
      if (this.unread.has(agent)) why = "unread";
      else {
        const w = this.d.agents.why
          ? await this.within(this.d.agents.why(agent), this.stateMs)
          : null;
        why = w === LATE ? null : w;
      }
      await this.ackHeld(
        q,
        why ??
          (this.d.agents.notAtPrompt?.(agent) === true
            ? "not_at_prompt"
            : "busy"),
      );
      if (!this.waitSaid.has(agent)) {
        this.waitSaid.add(agent);
        this.d.log?.(
          `hub delivery: holding ${q.length} Hub item${q.length === 1 ? "" : "s"} for ${agent}: it is busy or waiting on its person`,
        );
      }
      return;
    }
    const o = this.d.owner();
    if (!o && q.some((dv) => dv.text === undefined)) {
      this.d.ownerWanted?.();
      await this.ackHeld(q, "owner");
      return;
    }
    q = await this.claim(q);
    if (!q.length) {
      this.heldCode.delete(agent);
      return;
    }
    const all = q.map((dv) => dv.text ?? deliveryText(dv, o!));
    let n = q.length;
    const cap = this.d.pasteMaxChars?.() ?? 0;
    if (cap > 0) {
      let total = 0;
      n = 0;
      while (n < q.length && (n === 0 || total + all[n].length <= cap))
        total += all[n++].length;
    }
    const batch = q.slice(0, n);
    const texts = all.slice(0, n);
    const relayed = batch.some((dv) => dv.id.startsWith(EMBED_PREFIX));
    const text =
      batch.length === 1
        ? texts[0]
        : [
            `${batch.length} ${relayed ? "messages" : "Hub comments"}:`,
            ...texts,
          ].join("\n\n---\n\n");
    const keep = (this.queue.get(agent) ?? []).filter(
      (dv) => !batch.includes(dv),
    );
    if (keep.length) this.queue.set(agent, keep);
    else this.queue.delete(agent);
    this.typing.add(agent);
    let typed = false;
    try {
      typed = await this.d.agents.type(agent, cleanBody(text));
    } finally {
      this.typing.delete(agent);
      if (!typed)
        this.queue.set(agent, [...batch, ...(this.queue.get(agent) ?? [])]);
    }
    if (!typed) {
      this.d.log?.(
        `hub delivery: couldn't type ${batch.length} Hub item${batch.length === 1 ? "" : "s"} into ${agent}; kept for the next try`,
      );
      return;
    }
    this.waitSaid.delete(agent);
    this.heldCode.delete(agent);
    this.d.log?.(
      `hub delivery: typed ${batch.length} Hub item${batch.length === 1 ? "" : "s"} into ${agent} (oldest waited ${waitedSeconds(batch, now)}s)`,
    );
    this.active.set(agent, {
      ids: batch.map((dv) => dv.id),
      artifact: batch[0].thread.artifact,
      url: batch[0].thread.url || undefined,
      sawBusy: false,
      typedAt: now,
      lastBeat: now,
    });
    for (const dv of batch) {
      this.waits.typed(dv.id, agent, now, this.d.log);
      this.heldReason.delete(dv.id);
      this.heldLogged.delete(dv.id);
      this.note(dv.id, "typed", dv);
      await this.ack(dv.id, "delivered");
      await this.ack(dv.id, "working");
    }
    if (
      o &&
      batch.some(
        (dv) => !dv.id.startsWith(LOCAL_PREFIX) && isOwner(dv.author, o),
      )
    ) {
      try {
        this.d.answered?.(agent);
      } catch {
        /* empty */
      }
    }
  }

  waitingOnDraft(agent: string): number {
    if (this.heldCode.get(agent) !== "draft") return 0;
    const q = this.queue.get(agent) ?? [];
    return this.d.agents.hubTools?.(agent) === false
      ? q.filter((dv) => dv.id.startsWith(LOCAL_PREFIX)).length
      : q.length;
  }

  private async ackHeld(q: Delivery[], code: HeldCode): Promise<void> {
    if (q[0]) this.heldCode.set(q[0].agent, code);
    const { state, reason } =
      code === "hub_tools"
        ? toolsHeldAck(this.d.ackHeld?.() ? [ACK_HELD_FEATURE] : [])
        : { state: "queued" as const, reason: HELD_WORDS[code] };
    for (const dv of q)
      if (this.heldLogged.get(dv.id) !== code) {
        this.waits.held(dv.id, this.now());
        this.heldLogged.set(dv.id, code);
        this.note(dv.id, "held", dv, code);
      }
    for (const dv of [...q]) {
      if (dv.id.startsWith(LOCAL_PREFIX)) continue;
      if (code === "stopped") this.unclaimed.add(dv.id);
      if (this.heldReason.get(dv.id) === reason) continue;
      this.heldReason.set(dv.id, reason);
      await this.ack(dv.id, state, {
        reason,
        ...(code === "stopped" ? { code } : {}),
      });
    }
  }

  async run(signal: AbortSignal): Promise<void> {
    const sleep =
      this.d.sleep ??
      ((ms: number, sig: AbortSignal) =>
        new Promise<void>((r) => {
          const t = setTimeout(r, ms);
          t.unref?.();
          sig.addEventListener("abort", () => (clearTimeout(t), r()), {
            once: true,
          });
        }));
    const first = this.d.retryMs?.first ?? 1000;
    const max = this.d.retryMs?.max ?? 60_000;
    let wait = first;
    this.h.since = this.now();
    this.healthChanged();
    while (!signal.aborted) {
      const one = new AbortController();
      const up = () => one.abort();
      signal.addEventListener("abort", up, { once: true });
      const silenceMs = this.d.silenceMs?.() ?? 75_000;
      let silent = false;
      let watch: ReturnType<typeof setTimeout> | null = null;
      const arm = () => {
        if (watch) clearTimeout(watch);
        if (!(silenceMs > 0)) return;
        watch = setTimeout(() => {
          silent = true;
          one.abort();
        }, silenceMs);
        watch.unref?.();
      };
      const openedAt = this.now();
      let outcome: "ended" | "failed" | "refused" = "ended";
      let chunks = 0;
      try {
        arm();
        const reader = new SseReader();
        for await (const chunk of this.d.hub.stream(
          this.d.seen.last,
          one.signal,
        )) {
          arm();
          this.streamIs(true);
          this.readOk(chunks++ === 0 ? "open" : "bytes");
          await this.checkStale();
          for (const ev of reader.feed(chunk)) {
            if (ev.event !== "delivery") continue;
            let v: unknown;
            try {
              v = JSON.parse(ev.data);
            } catch {
              continue;
            }
            await this.take(v);
            const id = ev.id ?? parseDelivery(v, this.readOpts())?.id;
            if (id) this.cursorTo(id);
          }
          if (signal.aborted || silent) break;
        }
      } catch (e) {
        if (!signal.aborted && !silent) {
          const t = troubleOf(e);
          outcome = t === "refused" ? "refused" : "failed";
          this.troubled(
            t,
            t === "refused"
              ? `${String((e as Error)?.message ?? e)}; reading the list instead`
              : String((e as Error)?.message ?? e),
          );
        }
      } finally {
        if (watch) clearTimeout(watch);
        signal.removeEventListener("abort", up);
        this.streamIs(false);
      }
      if (signal.aborted) return;
      if (outcome === "refused") {
        await this.poll();
        await sleep(this.d.pollMs ?? 30_000, signal);
        continue;
      }
      const lived = this.now() - openedAt >= SHORT_LIFE_MS;
      if (lived) wait = first;
      if (silent) {
        this.troubled(
          "silent",
          `no bytes on the comment stream for ${Math.round(silenceMs / 1000)}s: reopening it`,
        );
        await this.poll();
        continue;
      }
      if (outcome === "ended" && lived) continue;
      if (outcome === "ended") this.troubled("closed", TROUBLE_TEXT.closed);
      await this.poll();
      await sleep(wait, signal);
      wait = Math.min(max, wait * 2);
    }
  }

  async poll(): Promise<void> {
    let list: unknown[];
    try {
      list = await this.d.hub.list(this.d.seen.last);
    } catch (e) {
      this.notePoll({ error: String((e as Error)?.message ?? e) });
      this.troubled(
        troubleOf(e),
        `the comment list: ${String((e as Error)?.message ?? e)}`,
      );
      return;
    }
    this.readOk("list");
    for (const v of list) {
      await this.take(v);
      const id = parseDelivery(v, this.readOpts())?.id;
      if (id) this.cursorTo(id);
    }
    this.notePoll({ list });
  }
}
