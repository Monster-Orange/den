import { PASS_NOTICE_AFTER } from "./mcp-wait.js";
import type { NotificationStore } from "../notifications/notifications.js";
import { ThrowawaySweeper, type Docker } from "./ephemeral.js";
import { embedDelivery, type Delivery } from "../hub-link/hub-delivery.js";
import {
  gateLocked,
  type GateStore,
  type GateEventRow,
} from "./store.js";
import { gateOverrunWaiting } from "./gate-overrun-bell.js";

export interface GateNoticeDeps {
  store: () => GateStore;
  install: string;
  projectOf: (agent: string) => string | null;
  relay: (dv: Delivery) => Promise<boolean>;
  atPrompt?: (agent: string) => Promise<boolean>;
  bell: (n: Parameters<NotificationStore["add"]>[0]) => void;
  log?: (line: string) => void;
  now?: () => number;
  docker?: Docker;
}

export const GATE_NOTICE_MS = 10_000;

const agentOf = (actor: string | undefined) =>
  actor?.startsWith("agent:") ? actor.slice("agent:".length) : null;

const ENDS = new Set<string>([
  "released",
  "taken-back-gone",
  "taken-back-lapsed",
  "taken-back-revoked",
  "ended-early",
]);

const mins = (n: number) => `${Math.max(1, Math.round(n))} min`;

const passNotice = (
  r: GateEventRow,
  agent: string,
  project: string,
): Delivery =>
  embedDelivery({
    id: `gate-passes-${r.id}`,
    agent,
    project,
    origin: "Den gate slots",
    text: `Den: your gate slot ask ${r.id} ("${r.label}") was passed ${r.passes} times unclaimed. Claim it by calling gate_slot_request with its id, or cancel it with gate_slot_release.`,
    at: Date.parse(r.at),
  });

export class GateNotices {
  private from = 0;
  private pending: Delivery[] = [];
  private toldOverrun = new Set<string>();

  private readonly sweeper?: ThrowawaySweeper;
  sweeping: Promise<unknown> = Promise.resolve();

  constructor(private readonly d: GateNoticeDeps) {
    if (d.docker) this.sweeper = new ThrowawaySweeper(d.store, d.docker, d.now);
  }

  start(): void {
    this.from = this.d.store().eventsEnd();
  }

  async tick(): Promise<void> {
    const store = this.d.store();
    await this.holdForPrompt(store);
    await gateLocked(() => store.list());
    const { rows, next } = store.eventsFrom(this.from);
    this.from = next;
    if (this.sweeper && store.settings().throwawaySweep) {
      const ended = rows.some((r) => ENDS.has(r.event));
      if (this.sweeper.due(ended))
        this.sweeping = this.sweeper.tick(ended).catch(() => []);
    }
    const out = this.pending.splice(0);
    for (const r of rows) {
      if (!r.install || r.install !== this.d.install) continue;
      const agent = agentOf(r.actor);
      if (!agent) continue;
      const project = this.d.projectOf(agent);
      if (!project) continue;
      if (r.event === "taken-back-lapsed") {
        this.lapsedBell(r, agent, project);
        continue;
      }
      if (r.event === "passed-unclaimed" && r.passes === PASS_NOTICE_AFTER)
        out.push(passNotice(r, agent, project));
      const text = await gateLocked(() => this.textOf(store, r));
      if (text)
        out.push(
          embedDelivery({
            id: `gate-${r.id}-${r.event}-${Date.parse(r.at)}`,
            agent,
            project,
            origin: "Den gate slots",
            text,
            at: Date.parse(r.at),
          }),
        );
    }
    out.push(...this.overrunLines(store));
    for (const dv of out) {
      let held = false;
      try {
        held = await this.d.relay(dv);
      } catch {
        held = false;
      }
      if (!held) this.pending.push(dv);
    }
  }

  private async holdForPrompt(store: GateStore): Promise<void> {
    if (!this.d.atPrompt) return;
    for (const e of store.peekAll()) {
      if (e.grantedAt || e.mcp?.install !== this.d.install) continue;
      const agent = agentOf(e.actor);
      if (!agent || !this.d.projectOf(agent)) continue;
      const at = await this.d.atPrompt(agent).catch(() => true);
      await gateLocked(() => store.markAway(e.id, !at));
    }
  }

  private overrunLines(store: GateStore): Delivery[] {
    const now = this.d.now ? this.d.now() : store.clock();
    const entries = store.peekAll();
    const live = new Set(entries.map((e) => e.id));
    for (const id of this.toldOverrun)
      if (!live.has(id)) this.toldOverrun.delete(id);
    const out: Delivery[] = [];
    for (const w of gateOverrunWaiting(entries, store.settings(), now)) {
      if (!w.agent || this.toldOverrun.has(w.id)) continue;
      const e = entries.find((x) => x.id === w.id);
      if (e?.mcp && e.mcp.install !== this.d.install) continue;
      const project = this.d.projectOf(w.agent);
      if (!project) continue;
      this.toldOverrun.add(w.id);
      out.push(
        embedDelivery({
          id: `gate-overrun-${w.id}`,
          agent: w.agent,
          project,
          origin: "Den gate slots",
          text: `Den: your ${w.slot} gate slot ${w.id} ("${w.label}") is ${mins(w.overMin)} past its ${mins(w.estimateMin)} estimate. Release it with gate_slot_release, or let its command finish.`,
          at: now,
        }),
      );
    }
    return out;
  }

  private textOf(store: GateStore, r: GateEventRow): string | null {
    if (r.event === "granted" && r.claimBy) {
      if (store.peek(r.id)?.mcp?.claimBy !== r.claimBy) return null;
      return `Den: your ${r.kind} slot is granted: ${r.id}. Call gate_slot_request with this id to start; it passes to the next in line after ${mins((Date.parse(r.claimBy) - Date.parse(r.at)) / 60_000)}.`;
    }
    if (r.event === "passed-unclaimed") {
      const place = store.place(r.id);
      const where =
        place > 0
          ? `You are back in line (place ${place}); Den tells you when it is yours again.`
          : "Ask gate_slot_request again when you are ready.";
      return `Den: your ${r.kind} slot ${r.id} passed to the next in line: it wasn't claimed within ${mins(store.settings().claimMinutes)}. ${where}`;
    }
    return null;
  }

  private lapsedBell(r: GateEventRow, agent: string, project: string): void {
    try {
      this.d.bell({
        kind: "service",
        subject: `record:gate-lapsed-${r.id}`,
        scope: `workspace/${project}`,
        text: `${agent}'s ${r.kind} gate slot "${r.label}" lapsed: not renewed, and past its estimate. The next in line started.`,
        msg: {
          key: "bell.m.gateLapsed",
          vars: { name: agent, kind: r.kind, label: r.label },
        },
        link: "/agents",
      });
    } catch (e) {
      this.d.log?.(
        `gate notices: the bell: ${String((e as Error)?.message ?? e).slice(0, 200)}`,
      );
    }
  }
}

let timer: NodeJS.Timeout | null = null;

export function startGateNotices(d: GateNoticeDeps): GateNotices {
  const n = new GateNotices(d);
  n.start();
  if (timer) clearInterval(timer);
  let busy = false;
  timer = setInterval(() => {
    if (busy) return;
    busy = true;
    n.tick()
      .catch((e) =>
        d.log?.(
          `gate notices: ${String((e as Error)?.message ?? e).slice(0, 200)}`,
        ),
      )
      .finally(() => (busy = false));
  }, GATE_NOTICE_MS);
  timer.unref();
  return n;
}
