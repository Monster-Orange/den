export type Sender =
  | { kind: "person" }
  | { kind: "agent"; name: string }
  | { kind: "hub" }
  | { kind: "den" };

export type Lost = "moved" | "past" | "unlisted" | null;

export type MsgState = "waiting" | "handed" | "delivered" | "sent-not-confirmed" | "failed";

export type OutboxMsg = {
  id: string;
  text: string;
  sender: Sender;
  state: MsgState;
  reason?: string;
  detail?: string;
  route?: string;
  incarnation?: string;
  receiver?: string;
  handovers: number;
  copies?: number;
  inFlight?: true;
  behind?: true;
  spared?: number;
  heldAt?: number;
  unreadableAt?: number;
  unlistedAt?: number;
  unlistedIn?: string;
  expiresAt?: number;
  createdAt: number;
  handedAt?: number;
  queuedAt?: number;
  settledAt?: number;
};

export type LedgerLine = {
  id: string;
  sender: Sender;
  state: MsgState;
  reason?: string;
  createdAt: number;
  handovers?: number;
  copies?: number;
  route?: string;
  receiver?: string;
};

export type LedgerStore = {
  load(): Record<string, LedgerLine[]>;
  save(ledger: Record<string, LedgerLine[]>): void;
};

export type OutboxState = Record<string, OutboxMsg[]>;

export type OutboxStore = {
  load(): OutboxState;
  save(state: OutboxState): void;
};

export type HandOver =
  | { ok: true }
  | { ok: false; reason: string; later?: true; keepRoute?: true; final?: true };

export type Route = {
  id: string;
  canConfirm: boolean;
  looks?(agent: string): boolean | Promise<boolean>;
  together?: boolean;
  available?(agent: string): Promise<boolean>;
  ready(agent: string): Promise<boolean>;
  blocked?(agent: string): Promise<string | undefined>;
  handOver(agent: string, id: string, text: string, incarnation?: string): Promise<HandOver>;
  seen(agent: string, id: string): Promise<boolean | null>;
  seenText?(agent: string, text: string, afterMs: number, nth: number): Promise<boolean>;
  queuedText?(agent: string, text: string, sinceMs: number): Promise<boolean>;
  copies?(agent: string, id: string): Promise<number>;
  queued?(agent: string, id: string, sinceMs?: number): Promise<boolean>;
  held?(agent: string, id: string, sinceMs?: number): Promise<boolean>;
  takenBack?(agent: string, id: string): Promise<boolean>;
  lost?(agent: string, sinceMs: number): Promise<Lost>;
  launch?(agent: string): string;
  restarted?(agent: string, sinceMs: number): Promise<boolean>;
};

export type OutboxOptions = {
  store: OutboxStore;
  ledger?: LedgerStore;
  keepSettledMs?: number;
  maxSettled?: number;
  maxLedger?: number;
  routes: Route[];
  now?: () => number;
  newId?: () => string;
  confirmMs?: number;
  brokenMs?: number;
  unconfirmedBrokenMs?: number;
  watchCopiesMs?: number;
  heldGraceMs?: number;
  onFailed?: (agent: string, msg: OutboxMsg) => void;
  onRefused?: (agent: string, waiting: OutboxMsg[]) => void;
  incarnation?: (agent: string) => string | undefined;
  receiverState?: (agent: string) => string | undefined;
};

const REFUSED = "not_at_prompt";
const MAX_HANDOVERS = 2;
const MAX_ENDED_HANDOVERS = 4;
const UNREADABLE_WAITS = 15;
const DEFAULT_CONFIRM_MS = 120_000;
const DEFAULT_BROKEN_MS = 60_000;
const DEFAULT_UNCONFIRMED_BROKEN_MS = 600_000;
const DEFAULT_HELD_GRACE_MS = 5000;
const DEFAULT_WATCH_COPIES_MS = 600_000;
export const DEFAULT_KEEP_SETTLED_MS = 7 * 86_400_000;
const DEFAULT_MAX_SETTLED = 200;
const DEFAULT_MAX_LEDGER = 10_000;

const settled = (m: OutboxMsg): boolean =>
  m.state === "delivered" || m.state === "sent-not-confirmed" || m.state === "failed";

export const AGAIN_RULE =
  "This repeats an earlier message with the same id. If you already did it, say so and do nothing.";

const CONFIRM_SLACK_MS = 1000;

const expired = (m: OutboxMsg, at: number): boolean => m.expiresAt !== undefined && at >= m.expiresAt;

const bare = (m: OutboxMsg): boolean => m.sender?.kind === "person";
const isCommand = (m: OutboxMsg): boolean => bare(m) && m.text.startsWith("/");

export const wrapWithId = (id: string, text: string, again = false): string =>
  again ? `[den:${id} again] ${AGAIN_RULE}\n${text}` : `[den:${id}] ${text}`;

type Broken = {
  for(agent: string): Map<string, { reason: string; at: number; ms?: number }>;
  mark(agent: string, route: string, reason: string, ms?: number): void;
};

const brokenTracker = (now: () => number, brokenMs: number): Broken => {
  const broken = new Map<string, Map<string, { reason: string; at: number; ms?: number }>>();
  const forAgent = (agent: string) => {
    let m = broken.get(agent);
    if (!m) broken.set(agent, (m = new Map()));
    for (const [route, b] of m) if (now() - b.at >= (b.ms ?? brokenMs)) m.delete(route);
    return m;
  };
  return {
    for: forAgent,
    mark: (agent, route, reason, ms) =>
      void forAgent(agent).set(route, { reason, at: now(), ...(ms === undefined ? {} : { ms }) }),
  };
};

export type SendOpts = { id?: string; expiresAt?: number; keepSpent?: boolean };

const messageBook = (opts: OutboxOptions, now: () => number) => {
  const newId = opts.newId ?? (() => crypto.randomUUID());
  const status = (agent: string): OutboxMsg[] => opts.store.load()[agent] ?? [];
  const read = (agent: string, id: string): OutboxMsg | undefined =>
    status(agent).find((m) => m.id === id);
  const patch = (agent: string, id: string, change: (m: OutboxMsg) => void): void => {
    const state = opts.store.load();
    const msg = state[agent]?.find((m) => m.id === id);
    if (!msg) return;
    change(msg);
    if (settled(msg)) msg.settledAt ??= now();
    opts.store.save(state);
  };
  const fail = (agent: string, id: string, reason: string, detail?: string): void => {
    patch(agent, id, (m) => {
      m.state = "failed";
      m.reason = reason;
      if (detail) m.detail = detail;
    });
    const msg = read(agent, id);
    if (!msg) return;
    try {
      opts.onFailed?.(agent, msg);
    } catch {
      return;
    }
  };
  const send = (agent: string, text: string, sender: Sender, o: SendOpts = {}): string => {
    const state = opts.store.load();
    if (o.id !== undefined) {
      const same = state[agent]?.find((m) => m.id === o.id);
      if (same && (same.state !== "failed" || (o.keepSpent && same.handovers > 0))) return same.id;
      if (same) state[agent] = state[agent]!.filter((m) => m !== same);
    }
    const id = o.id ?? newId();
    const incarnation = opts.incarnation?.(agent);
    (state[agent] ??= []).push({
      id,
      text,
      sender,
      state: "waiting",
      handovers: 0,
      createdAt: now(),
      ...(o.expiresAt === undefined ? {} : { expiresAt: o.expiresAt }),
      ...(incarnation === undefined ? {} : { incarnation }),
    });
    opts.store.save(state);
    return id;
  };
  return { status, read, patch, fail, send };
};

type Ctx = {
  routes: Route[];
  now: () => number;
  confirmMs: number;
  broken: Broken;
  unconfirmedBrokenMs: number;
  heldGraceMs: number;
  book: ReturnType<typeof messageBook>;
  receiverState?: (agent: string) => string | undefined;
};

const confirms = async (route: Route, agent: string): Promise<boolean> => route.canConfirm || (await route.looks?.(agent)) === true;

const attempt = async (
  route: Route,
  agent: string,
  msg: OutboxMsg,
  again = false,
): Promise<HandOver | "unknown"> => {
  try {
    return await route.handOver(agent, msg.id, bare(msg) ? msg.text : wrapWithId(msg.id, msg.text, again), msg.incarnation);
  } catch {
    return "unknown";
  }
};

const noteBlocked = async (c: Ctx, agent: string, id: string, route: Route): Promise<void> => {
  const why = (await route.blocked?.(agent)) ?? undefined;
  const msg = c.book.read(agent, id);
  if (!msg || msg.detail === why || (why === undefined && msg.detail === REFUSED)) return;
  c.book.patch(agent, id, (m) => {
    if (why === undefined) delete m.detail;
    else m.detail = why;
  });
};

const noteBlockedBy = async (c: Ctx, agent: string, id: string): Promise<void> => {
  for (const r of c.routes) {
    if (!r.blocked) continue;
    if ((await r.blocked(agent)) !== undefined) return noteBlocked(c, agent, id, r);
  }
  const msg = c.book.read(agent, id);
  if (msg?.detail !== undefined && msg.detail !== REFUSED) c.book.patch(agent, id, (m) => void delete m.detail);
};

const placeWaiting = async (c: Ctx, agent: string, id: string, behind: boolean): Promise<void> => {
  const { book, broken } = c;
  let lastReason: string | undefined;
  for (const route of c.routes) {
    if (broken.for(agent).has(route.id)) continue;
    const first = book.read(agent, id);
    if (first && isCommand(first) && route.canConfirm) continue;
    if (route.available && !(await route.available(agent))) continue;
    if (behind && (!route.together || (first && bare(first)))) return;
    if (!(await route.ready(agent))) {
      await noteBlocked(c, agent, id, route);
      return;
    }
    const msg = book.read(agent, id);
    if (!msg || msg.state !== "waiting") return;
    if (expired(msg, c.now())) return book.fail(agent, id, "expired");
    book.patch(agent, id, (m) => {
      m.route = route.id;
      m.handovers = 1;
      m.handedAt = c.now();
      m.state = "handed";
      m.inFlight = true;
      if (behind) m.behind = true;
      else delete m.behind;
      delete m.detail;
    });
    const res = await attempt(route, agent, msg);
    if (res === "unknown") return;
    if (res.ok) {
      const receiver = c.receiverState?.(agent);
      const can = await confirms(route, agent);
      book.patch(agent, id, (m) => {
        m.handedAt = c.now();
        delete m.inFlight;
        m.state = isCommand(m) ? (route.canConfirm ? "handed" : "delivered") : can && (route.canConfirm || !bare(m)) ? "handed" : "sent-not-confirmed";
        if (receiver) m.receiver = receiver;
      });
      const sent = book.read(agent, id);
      if (sent?.state === "handed") await lostFor(c, agent, sent, route);
      return;
    }
    if (res.final) return book.fail(agent, id, "could-not-confirm");
    book.patch(agent, id, (m) => {
      m.state = "waiting";
      m.handovers = 0;
      delete m.inFlight;
      delete m.route;
      delete m.handedAt;
    });
    if (res.later) {
      if (res.reason === "typing-refused") book.patch(agent, id, (m) => void (m.detail = REFUSED));
      return;
    }
    if (!res.keepRoute) broken.mark(agent, route.id, res.reason);
    lastReason = res.reason;
  }
  if (behind) return;
  book.fail(agent, id, "no-route", lastReason ?? [...broken.for(agent).values()].at(-1)?.reason);
};

const nextRoute = async (c: Ctx, agent: string, current: Route): Promise<Route | undefined> => {
  for (const r of c.routes) {
    if (r.id === current.id || c.broken.for(agent).has(r.id)) continue;
    if (r.available && !(await r.available(agent))) continue;
    return r;
  }
  return undefined;
};

const sendAgain = async (
  c: Ctx,
  agent: string,
  msg: OutboxMsg,
  first: Route,
  sessionEnded: boolean,
  behind: boolean,
): Promise<void> => {
  const other = sessionEnded ? undefined : await nextRoute(c, agent, first);
  if (other && first.canConfirm) c.broken.mark(agent, first.id, "not-confirmed", c.unconfirmedBrokenMs);
  const route = other ?? first;
  if (!(await route.ready(agent))) {
    await noteBlocked(c, agent, msg.id, route);
    return;
  }
  const { handedAt, spared } = msg;
  c.book.patch(agent, msg.id, (m) => {
    m.inFlight = true;
    m.handovers += 1;
    if (sessionEnded && m.behind) m.spared = (m.spared ?? 0) + 1;
    if (behind) m.behind = true;
    else delete m.behind;
    m.handedAt = c.now();
    m.route = route.id;
  });
  const res = await attempt(route, agent, msg, true);
  if (res === "unknown") return;
  if (res.ok) {
    const can = await confirms(route, agent);
    c.book.patch(agent, msg.id, (m) => {
      m.handedAt = c.now();
      delete m.inFlight;
      if (!can) m.state = "sent-not-confirmed";
    });
    return;
  }
  if (res.later) {
    c.book.patch(agent, msg.id, (m) => {
      delete m.inFlight;
      m.handovers -= 1;
      if (spared === undefined) delete m.spared;
      else m.spared = spared;
      m.handedAt = handedAt;
    });
    return;
  }
  if (!res.keepRoute) c.broken.mark(agent, route.id, res.reason);
  else if (other) c.broken.for(agent).delete(first.id);
  c.book.fail(agent, msg.id, "could-not-confirm");
};

const boxOnScreen = async (c: Ctx, agent: string): Promise<boolean> => {
  for (const r of c.routes) if (r.blocked && (await r.blocked(agent)) !== undefined) return true;
  return false;
};

const checkDeclined = async (c: Ctx, agent: string, id: string): Promise<void> => {
  const msg = c.book.read(agent, id);
  if (!msg) return;
  if (await boxOnScreen(c, agent)) {
    if (msg.heldAt !== undefined) c.book.patch(agent, id, (m) => void delete m.heldAt);
    return;
  }
  if (msg.heldAt === undefined) {
    c.book.patch(agent, id, (m) => void (m.heldAt = c.now()));
    return;
  }
  if (c.now() - msg.heldAt >= c.heldGraceMs) c.book.fail(agent, id, "declined");
};

const checkBare = async (c: Ctx, agent: string, msg: OutboxMsg, route: Route): Promise<void> => {
  if (!route.canConfirm) {
    c.book.patch(agent, msg.id, (m) => void (m.state = isCommand(m) ? "delivered" : "sent-not-confirmed"));
    return;
  }
  const since = (msg.handedAt ?? msg.createdAt) - CONFIRM_SLACK_MS;
  const ahead = c.book
    .status(agent)
    .filter(
      (o) =>
        o.id !== msg.id &&
        bare(o) &&
        o.text === msg.text &&
        o.state !== "failed" &&
        o.state !== "waiting" &&
        o.route === route.id &&
        (o.handedAt ?? 0) >= since &&
        ((o.handedAt ?? 0) < (msg.handedAt ?? 0) || ((o.handedAt ?? 0) === (msg.handedAt ?? 0) && o.createdAt <= msg.createdAt && o.id < msg.id)),
    ).length;
  if (route.seenText && (await route.seenText(agent, msg.text, since, ahead))) {
    c.book.patch(agent, msg.id, (m) => {
      m.state = "delivered";
      delete m.detail;
    });
    return;
  }
  const gone = (await route.restarted?.(agent, msg.handedAt ?? 0)) ?? false;
  if (!gone && (await route.queuedText?.(agent, msg.text, msg.handedAt ?? 0))) {
    if (c.now() - (msg.queuedAt ?? 0) >= c.confirmMs / 4) c.book.patch(agent, msg.id, (m) => void (m.queuedAt = c.now()));
    return;
  }
  if (c.now() - Math.max(msg.handedAt ?? 0, msg.queuedAt ?? 0) >= c.confirmMs) c.book.patch(agent, msg.id, (m) => void (m.state = "sent-not-confirmed"));
};

const waitForRecord = (c: Ctx, agent: string, msg: OutboxMsg): void => {
  const since = msg.unreadableAt ?? c.now();
  const over = expired(msg, c.now()) && c.now() - (msg.handedAt ?? 0) >= c.confirmMs;
  if (c.now() - since >= c.confirmMs * UNREADABLE_WAITS || over) return c.book.fail(agent, msg.id, "could-not-confirm");
  if (msg.unreadableAt === undefined) c.book.patch(agent, msg.id, (m) => void (m.unreadableAt = since));
};

const unlistedSince = (c: Ctx, agent: string, launch: string | undefined): number | undefined => {
  const at = c.book
    .status(agent)
    .filter((m) => m.unlistedAt !== undefined && (m.unlistedIn === undefined || m.unlistedIn === launch))
    .map((m) => m.unlistedAt!);
  return at.length ? Math.min(...at) : undefined;
};

const forgetUnlisted = (c: Ctx, agent: string): void => {
  for (const x of c.book.status(agent))
    if (x.unlistedAt !== undefined)
      c.book.patch(agent, x.id, (m) => {
        delete m.unlistedAt;
        delete m.unlistedIn;
      });
};

const lostFor = async (c: Ctx, agent: string, msg: OutboxMsg, route: Route): Promise<boolean> => {
  const lost = (await route.lost?.(agent, msg.handedAt ?? 0)) ?? null;
  if (lost === "past" && c.now() - (msg.handedAt ?? 0) < c.confirmMs) return false;
  if (lost === null) {
    forgetUnlisted(c, agent);
    return false;
  }
  const launch = route.launch?.(agent);
  if (lost === "unlisted") {
    const since = unlistedSince(c, agent, launch) ?? c.now();
    c.book.patch(agent, msg.id, (m) => {
      m.unlistedAt = since;
      if (launch !== undefined) m.unlistedIn = launch;
    });
    if (c.now() - since < c.confirmMs) return true;
  }
  c.book.patch(agent, msg.id, (m) => {
    delete m.inFlight;
    m.state = "sent-not-confirmed";
  });
  return true;
};

const checkHanded = async (c: Ctx, agent: string, id: string, behind: boolean): Promise<void> => {
  const msg = c.book.read(agent, id);
  if (!msg) return;
  const route = c.routes.find((r) => r.id === msg.route);
  if (route && bare(msg)) return checkBare(c, agent, msg, route);
  const seen = route ? await route.seen(agent, id) : false;
  if (seen) {
    forgetUnlisted(c, agent);
    c.book.patch(agent, id, (m) => {
      m.state = "delivered";
      delete m.detail;
    });
    return;
  }
  const can = route ? await confirms(route, agent) : false;
  if (seen === null) return waitForRecord(c, agent, msg);
  if (msg.unreadableAt !== undefined) c.book.patch(agent, id, (m) => void delete m.unreadableAt);
  if (can) await noteBlockedBy(c, agent, id);
  if (route?.takenBack && (await route.takenBack(agent, id))) {
    c.book.fail(agent, id, "taken-back");
    return;
  }
  if (route && (await lostFor(c, agent, msg, route))) return;
  const gone = (await route?.restarted?.(agent, msg.handedAt ?? 0)) ?? false;
  if (!gone) {
    if (route?.queued && (await route.queued(agent, id, msg.handedAt)))
      return c.book.patch(agent, id, (m) => void delete m.inFlight);
    if (route?.held && (await route.held(agent, id, msg.handedAt))) return checkDeclined(c, agent, id);
  }
  if (route && !can) {
    c.book.patch(agent, id, (m) => void (m.state = "sent-not-confirmed"));
    return;
  }
  if (c.now() - (msg.handedAt ?? 0) < c.confirmMs) return;
  const used = msg.handovers - (msg.spared ?? 0) - (gone && msg.behind ? 1 : 0);
  if (!route || used >= (gone ? MAX_ENDED_HANDOVERS : MAX_HANDOVERS) || expired(msg, c.now())) {
    c.book.fail(agent, id, "could-not-confirm");
    return;
  }
  await sendAgain(c, agent, msg, route, gone, behind);
};

const letsPast = async (c: Ctx, agent: string, msg: OutboxMsg): Promise<boolean> => {
  if (msg.state !== "handed" || msg.inFlight) return false;
  const route = c.routes.find((r) => r.id === msg.route);
  if (!route?.together) return false;
  return bare(msg) || !(await route.restarted?.(agent, msg.handedAt ?? 0));
};

const personMayPass = (c: Ctx, msg: OutboxMsg): boolean =>
  msg.state === "handed" && !msg.inFlight && !bare(msg) && c.routes.find((r) => r.id === msg.route)?.canConfirm === false;

const shareDetail = async (c: Ctx, agent: string): Promise<void> => {
  const open = c.book.status(agent).filter((m) => m.state === "waiting" || m.state === "handed");
  const head = open[0];
  if (!head) return;
  for (const m of open.slice(1)) {
    if (m.state !== "waiting" || m.detail === head.detail) continue;
    c.book.patch(agent, m.id, (x) => {
      if (head.detail === undefined) delete x.detail;
      else x.detail = head.detail;
    });
  }
};

const auditCopies = async (c: Ctx, agent: string, watchMs: number): Promise<void> => {
  const counter = c.routes.find((r) => r.copies);
  if (!counter?.copies) return;
  for (const m of c.book.status(agent)) {
    if (m.handovers < 2 || m.state === "failed" || m.state === "waiting") continue;
    if (c.now() - (m.settledAt ?? m.handedAt ?? m.createdAt) >= watchMs) continue;
    let n = 0;
    try {
      n = await counter.copies(agent, m.id);
    } catch {
      continue;
    }
    if (n < 1 || n === m.copies) continue;
    c.book.patch(agent, m.id, (x) => {
      x.copies = n;
      x.state = "delivered";
    });
  }
};

const memoryLedger = (): LedgerStore => {
  let data: Record<string, LedgerLine[]> = {};
  return { load: () => structuredClone(data), save: (l) => void (data = structuredClone(l)) };
};

const ledgerLine = (m: OutboxMsg): LedgerLine => ({
  id: m.id,
  sender: m.sender,
  state: m.state,
  ...(m.reason === undefined ? {} : { reason: m.reason }),
  createdAt: m.createdAt,
  handovers: m.handovers,
  ...(m.copies === undefined ? {} : { copies: m.copies }),
  ...(m.route === undefined ? {} : { route: m.route }),
  ...(m.receiver === undefined ? {} : { receiver: m.receiver }),
});

export type Counts = {
  sent: number;
  delivered: number;
  secondCopies: number;
  fellBackToTyping: number;
  deliveredTwice: number;
  failed: number;
};

const countLines = (lines: (OutboxMsg | LedgerLine)[]): Counts => {
  const out: Counts = { sent: 0, delivered: 0, secondCopies: 0, fellBackToTyping: 0, deliveredTwice: 0, failed: 0 };
  for (const l of lines) {
    out.sent += 1;
    if (l.state === "delivered") out.delivered += 1;
    if (l.state === "failed") out.failed += 1;
    if ((l.copies ?? 0) >= 2) out.deliveredTwice += 1;
    if ((l.handovers ?? 0) >= 2) {
      out.secondCopies += 1;
      if (l.route === "typing") out.fellBackToTyping += 1;
    }
  }
  return out;
};

const archive = (opts: OutboxOptions, now: () => number) => {
  const ledger = opts.ledger ?? memoryLedger();
  const keepSettledMs = opts.keepSettledMs ?? DEFAULT_KEEP_SETTLED_MS;
  const maxSettled = opts.maxSettled ?? DEFAULT_MAX_SETTLED;
  const maxLedger = opts.maxLedger ?? DEFAULT_MAX_LEDGER;
  const prune = (agent: string): void => {
    const state = opts.store.load();
    const queue = state[agent] ?? [];
    const done = queue.filter(settled);
    const over = done.length - maxSettled;
    const drop = done.filter(
      (m, i) => i < over || now() - (m.settledAt ?? m.createdAt) >= keepSettledMs,
    );
    if (drop.length === 0) return;
    const book = ledger.load();
    const lines = book[agent] ?? [];
    const known = new Set(lines.map((l) => l.id));
    const added = drop.filter((m) => !known.has(m.id)).map(ledgerLine);
    book[agent] = [...lines, ...added].slice(-maxLedger);
    ledger.save(book);
    const gone = new Set(drop.map((m) => m.id));
    state[agent] = queue.filter((m) => !gone.has(m.id));
    opts.store.save(state);
  };
  const counts = (since: number): Counts => {
    const live = Object.values(opts.store.load()).flat();
    const known = new Set(live.map((m) => m.id));
    const old = Object.values(ledger.load()).flat().filter((l) => !known.has(l.id));
    return countLines([...live, ...old].filter((m) => m.createdAt >= since));
  };
  const lookup = (agent: string, id: string): LedgerLine | undefined => {
    const msg = (opts.store.load()[agent] ?? []).find((m) => m.id === id);
    return msg ? ledgerLine(msg) : ledger.load()[agent]?.find((l) => l.id === id);
  };
  const forget = (agent: string): void => {
    const state = opts.store.load();
    delete state[agent];
    opts.store.save(state);
    const book = ledger.load();
    delete book[agent];
    ledger.save(book);
  };
  return { prune, lookup, forget, counts };
};

export const createOutbox = (opts: OutboxOptions) => {
  const now = opts.now ?? Date.now;
  const broken = brokenTracker(now, opts.brokenMs ?? DEFAULT_BROKEN_MS);
  const book = messageBook(opts, now);
  const c: Ctx = {
    routes: opts.routes,
    now,
    confirmMs: opts.confirmMs ?? DEFAULT_CONFIRM_MS,
    broken,
    unconfirmedBrokenMs: opts.unconfirmedBrokenMs ?? DEFAULT_UNCONFIRMED_BROKEN_MS,
    heldGraceMs: opts.heldGraceMs ?? DEFAULT_HELD_GRACE_MS,
    book,
    receiverState: opts.receiverState,
  };
  const running = new Map<string, Promise<void>>();
  const keep = archive(opts, now);

  const run = async (agent: string): Promise<void> => {
    const passed = new Set<string>();
    let onlyPerson = false;
    for (;;) {
      const next = book.status(agent).find((m) => !settled(m) && !passed.has(m.id) && (!onlyPerson || bare(m)));
      if (!next) return;
      const current = opts.incarnation?.(agent);
      if (next.incarnation !== undefined && current !== undefined && current !== next.incarnation) {
        book.fail(agent, next.id, "agent-replaced");
        continue;
      }
      if (next.state === "waiting" && expired(next, now())) {
        book.fail(agent, next.id, "expired");
        continue;
      }
      if (next.state === "handed") await checkHanded(c, agent, next.id, passed.size > 0);
      else await placeWaiting(c, agent, next.id, !onlyPerson && passed.size > 0);
      const after = book.read(agent, next.id);
      if (!after || settled(after)) continue;
      if (!(await letsPast(c, agent, after))) {
        if (!personMayPass(c, after)) return;
        onlyPerson = true;
      }
      passed.add(next.id);
    }
  };

  const tellRefused = (agent: string): void => {
    try {
      opts.onRefused?.(agent, book.status(agent).filter((m) => m.state === "waiting" && m.detail === REFUSED));
    } catch {
      return;
    }
  };

  const tick = (agent: string): Promise<void> => {
    const going = running.get(agent);
    if (going) return going;
    const p = run(agent)
      .then(() => shareDetail(c, agent))
      .then(() => tellRefused(agent))
      .then(() => auditCopies(c, agent, opts.watchCopiesMs ?? DEFAULT_WATCH_COPIES_MS))
      .then(() => keep.prune(agent))
      .finally(() => void running.delete(agent));
    running.set(agent, p);
    return p;
  };

  const brokenRoutes = (agent: string): { route: string; reason: string }[] =>
    [...broken.for(agent)].map(([route, b]) => ({ route, reason: b.reason }));

  return {
    send: book.send,
    tick,
    status: book.status,
    lookup: keep.lookup,
    forget: keep.forget,
    counts: keep.counts,
    brokenRoutes,
  };
};
