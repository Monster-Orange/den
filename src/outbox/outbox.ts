export type MsgState = "waiting" | "handed" | "delivered" | "sent-not-confirmed" | "failed";

export type OutboxMsg = {
  id: string;
  text: string;
  state: MsgState;
  reason?: string;
  route?: string;
  handovers: number;
  createdAt: number;
  handedAt?: number;
};

export type OutboxState = Record<string, OutboxMsg[]>;

export type OutboxStore = {
  load(): OutboxState;
  save(state: OutboxState): void;
};

export type HandOver = { ok: true } | { ok: false; reason: string };

export type Route = {
  id: string;
  canConfirm: boolean;
  ready(agent: string): Promise<boolean>;
  handOver(agent: string, id: string, text: string): Promise<HandOver>;
  seen(agent: string, id: string): Promise<boolean>;
};

export type OutboxOptions = {
  store: OutboxStore;
  routes: Route[];
  now?: () => number;
  newId?: () => string;
  confirmMs?: number;
};

const MAX_HANDOVERS = 2;
const DEFAULT_CONFIRM_MS = 120_000;

const settled = (m: OutboxMsg): boolean =>
  m.state === "delivered" || m.state === "sent-not-confirmed" || m.state === "failed";

export const wrapWithId = (id: string, text: string): string => `[den:${id}] ${text}`;

export const createOutbox = (opts: OutboxOptions) => {
  const now = opts.now ?? Date.now;
  const newId = opts.newId ?? (() => crypto.randomUUID());
  const confirmMs = opts.confirmMs ?? DEFAULT_CONFIRM_MS;
  const broken = new Map<string, Map<string, string>>();

  const brokenFor = (agent: string): Map<string, string> => {
    let m = broken.get(agent);
    if (!m) broken.set(agent, (m = new Map()));
    return m;
  };
  const routeById = (id: string | undefined): Route | undefined =>
    opts.routes.find((r) => r.id === id);

  const send = (agent: string, text: string): string => {
    const state = opts.store.load();
    const id = newId();
    (state[agent] ??= []).push({ id, text, state: "waiting", handovers: 0, createdAt: now() });
    opts.store.save(state);
    return id;
  };

  const status = (agent: string): OutboxMsg[] => opts.store.load()[agent] ?? [];

  const brokenRoutes = (agent: string): { route: string; reason: string }[] =>
    [...brokenFor(agent)].map(([route, reason]) => ({ route, reason }));

  const placeWaiting = async (agent: string, msg: OutboxMsg): Promise<void> => {
    for (const route of opts.routes) {
      if (brokenFor(agent).has(route.id)) continue;
      if (!(await route.ready(agent))) return;
      const res = await route.handOver(agent, msg.id, wrapWithId(msg.id, msg.text));
      if (!res.ok) {
        brokenFor(agent).set(route.id, res.reason);
        continue;
      }
      msg.route = route.id;
      msg.handovers = 1;
      msg.handedAt = now();
      msg.state = route.canConfirm ? "handed" : "sent-not-confirmed";
      return;
    }
    msg.state = "failed";
    msg.reason = "no-route";
  };

  const checkHanded = async (agent: string, msg: OutboxMsg): Promise<void> => {
    const route = routeById(msg.route);
    if (route && (await route.seen(agent, msg.id))) {
      msg.state = "delivered";
      return;
    }
    if (now() - (msg.handedAt ?? 0) < confirmMs) return;
    if (!route || msg.handovers >= MAX_HANDOVERS) {
      msg.state = "failed";
      msg.reason = "could-not-confirm";
      return;
    }
    const res = await route.handOver(agent, msg.id, wrapWithId(msg.id, msg.text));
    if (!res.ok) {
      brokenFor(agent).set(route.id, res.reason);
      msg.state = "failed";
      msg.reason = "could-not-confirm";
      return;
    }
    msg.handovers += 1;
    msg.handedAt = now();
  };

  const tick = async (agent: string): Promise<void> => {
    const state = opts.store.load();
    const queue = state[agent] ?? [];
    for (;;) {
      const head = queue.find((m) => !settled(m));
      if (!head) break;
      const before = head.state;
      if (head.state === "handed") await checkHanded(agent, head);
      else await placeWaiting(agent, head);
      opts.store.save(state);
      if (head.state === before || head.state === "handed") break;
    }
  };

  return { send, tick, status, brokenRoutes };
};
