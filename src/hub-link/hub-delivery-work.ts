import { EMBED_PREFIX, type Delivery } from "./hub-delivery.js";
import type { Sender } from "../outbox/outbox.js";
import type {
  AgentHubWork,
  DeliveryAgents,
  HeldWhy,
} from "./hub-delivery-types.js";

const QUEUE_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

export function hubWorkOf(
  active: { ids: string[]; artifact?: string; url?: string } | undefined,
  queue: Delivery[] | undefined,
  held: HeldWhy | undefined,
): AgentHubWork | null {
  const q = queue?.length ?? 0;
  if (!active && !q) return null;
  const next = queue?.[0];
  const artifact = active?.artifact ?? next?.thread.artifact;
  const url = active?.url ?? next?.thread.url;
  return {
    working: active?.ids.length ?? 0,
    queued: q,
    ...(q && held ? { held } : {}),
    ...(artifact ? { artifact } : {}),
    ...(url ? { url } : {}),
  };
}

export interface Active {
  ids: string[];
  artifact?: string;
  url?: string;
  sawBusy: boolean;
  said?: string[];
  typedAt: number;
  lastBeat: number;
  sent?: Record<string, Sent>;
}

interface Sent {
  at: number;
  artifact?: string;
  url?: string;
}

export function turnWith(
  open: Active | undefined,
  batch: Delivery[],
  said: string[],
  now: number,
): Active {
  const artifact = batch[0].thread.artifact;
  const url = batch[0].thread.url || undefined;
  const sent = { ...open?.sent };
  for (const dv of batch) sent[dv.id] = { at: now, artifact, url };
  return {
    ids: [...(open?.ids ?? []), ...batch.map((dv) => dv.id)],
    artifact,
    url,
    sent,
    sawBusy: open?.sawBusy ?? false,
    said: [...(open?.said ?? []), ...said],
    typedAt: open?.typedAt ?? now,
    lastBeat: open?.lastBeat ?? now,
  };
}

export function restoredTurn(a: Partial<Active>, now: number): Active {
  return {
    ids: (a.ids ?? []).filter((x): x is string => typeof x === "string"),
    ...(typeof a.artifact === "string" ? { artifact: a.artifact } : {}),
    ...(typeof a.url === "string" ? { url: a.url } : {}),
    sawBusy: a.sawBusy === true,
    ...(Array.isArray(a.said) ? { said: a.said.map(String) } : {}),
    ...(a.sent ? { sent: a.sent } : {}),
    typedAt: typeof a.typedAt === "number" ? a.typedAt : now,
    lastBeat: now,
  };
}

export function takeLate(act: Active, now: number, maxMs: number) {
  const at = (id: string) => act.sent?.[id]?.at ?? act.typedAt;
  const ids = act.ids.filter((id) => now - at(id) >= maxMs);
  if (!ids.length) return null;
  act.ids = act.ids.filter((id) => !ids.includes(id));
  const first = act.sent?.[ids[0]] ?? act;
  return {
    ids,
    minutes: Math.round((now - at(ids[0])) / 60_000),
    artifact: first.artifact,
    url: first.url,
  };
}

const NO_START_MS = 2 * 60_000;

export class QueueAge {
  private at = new Map<string, number>();
  private born = new Map<string, string>();
  private routes = new Map<string, string>();
  private batches = new Map<string, string>();

  constructor(
    private readonly now: () => number,
    private readonly maxMs: () => number = () => QUEUE_MAX_AGE_MS,
    private readonly instanceOf?: (agent: string) => string | null,
  ) {}

  mark(id: string, agent: string, instance?: unknown): void {
    this.at.set(id, this.now());
    const born =
      typeof instance === "string" ? instance : this.instanceOf?.(agent);
    if (born != null) this.born.set(id, born);
  }

  forget(id: string): void {
    this.at.delete(id);
    this.born.delete(id);
    this.batches.delete(id);
  }

  saved(id: string): { instance?: string; batch?: string } {
    const born = this.born.get(id);
    const batch = this.batches.get(id);
    return {
      ...(born === undefined ? {} : { instance: born }),
      ...(batch === undefined ? {} : { batch }),
    };
  }

  restore(
    id: string,
    agent: string,
    was: { instance?: unknown; batch?: unknown },
  ): void {
    this.mark(id, agent, was.instance);
    if (typeof was.batch === "string") this.batches.set(id, was.batch);
  }

  async regroup(
    agents: Pick<DeliveryAgents, "holds">,
    agent: string,
    batch: Delivery[],
    queue: Delivery[],
  ): Promise<void> {
    const key = this.batchKey(batch);
    const out = queue.filter(
      (dv) => !batch.includes(dv) && this.batches.get(dv.id) === key,
    );
    if (out.length && !(await agents.holds?.(agent, key))) this.release(out);
    this.keepTogether(batch);
  }

  private keepTogether(items: Delivery[]): void {
    const key = this.batchKey(items);
    for (const dv of items) this.batches.set(dv.id, key);
  }

  private batchKey(items: Delivery[]): string {
    return (
      this.batches.get(items[0].id) ?? items.map((dv) => dv.id).join("|")
    );
  }

  release(items: Delivery[]): void {
    for (const dv of items) this.batches.delete(dv.id);
  }

  batchSize(queue: Delivery[], texts: string[], cap: number): number {
    const first = this.batches.get(queue[0].id);
    if (first !== undefined) {
      const n = queue.findIndex((dv) => this.batches.get(dv.id) !== first);
      return n < 0 ? queue.length : n;
    }
    const saved = queue.findIndex((dv) => this.batches.has(dv.id));
    const end = saved < 0 ? queue.length : saved;
    if (!(cap > 0)) return end;
    let n = 0;
    let total = 0;
    while (n < end && (n === 0 || total + texts[n].length <= cap))
      total += texts[n++].length;
    return n;
  }

  private typingNow = new Set<string>();
  private inHand = new Map<string, Delivery[]>();

  typingOver(agent: string): void {
    this.inHand.delete(agent);
  }

  withTyping(
    queue: ReadonlyMap<string, Delivery[]>,
    dropped: ReadonlySet<string>,
  ): Map<string, Delivery[]> {
    const all = new Map(queue);
    for (const [agent, items] of this.inHand)
      all.set(agent, [
        ...items.filter((dv) => !dropped.has(dv.id)),
        ...(queue.get(agent) ?? []),
      ]);
    return all;
  }

  async type(
    agents: Pick<DeliveryAgents, "type" | "route">,
    agent: string,
    items: Delivery[],
    text: string,
  ): Promise<boolean | "spent"> {
    if (this.replaced(agent, items)) return false;
    this.inHand.set(agent, items);
    for (const dv of items) this.typingNow.add(dv.id);
    try {
      const sender: Sender = items.some((dv) => !dv.id.startsWith(EMBED_PREFIX))
        ? { kind: "hub" }
        : { kind: "den" };
      let spent = false;
      const typed = await agents.type(
        agent,
        text,
        sender,
        items.map((dv) => dv.id).join("|"),
        { once: this.batchKey(items), onSpent: () => (spent = true) },
      );
      if (spent) return "spent";
      const route = typed ? agents.route?.(agent) : undefined;
      if (route) for (const dv of items) this.routes.set(dv.id, route);
      return typed;
    } finally {
      for (const dv of items) this.typingNow.delete(dv.id);
    }
  }

  async turnOver(
    d: { agents: Pick<DeliveryAgents, "turnEnded" | "awaitingSeen"> },
    agent: string,
    act: { sawBusy: boolean; said?: string[]; typedAt: number },
  ): Promise<boolean> {
    if (await d.agents.awaitingSeen?.(agent)) return false;
    if (act.sawBusy || this.now() - act.typedAt >= NO_START_MS) return true;
    const read = d.agents.turnEnded?.(agent, act.said ?? [], act.typedAt);
    return (await read) === true;
  }

  routeOf(id: string): { route?: string } {
    const route = this.routes.get(id);
    return route ? { route } : {};
  }

  inFlight(id: string): boolean {
    return this.typingNow.has(id);
  }

  private replaced(agent: string, items: Delivery[]): boolean {
    return items.some((dv) => {
      const born = this.born.get(dv.id);
      return born !== undefined && this.instanceOf?.(agent) !== born;
    });
  }

  async stale(
    agent: string,
    items: Delivery[],
    belongs: (dv: Delivery) => Promise<boolean>,
  ): Promise<Delivery[]> {
    const out: Delivery[] = [];
    for (const dv of items) {
      const at = this.at.get(dv.id);
      if (at !== undefined && this.now() - at > this.maxMs()) out.push(dv);
      else if (this.replaced(agent, [dv])) out.push(dv);
      else if (dv.project && !(await belongs(dv))) out.push(dv);
    }
    return out;
  }
}

export function carriedThreads(d: Delivery): string[] {
  const out = new Set<string>(d.thread.id ? [d.thread.id] : []);
  for (const r of d.replyWith ?? [])
    if (typeof r.args.thread === "string" && r.args.thread)
      out.add(r.args.thread);
  return [...out];
}
