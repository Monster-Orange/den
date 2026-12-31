import fs from "node:fs";
import path from "node:path";
import { agentPagePath } from "../shared/agent-links.js";
import {
  cannotResumeWords,
  runtimeName,
} from "../shared/agents/cannot-resume.js";
import {
  readRecord,
  removedDir,
  type AgentRecord,
} from "../shared/agents/records.js";
import { readDenConfig, readUserConfig } from "../shared/den-config.js";
import { getStateDir } from "../shared/paths.js";
import type { NotificationStore } from "../notifications/notifications.js";
import {
  deliveryRaw,
  LOCAL_PREFIX,
  parseDelivery,
  type Delivery,
  type ReadOpts,
} from "./hub-delivery.js";
import {
  ACK_WORDS,
  type AgentState,
  type GoneWhy,
} from "./hub-delivery-types.js";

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
  instance?: string;
}

export const heldWhy = new WeakMap<Delivery, string>();

export function parseHeld(r: unknown, opts: ReadOpts): Delivery | null {
  const dv = parseDelivery(r, opts);
  if (!dv) return null;
  const why = (r as { held_reason?: unknown }).held_reason;
  if (typeof why === "string") heldWhy.set(dv, why.slice(0, 300));
  const text = (r as { text?: unknown }).text;
  if (dv.id.startsWith(LOCAL_PREFIX) && typeof text === "string")
    dv.text = text.slice(0, 40_000);
  return dv;
}

export type Reported = "ok" | "gone" | "failed";

export class Claims extends Set<string> {
  constructor(private readonly ask: (id: string) => Promise<Reported>) {
    super();
  }

  async claim(q: Delivery[]): Promise<Delivery[]> {
    const mine: Delivery[] = [];
    for (const dv of [...q]) {
      if (this.has(dv.id) && !dv.id.startsWith(LOCAL_PREFIX)) {
        const r = await this.ask(dv.id);
        if (r === "failed") break;
        if (r === "gone") continue;
        this.delete(dv.id);
      }
      mine.push(dv);
    }
    return mine;
  }
}

export class GoneList {
  private items: Gone[] = [];
  private toldAt = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly report: (g: Gone, reason: string) => Promise<Reported>,
  ) {}

  lost(state: AgentState, cannotResume?: boolean): GoneWhy | null {
    if (state === "missing") return "agent_removed";
    return state === "stopped" && cannotResume ? "cannot_resume" : null;
  }

  add(
    dvs: Delivery[],
    why: GoneWhy,
    at: number,
    instance?: string | null,
  ): number {
    const born = instance ? { instance } : {};
    for (const dv of dvs)
      this.items.push({ dv, why, at, told: false, ...born });
    const agent = dvs[0]?.agent;
    return this.items.filter((g) => g.dv.agent === agent && g.why === why)
      .length;
  }

  async tell(only?: Delivery[]): Promise<void> {
    for (const g of [...this.items]) {
      if (g.told || (only && !only.includes(g.dv))) continue;
      const reason = goneWords(g.why, g.dv.agent);
      if ((await this.report(g, reason)) !== "failed") g.told = true;
    }
  }

  async tend(now: number, keepMs: number, everyMs: number): Promise<void> {
    if (keepMs > 0) this.items = this.items.filter((g) => now - g.at < keepMs);
    if (!this.items.some((g) => !g.told) || now - this.toldAt < everyMs) return;
    this.toldAt = now;
    await this.tell();
  }

  has(id: string): boolean {
    return this.items.some((g) => g.dv.id === id);
  }

  list(): NotDelivered[] {
    return this.items.map(({ dv, why, at }) => ({
      id: dv.id,
      agent: dv.agent,
      why,
      at,
      url: dv.thread.url,
    }));
  }

  raw(): Record<string, unknown>[] {
    return this.items.map(({ dv, why, at, told, instance }) => ({
      ...deliveryRaw(dv),
      why,
      at,
      told,
      ...(instance ? { instance } : {}),
    }));
  }

  restore(saved: unknown, parse: (r: unknown) => Delivery | null): void {
    for (const r of Array.isArray(saved) ? saved : []) {
      const dv = parse(r);
      const g = r as {
        why?: unknown;
        at?: unknown;
        told?: unknown;
        instance?: unknown;
      };
      if (!dv || typeof g.at !== "number") continue;
      if (!Object.hasOwn(ACK_WORDS, String(g.why))) continue;
      this.items.push({
        dv,
        why: g.why as GoneWhy,
        at: g.at,
        told: g.told === true,
        ...(typeof g.instance === "string" ? { instance: g.instance } : {}),
      });
    }
  }
}

export function goneKeepDays(
  den: unknown = readDenConfig(),
  user: unknown = readUserConfig(),
): number {
  const of = (c: unknown) =>
    (c as { hub?: { delivery_gone_keep_days?: unknown } } | null)?.hub
      ?.delivery_gone_keep_days;
  const v = of(user) ?? of(den);
  if (v === undefined || v === null) return 30;
  if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v;
  throw new Error(
    "hub.delivery_gone_keep_days must be a number of days, 0 or more (0: keep them)",
  );
}

function lastRecord(id: string): AgentRecord | null {
  const live = readRecord(getStateDir(), id);
  if (live) return live;
  const file = path.join(
    removedDir(getStateDir()),
    `${path.basename(id)}.json`,
  );
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf-8")) as AgentRecord;
}

export function goneWords(why: GoneWhy, agent: string): string {
  if (why !== "cannot_resume") return ACK_WORDS[why];
  const rec = lastRecord(agent);
  return cannotResumeWords(rec ? runtimeName(rec) : undefined);
}

export function goneBell(
  agent: string,
  n: number,
  why: GoneWhy,
  o: {
    store: Pick<NotificationStore, "add">;
    recOf?: (id: string) => AgentRecord | null;
    projectSet?: (rec: AgentRecord) => boolean;
  },
): void {
  const rec = (o.recOf ?? lastRecord)(agent);
  const name = rec?.displayName || rec?.persona || agent;
  const lost = why === "cannot_resume";
  const runtime = lost && rec ? runtimeName(rec) : undefined;
  const settings = new URLSearchParams({ runtime: rec?.runtime ?? "" });
  if (rec && o.projectSet?.(rec)) settings.set("project", rec.workspace);
  o.store.add({
    kind: "service",
    subject: `record:delivery-gone:${agent}`,
    scope: rec ? `workspace/${rec.workspace}` : "den",
    text: `Not delivered to ${name}: ${lost ? cannotResumeWords(runtime) : ACK_WORDS[why]} (${n})`,
    msg: {
      key: `bell.m.deliveryGone.${why}${lost && !runtime ? "_unknown" : ""}`,
      vars: { name, n, ...(runtime ? { runtime } : {}) },
    },
    link:
      lost && rec
        ? `/settings?${settings.toString()}#agents.runtimes`
        : agentPagePath(rec?.workspace, undefined),
  });
}

export function goneKeepMs(): number {
  let days = 30;
  try {
    days = goneKeepDays();
  } catch {
    days = 30;
  }
  return days * 86_400_000;
}
