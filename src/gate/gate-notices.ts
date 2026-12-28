import { PASS_NOTICE_AFTER } from "./mcp-wait.js";
import type { NotificationStore } from "../notifications/notifications.js";
import { ThrowawaySweeper, type Docker } from "./ephemeral.js";
import { embedDelivery, type Delivery } from "../hub-link/hub-delivery.js";
import { gateLocked, type GateStore, type GateEventRow } from "./store.js";
import { gateOverrunWaiting } from "./gate-overrun-bell.js";
import { installOf, type GateEntry } from "./rules.js";
import {
  GIVEN_BACK_CODE,
  GIVEN_BACK_WORDS,
  giveBackStuck,
  type GivenBack,
} from "./give-back.js";

export interface GateNoticeDeps {
  store: () => GateStore;
  install: string;
  projectOf: (agent: string) => string | null;
  relay: (dv: Delivery) => Promise<boolean>;
  atPrompt?: (agent: string) => Promise<boolean>;
  awayWhy?: (agent: string) => string | null;
  awayCode?: (agent: string) => string | null;
  tell?: (agent: string, text: string, id: string) => Promise<boolean>;
  bell: (n: Parameters<NotificationStore["add"]>[0]) => void;
  log?: (line: string) => void;
  now?: () => number;
  docker?: Docker;
  holderIdle?: (agent: string) => Promise<boolean>;
  leadOf?: (project: string, agent: string) => Promise<string | null>;
  audit?: (a: {
    id: string;
    code: string;
    text: string;
    project: string;
  }) => void;
}

export const GATE_NOTICE_MS = 10_000;
const LATE_MS = 60_000;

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

function overrunBasis(
  w: { estimateMin: number; askedMin?: number },
  against = false,
): string {
  if (w.askedMin === undefined)
    return `${against ? "a " : "its "}${mins(w.estimateMin)} estimate`;
  return `the ${mins(w.estimateMin)} it usually takes (${against ? "asked for" : "you asked for"} ${mins(w.askedMin)})`;
}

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
  private truth = new Map<
    string,
    {
      slot: string;
      kind: "overrun" | "granted" | "waiting" | "passes" | "skipped";
      claimBy?: string;
    }
  >();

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
    await this.giveBack(store);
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
        out.push(this.about(passNotice(r, agent, project), r.id, "passes"));
      const text = await gateLocked(() => this.textOf(store, r));
      if (text)
        out.push(
          this.about(
            embedDelivery({
              id: `gate-${r.id}-${r.event}-${Date.parse(r.at)}`,
              agent,
              project,
              origin: "Den gate slots",
              text,
              at: Date.parse(r.at),
            }),
            r.id,
            r.event === "granted" ? "granted" : "waiting",
            r.claimBy,
          ),
        );
    }
    out.push(...(await this.overrunLines(store)));
    const live = new Set(store.peekAll().map((e) => e.id));
    const now = this.nowOf(store);
    const newest = new Map<string, string>();
    for (const dv of out) {
      const t = this.truth.get(dv.id);
      if (t && (t.kind === "granted" || t.kind === "waiting"))
        newest.set(`${t.slot}:${dv.agent}`, dv.id);
    }
    for (const dv of out) {
      const t = this.truth.get(dv.id);
      if (
        t &&
        (t.kind === "granted" || t.kind === "waiting") &&
        newest.get(`${t.slot}:${dv.agent}`) !== dv.id
      ) {
        this.truth.delete(dv.id);
        continue;
      }
      if (this.stale(store, live, dv)) {
        this.truth.delete(dv.id);
        continue;
      }
      let held = false;
      try {
        held = await this.d.relay(this.aged(dv, now));
      } catch {
        held = false;
      }
      if (held) this.truth.delete(dv.id);
      else this.pending.push(dv);
    }
  }

  private about(
    dv: Delivery,
    slot: string,
    kind: "overrun" | "granted" | "waiting" | "passes" | "skipped",
    claimBy?: string,
  ): Delivery {
    this.truth.set(dv.id, { slot, kind, claimBy });
    return dv;
  }

  private stale(store: GateStore, live: Set<string>, dv: Delivery): boolean {
    const t = this.truth.get(dv.id);
    if (!t) return false;
    if (!live.has(t.slot)) return true;
    if (t.kind === "skipped" && store.peek(t.slot)?.grantedAt) return true;
    return (
      t.kind === "granted" && store.peek(t.slot)?.mcp?.claimBy !== t.claimBy
    );
  }

  private aged(dv: Delivery, now: number): Delivery {
    const age = now - Date.parse(dv.createdAt);
    return age > LATE_MS
      ? {
          ...dv,
          text: `${dv.text} (Den wrote this ${mins(age / 60_000)} ago.)`,
        }
      : dv;
  }

  private async holdForPrompt(store: GateStore): Promise<void> {
    if (!this.d.atPrompt) return;
    for (const e of store.peekAll()) {
      if (e.grantedAt || e.mcp?.install !== this.d.install) continue;
      const agent = agentOf(e.actor);
      if (!agent || !this.d.projectOf(agent)) continue;
      const at = await this.d.atPrompt(agent).catch(() => true);
      const why = at ? undefined : (this.d.awayWhy?.(agent) ?? undefined);
      const code = at ? undefined : (this.d.awayCode?.(agent) ?? undefined);
      const due = await gateLocked(() =>
        store.markAway(e.id, !at, why, code),
      );
      if (due) await this.tellSkipped(agent, due.entry, due.skippedMs);
    }
  }

  private async tellSkipped(
    agent: string,
    e: GateEntry,
    skippedMs: number,
  ): Promise<void> {
    const id = `gate-skipped-${e.id}`;
    const why = e.mcp?.awayWhy ? ` (${e.mcp.awayWhy})` : "";
    const text = `Den: your ${e.kind} gate slot ask ${e.id} ("${e.label}") has been skipped for ${mins(skippedMs / 60_000)}: Den reads you as not at your prompt${why}. Ask gate_slot_request with its id to see where it stands, or give it back with gate_slot_release and use \`gate run\`, which waits for its own slot.`;
    const sent = await this.d.tell?.(agent, text, id).catch(() => false);
    if (sent) return;
    this.pending.push(
      this.about(
        this.line(id, agent, this.d.projectOf(agent)!, text, this.nowOf(this.d.store())),
        e.id,
        "skipped",
      ),
    );
  }

  private line(
    id: string,
    agent: string,
    project: string,
    text: string,
    at: number,
  ): Delivery {
    return embedDelivery({
      id,
      agent,
      project,
      origin: "Den gate slots",
      text,
      at,
    });
  }

  private nowOf(store: GateStore): number {
    return this.d.now ? this.d.now() : store.clock();
  }

  private async giveBack(store: GateStore): Promise<void> {
    if (!this.d.holderIdle) return;
    const now = this.nowOf(store);
    const ended = await giveBackStuck(store, {
      install: this.d.install,
      now,
      projectOf: this.d.projectOf,
      holderIdle: this.d.holderIdle,
    });
    for (const g of ended) this.tellGivenBack(g, now);
  }

  private tellGivenBack(g: GivenBack, now: number): void {
    const silent = this.d.store().settings().holderSilentMinutes;
    this.pending.push(
      this.line(
        `gate-given-back-${g.id}`,
        g.agent,
        g.project,
        `Den: your ${g.kind} gate slot ${g.id} ("${g.label}") was ${GIVEN_BACK_WORDS}. You were stopped or waiting on a dialog, it had held ${mins(g.heldMin)} against a ${mins(g.estimateMin)} estimate, and its command had been silent for ${mins(silent)}. Den stopped the command if the gate ran it. Run it again if you still need the result.`,
        now,
      ),
    );
    this.note(() => {
      this.d.audit?.({
        id: g.id,
        code: GIVEN_BACK_CODE,
        text: GIVEN_BACK_WORDS,
        project: g.project,
      });
      this.d.bell({
        kind: "service",
        subject: `record:gate-given-back-${g.id}`,
        scope: `workspace/${g.project}`,
        text: `${g.agent}'s ${g.kind} gate slot "${g.label}" was ${GIVEN_BACK_WORDS}.`,
        msg: {
          key: "bell.m.gateGivenBack",
          vars: { name: g.agent, kind: g.kind, label: g.label },
        },
        link: "/agents",
      });
    });
  }

  private note(write: () => void): void {
    try {
      write();
    } catch (e) {
      this.d.log?.(
        `gate notices: the bell: ${String((e as Error)?.message ?? e).slice(0, 200)}`,
      );
    }
  }

  private async overrunLines(store: GateStore): Promise<Delivery[]> {
    const now = this.nowOf(store);
    const entries = store.peekAll();
    const live = new Set(entries.map((e) => e.id));
    for (const id of this.toldOverrun)
      if (!live.has(id)) this.toldOverrun.delete(id);
    const out: Delivery[] = [];
    for (const w of gateOverrunWaiting(entries, store.settings(), now)) {
      if (!w.agent || this.toldOverrun.has(w.id)) continue;
      const e = entries.find((x) => x.id === w.id);
      const from = e && installOf(e);
      if (from && from !== this.d.install) continue;
      const project = this.d.projectOf(w.agent);
      if (!project) continue;
      this.toldOverrun.add(w.id);
      const note = (dv: Delivery): Delivery => this.about(dv, w.id, "overrun");
      const slot = `${w.slot} gate slot ${w.id} ("${w.label}"${e?.cmd ? `, ${e.cmd}` : ""})`;
      const ran = `has run ${mins((now - Date.parse(w.since)) / 60_000)}`;
      out.push(
        note(
          this.line(
            `gate-overrun-${w.id}`,
            w.agent,
            project,
            `Den: your ${slot} ${ran}, ${mins(w.overMin)} past ${overrunBasis(w)}. Release it with gate_slot_release, or let its command finish.`,
            now,
          ),
        ),
      );
      const lead = await this.d.leadOf?.(project, w.agent).catch(() => null);
      if (lead && lead !== w.agent)
        out.push(
          note(
            this.line(
              `gate-overrun-lead-${w.id}`,
              lead,
              project,
              `Den: ${w.agent}'s ${slot} ${ran} against ${overrunBasis(w, true)}. You are this project's lead.`,
              now,
            ),
          ),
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
    this.note(() =>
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
      }),
    );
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
