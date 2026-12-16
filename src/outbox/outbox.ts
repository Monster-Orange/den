export type Sender =
  | { kind: "person" }
  | { kind: "agent"; name: string }
  | { kind: "hub" }
  | { kind: "den" };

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
  handovers: number;
  createdAt: number;
  handedAt?: number;
  settledAt?: number;
};

export type LedgerLine = {
  id: string;
  sender: Sender;
  state: MsgState;
  reason?: string;
  createdAt: number;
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

export type HandOver = { ok: true } | { ok: false; reason: string; later?: true };

export type Route = {
  id: string;
  canConfirm: boolean;
  ready(agent: string): Promise<boolean>;
  handOver(agent: string, id: string, text: string, incarnation?: string): Promise<HandOver>;
  seen(agent: string, id: string): Promise<boolean>;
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
  incarnation?: (agent: string) => string | undefined;
};

const MAX_HANDOVERS = 2;
const DEFAULT_CONFIRM_MS = 120_000;
const DEFAULT_BROKEN_MS = 60_000;
const DEFAULT_KEEP_SETTLED_MS = 7 * 86_400_000;
const DEFAULT_MAX_SETTLED = 200;
const DEFAULT_MAX_LEDGER = 10_000;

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
});

const settled = (m: OutboxMsg): boolean =>
  m.state === "delivered" || m.state === "sent-not-confirmed" || m.state === "failed";

export const wrapWithId = (id: string, text: string): string => `[den:${id}] ${text}`;

export const createOutbox = (opts: OutboxOptions) => {
  const now = opts.now ?? Date.now;
  const newId = opts.newId ?? (() => crypto.randomUUID());
  const confirmMs = opts.confirmMs ?? DEFAULT_CONFIRM_MS;
  const brokenMs = opts.brokenMs ?? DEFAULT_BROKEN_MS;
  const broken = new Map<string, Map<string, { reason: string; at: number }>>();
  const running = new Map<string, Promise<void>>();
  const ledger = opts.ledger ?? memoryLedger();
  const keepSettledMs = opts.keepSettledMs ?? DEFAULT_KEEP_SETTLED_MS;
  const maxSettled = opts.maxSettled ?? DEFAULT_MAX_SETTLED;
  const maxLedger = opts.maxLedger ?? DEFAULT_MAX_LEDGER;

  const brokenFor = (agent: string): Map<string, { reason: string; at: number }> => {
    let m = broken.get(agent);
    if (!m) broken.set(agent, (m = new Map()));
    for (const [route, b] of m) if (now() - b.at >= brokenMs) m.delete(route);
    return m;
  };
  const markBroken = (agent: string, route: string, reason: string): void => {
    brokenFor(agent).set(route, { reason, at: now() });
  };
  const routeById = (id: string | undefined): Route | undefined =>
    opts.routes.find((r) => r.id === id);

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
  const fail = (agent: string, id: string, reason: string, detail?: string): void =>
    patch(agent, id, (m) => {
      m.state = "failed";
      m.reason = reason;
      if (detail) m.detail = detail;
    });

  const send = (agent: string, text: string, sender: Sender): string => {
    const state = opts.store.load();
    const id = newId();
    const incarnation = opts.incarnation?.(agent);
    (state[agent] ??= []).push({
      id,
      text,
      sender,
      state: "waiting",
      handovers: 0,
      createdAt: now(),
      ...(incarnation === undefined ? {} : { incarnation }),
    });
    opts.store.save(state);
    return id;
  };

  const brokenRoutes = (agent: string): { route: string; reason: string }[] =>
    [...brokenFor(agent)].map(([route, b]) => ({ route, reason: b.reason }));

  const attempt = async (
    route: Route,
    agent: string,
    msg: OutboxMsg,
  ): Promise<HandOver | "unknown"> => {
    try {
      return await route.handOver(agent, msg.id, wrapWithId(msg.id, msg.text), msg.incarnation);
    } catch {
      return "unknown";
    }
  };

  const placeWaiting = async (agent: string, id: string): Promise<void> => {
    let lastReason: string | undefined;
    for (const route of opts.routes) {
      if (brokenFor(agent).has(route.id)) continue;
      if (!(await route.ready(agent))) return;
      const msg = read(agent, id);
      if (!msg || msg.state !== "waiting") return;
      patch(agent, id, (m) => {
        m.route = route.id;
        m.handovers = 1;
        m.handedAt = now();
        m.state = "handed";
      });
      const res = await attempt(route, agent, msg);
      if (res === "unknown") return;
      if (res.ok) {
        patch(agent, id, (m) => {
          m.handedAt = now();
          m.state = route.canConfirm ? "handed" : "sent-not-confirmed";
        });
        return;
      }
      patch(agent, id, (m) => {
        m.state = "waiting";
        m.handovers = 0;
        delete m.route;
        delete m.handedAt;
      });
      if (res.later) return;
      markBroken(agent, route.id, res.reason);
      lastReason = res.reason;
    }
    fail(agent, id, "no-route", lastReason ?? [...brokenFor(agent).values()].at(-1)?.reason);
  };

  const checkHanded = async (agent: string, id: string): Promise<void> => {
    const msg = read(agent, id);
    if (!msg) return;
    const route = routeById(msg.route);
    if (route && (await route.seen(agent, id))) {
      patch(agent, id, (m) => void (m.state = "delivered"));
      return;
    }
    if (route && !route.canConfirm) {
      patch(agent, id, (m) => void (m.state = "sent-not-confirmed"));
      return;
    }
    if (now() - (msg.handedAt ?? 0) < confirmMs) return;
    if (!route || msg.handovers >= MAX_HANDOVERS) {
      fail(agent, id, "could-not-confirm");
      return;
    }
    if (!(await route.ready(agent))) return;
    const handedAt = msg.handedAt;
    patch(agent, id, (m) => {
      m.handovers += 1;
      m.handedAt = now();
    });
    const res = await attempt(route, agent, msg);
    if (res === "unknown" || res.ok) {
      if (res !== "unknown") patch(agent, id, (m) => void (m.handedAt = now()));
      return;
    }
    if (res.later) {
      patch(agent, id, (m) => {
        m.handovers -= 1;
        m.handedAt = handedAt;
      });
      return;
    }
    markBroken(agent, route.id, res.reason);
    fail(agent, id, "could-not-confirm");
  };

  const run = async (agent: string): Promise<void> => {
    for (;;) {
      const head = status(agent).find((m) => !settled(m));
      if (!head) return;
      const current = opts.incarnation?.(agent);
      if (head.incarnation !== undefined && current !== undefined && current !== head.incarnation) {
        fail(agent, head.id, "agent-replaced");
        continue;
      }
      if (head.state === "handed") await checkHanded(agent, head.id);
      else await placeWaiting(agent, head.id);
      const after = read(agent, head.id);
      if (!after || !settled(after)) return;
    }
  };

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

  const lookup = (agent: string, id: string): LedgerLine | undefined => {
    const msg = read(agent, id);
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

  const tick = (agent: string): Promise<void> => {
    const going = running.get(agent);
    if (going) return going;
    const p = run(agent)
      .then(() => prune(agent))
      .finally(() => void running.delete(agent));
    running.set(agent, p);
    return p;
  };

  return { send, tick, status, lookup, forget, brokenRoutes };
};
