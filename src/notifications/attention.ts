import { agentPagePath } from "../shared/agent-links.js";
import {
  isOpenAsk,
  type NoteMsg,
  type Notification,
  type NotificationStore,
} from "./notifications.js";
import { trimWhat } from "../shared/agents/guardrails/attention-hook.js";
import { leadAskText } from "../ui/server/lead-routing.js";
import { STATUS_STATES, type StatusState } from "../sessions/bell.js";
import { fromTerm, type TermStatus } from "../shared/agents/detect/index.js";

export interface StatusReport {
  agent: string;
  workspace: string;
  state: StatusState;
  at: string;
}

export type WaitingWhy = "permission" | "input" | "asked";

export function rowWhy(n: Notification): "permission" | "asked" | null {
  const k = n.msg?.key;
  if (k === "bell.m.permission" || k === "bell.m.permissionWhat")
    return "permission";
  if (k === "bell.m.asked") return "asked";
  if (k) return null;
  if (/ needs your permission(:|$)/.test(n.text)) return "permission";
  if (/ asked: /.test(n.text)) return "asked";
  return null;
}

const KEPT_WHAT: Record<string, string> = {
  "bell.m.permissionWhat": "what",
  "bell.m.asked": "text",
};

export function keptWhat(n: Notification): string {
  if (n.msg?.key) {
    const v = n.msg.vars[KEPT_WHAT[n.msg.key] ?? ""];
    return typeof v === "string" ? trimWhat(v) : "";
  }
  const m = / needs your permission: (.+)$| asked: (.+)$/s.exec(n.text);
  return trimWhat(m?.[1] ?? m?.[2] ?? "");
}

export function typingHeld(
  why: ReadonlyMap<string, string>,
  approvalActors: Iterable<string>,
  paused: Iterable<string> = [],
): Set<string> {
  const out = new Set<string>(paused);
  for (const [agent, w] of why) if (w !== "input") out.add(agent);
  for (const actor of approvalActors)
    if (actor.startsWith("agent:")) out.add(actor.slice("agent:".length));
  return out;
}

export function deliveryHeld(
  why: ReadonlyMap<string, string>,
  paused: Iterable<string> = [],
): Set<string> {
  const asked = new Map([...why].filter(([, w]) => w !== "asked"));
  return typingHeld(asked, [], paused);
}

export interface AttentionDeps {
  store: NotificationStore;
  turnEnded?: (agent: string, at: number) => void;
  activity?: (agent: string, working: boolean) => void;
  outputMark: (agent: string) => Promise<string | null>;
  nameOf: (agent: string) => string;
  now?: () => number;
  lookingMs?: number;
  hooked?: (agent: string) => boolean;
  endedAsking?: (agent: string) => Promise<string | null>;
  ended?: (
    agents: readonly string[],
  ) => Promise<ReadonlyMap<string, "stopped" | "exited">>;
  dialogOpen?: (agent: string) => Promise<boolean | null>;
  leadOf?: (agent: string, workspace: string) => Promise<string | null>;
  tellLead?: (lead: string, text: string) => Promise<boolean>;
  tell?: (agent: string, text: string) => Promise<boolean>;
  alert?: (n: {
    agent: string;
    workspace: string;
    why: "permission" | "asked" | "finished";
  }) => void;
}

export const SETTLE_MS = 4000;
export const RESUME_AFTER_MS = 1000;

export function ownRun(
  w: { why: WaitingWhy; what: string; input?: string },
  run: { what: string; input?: string },
): boolean {
  return (
    w.why === "permission" &&
    !!w.what &&
    w.what === run.what &&
    (!w.input || !run.input || w.input === run.input)
  );
}

export interface WaitingDetail {
  why: WaitingWhy;
  what: string;
  since: string;
}

interface SettledAsk {
  id: string;
  reason: string;
  name: string;
  question: string;
  typed: boolean;
}

function settledSay(
  how: "agent" | "person" | "late",
  v: { name: string; question: string; reason: string },
): { text: string; msg: NoteMsg } {
  const vars = { name: v.name, text: v.question, reason: v.reason };
  if (how === "late")
    return {
      text: `${v.name}'s question was settled: ${v.reason}; your answer came after it and was passed on (${v.question})`,
      msg: { key: "bell.m.settledLate", vars },
    };
  if (how === "person")
    return {
      text: `You withdrew ${v.name}'s question, settled: ${v.reason} (${v.question})`,
      msg: { key: "bell.m.settledYou", vars },
    };
  return {
    text: `${v.name} withdrew its question, settled: ${v.reason} (${v.question})`,
    msg: { key: "bell.m.settled", vars },
  };
}

interface Waiting {
  why: WaitingWhy;
  text: string;
  what: string;
  at: number;
  mark: string | null;
  workspace: string;
  byHook: boolean;
  byStatus?: boolean;
  fromStatus?: boolean;
  input?: string;
  lead?: string;
  turn?: boolean;
  dialog?: boolean;
  rowed?: boolean;
}

export class Attention {
  private readonly waiting = new Map<string, Waiting>();
  private readonly settledAsks = new Map<string, SettledAsk>();
  private readonly looking = new Map<string, number>();
  private readonly working = new Map<string, number>();
  private readonly now: () => number;
  private readonly bellSeen = new Map<string, string>();
  private readonly statusSeen = new Map<string, string>();
  private readonly status = new Map<string, StatusState>();
  private readonly statusAt = new Map<string, string>();
  private orphansLeft = true;
  private seq = 0;
  private readonly lastRun = new Map<
    string,
    { seq: number; at: number; what: string; input?: string }
  >();

  constructor(private readonly d: AttentionDeps) {
    this.now = d.now ?? Date.now;
  }

  nameOf(agent: string): string {
    return this.d.nameOf(agent);
  }

  workingNow(): Map<string, number> {
    return new Map(this.working);
  }

  private turnEnd(agent: string): void {
    this.working.delete(agent);
    try {
      this.d.turnEnded?.(agent, this.now());
    } catch {
      /* empty */
    }
  }

  waitingNow(): Map<string, WaitingWhy> {
    return new Map([...this.waiting].map(([a, w]) => [a, w.why]));
  }

  waitingKind(agent: string): WaitingWhy | "ask-dialog" | undefined {
    const w = this.waiting.get(agent);
    return w?.why === "asked" && w.dialog ? "ask-dialog" : w?.why;
  }

  statusNow(): Map<string, StatusState> {
    return new Map(this.status);
  }

  activityNow(): Map<string, "working" | "idle"> {
    const out = new Map<string, "working" | "idle">();
    for (const [agent, state] of this.status) {
      const { status } = fromTerm(state);
      if (status === "working" || status === "idle") out.set(agent, status);
    }
    return out;
  }

  termOf(agent: string): TermStatus | undefined {
    const state = this.status.get(agent);
    const at = this.statusAt.get(agent);
    return state && at ? { state, at } : undefined;
  }

  waitingDetail(agent: string): WaitingDetail | undefined {
    const w = this.waiting.get(agent);
    return w
      ? { why: w.why, what: w.what, since: new Date(w.at).toISOString() }
      : undefined;
  }

  lookingAt(agents: readonly string[]): void {
    const until = this.now() + (this.d.lookingMs ?? 10_000);
    for (const a of agents) this.looking.set(a, until);
  }

  private onScreen(agent: string): boolean {
    const u = this.looking.get(agent);
    if (u === undefined) return false;
    if (u > this.now()) return true;
    this.looking.delete(agent);
    return false;
  }

  async event(
    agent: string,
    workspace: string,
    ev:
      | {
          event: "waiting";
          why: WaitingWhy;
          text?: string;
          what?: string;
          idle?: boolean;
          hooked?: boolean;
          input?: string;
          turn?: boolean;
          dialog?: boolean;
          status?: boolean;
        }
      | { event: "finished"; text?: string; question?: string }
      | {
          event: "resumed";
          from: "tool" | "prompt" | "session";
          what?: string;
          input?: string;
        },
  ): Promise<{ lead: string; askId?: string } | void> {
    const subject = `agent:${agent}`;
    const scope = `workspace/${workspace}`;
    const name = this.d.nameOf(agent);
    const link = agentPagePath(workspace, agent);
    const seq = ++this.seq;
    try {
      if (ev.event !== "resumed") this.d.activity?.(agent, false);
      else if (ev.from !== "session") this.d.activity?.(agent, true);
    } catch {
      /* empty */
    }
    const arrived = this.now();
    if (ev.event === "resumed") {
      const run =
        ev.from === "tool" && ev.what
          ? { seq, at: arrived, what: ev.what, input: ev.input }
          : undefined;
      if (run) this.lastRun.set(agent, run);
      if (ev.from !== "session" && !this.working.has(agent))
        this.working.set(agent, arrived);
      if (ev.from === "prompt") await this.lateAnswer(agent);
      const w = this.waiting.get(agent);
      if (!w) return;
      if (run && ownRun(w, run)) {
        this.lastRun.delete(agent);
        this.clear(agent);
        return;
      }
      if (ev.from === "session") {
        if (w.why !== "asked" || w.dialog) this.clear(agent);
        return;
      }
      if (openAsk(w) || this.now() - w.at < RESUME_AFTER_MS) return;
      if (w.why === "asked" && ev.from !== "prompt" && !w.dialog) return;
      this.clear(agent);
      return;
    }
    if (ev.event === "finished") {
      this.working.delete(agent);
      const prior = this.waiting.get(agent);
      if (prior?.why === "asked" && !prior.turn && !prior.dialog) return;
      const q =
        ev.question ||
        (this.d.endedAsking
          ? await this.d.endedAsking(agent).catch(() => null)
          : null);
      if (this.waiting.get(agent) !== prior) return;
      if (prior?.turn && q && prior.text === `${name} asked: ${q}`) return;
      this.clear(agent);
      if (openAsk(this.waiting.get(agent))) return this.turnEnd(agent);
      if (q)
        return this.event(agent, workspace, {
          event: "waiting",
          why: "asked",
          text: q,
          hooked: true,
          turn: true,
        });
      this.turnEnd(agent);
      this.d.store.add({
        kind: "finished",
        subject,
        scope,
        text: ev.text ? `${name}: ${ev.text}` : `${name} finished its turn`,
        msg: ev.text
          ? { key: "bell.m.said", vars: { name, text: ev.text } }
          : { key: "bell.m.turn", vars: { name } },
        link,
      });
      if (!this.onScreen(agent))
        try {
          this.d.alert?.({ agent, workspace, why: "finished" });
        } catch {
          /* empty */
        }
      return;
    }
    const prev = this.waiting.get(agent);
    if (
      prev?.why === "asked" &&
      prev.dialog &&
      ev.why === "permission" &&
      (!ev.input || /AskUserQuestion/.test(`${ev.what ?? ""} ${ev.text ?? ""}`))
    )
      return;
    this.working.delete(agent);
    const hookless =
      ev.hooked !== true && prev?.byHook !== true && !this.d.hooked?.(agent);
    if (ev.why === "input" && hookless && !prev) this.turnEnd(agent);
    if (
      ev.idle === true &&
      prev?.why === "permission" &&
      this.now() - prev.at >= RESUME_AFTER_MS
    ) {
      this.clear(agent);
      return;
    }
    const what =
      prev?.why === ev.why && prev.what
        ? prev.what
        : trimWhat(ev.what ?? ev.text ?? "");
    const text =
      ev.why === "permission"
        ? what
          ? `${name} needs your permission: ${what}`
          : `${name} needs your permission`
        : ev.why === "asked"
          ? `${name} asked: ${ev.text ?? ""}`
          : `${name} is waiting for you`;
    const msg: NoteMsg =
      ev.why === "permission"
        ? what
          ? { key: "bell.m.permissionWhat", vars: { name, what } }
          : { key: "bell.m.permission", vars: { name } }
        : ev.why === "asked"
          ? {
              key: "bell.m.asked",
              vars: {
                name,
                text: ev.text ?? "",
                ...(ev.turn ? { turn: 1 } : {}),
                ...(ev.dialog ? { dialog: 1 } : {}),
              },
            }
          : { key: "bell.m.input", vars: { name } };
    if (prev?.why === "asked" && ev.why === "input") return;
    const hooked =
      ev.hooked === true || prev?.byHook === true || !!this.d.hooked?.(agent);
    if (ev.why === "input" && hooked) return;
    const q = ev.text ?? "";
    const lead =
      ev.why !== "asked" || ev.dialog
        ? undefined
        : prev?.why === "asked" && prev.lead && prev.text === text
          ? prev.lead
          : await this.toLead(agent, workspace, name, q);
    const mark = await this.d.outputMark(agent);
    const ran = this.lastRun.get(agent);
    if (
      ev.why === "permission" &&
      ran &&
      (ran.seq > seq || arrived - ran.at < RESUME_AFTER_MS) &&
      ownRun(
        { why: ev.why, what: trimWhat(ev.what ?? ""), input: ev.input },
        ran,
      )
    ) {
      this.lastRun.delete(agent);
      if (this.waiting.has(agent)) this.clear(agent);
      return;
    }
    const before = this.waiting.get(agent);
    const cur = openAsk(before) && ev.why !== "asked" ? undefined : before;
    if (ev.why === "asked") this.settledAsks.delete(agent);
    this.waiting.set(agent, {
      why: ev.why,
      text,
      what,
      at: cur?.at ?? this.now(),
      mark,
      workspace,
      byHook: hooked,
      byStatus: ev.status === true || cur?.byStatus === true,
      fromStatus: ev.status === true && (!cur || cur.fromStatus === true),
      input: what === cur?.what ? (cur?.input ?? ev.input) : ev.input,
      ...(lead ? { lead } : {}),
      ...(ev.why === "asked" && ev.turn ? { turn: true } : {}),
      ...(ev.why === "asked" && ev.dialog ? { dialog: true } : {}),
    });
    if (lead) {
      let row: Notification | null | undefined = null;
      if (prev?.lead !== lead || prev.text !== text)
        row = this.d.store.add({
          kind: "finished",
          subject,
          scope,
          text: `${name} asked the lead, ${this.d.nameOf(lead)}: ${q}`,
          msg: {
            key: "bell.m.toLead",
            vars: { name, lead: this.d.nameOf(lead), text: q },
          },
          link,
        });
      row ??= this.d.store
        .list()
        .find(
          (n) =>
            n.subject === subject &&
            !n.settled &&
            n.msg?.key === "bell.m.toLead" &&
            n.msg.vars.text === q,
        );
      return { lead, ...(row ? { askId: row.id } : {}) };
    }
    const looking = this.onScreen(agent);
    if (
      !looking &&
      (ev.why === "permission" || ev.why === "asked") &&
      prev?.why !== ev.why
    )
      try {
        this.d.alert?.({ agent, workspace, why: ev.why });
      } catch {
        /* empty */
      }
    const added = this.d.store.add({
      kind: ev.why === "input" && ev.status !== true ? "finished" : "waiting",
      subject,
      scope,
      text,
      msg,
      link,
    });
    const now = this.waiting.get(agent);
    if (added && now) now.rowed = true;
  }

  private async toLead(
    agent: string,
    workspace: string,
    name: string,
    question: string,
  ): Promise<string | undefined> {
    if (!this.d.leadOf || !this.d.tellLead) return undefined;
    const lead = await this.d.leadOf(agent, workspace).catch(() => null);
    if (!lead || lead === agent) return undefined;
    const busy = this.waiting.get(lead);
    if (busy && busy.why !== "input") return undefined;
    const told = await this.d
      .tellLead(lead, leadAskText(name, agent, question))
      .catch(() => false);
    return told ? lead : undefined;
  }

  typed(agent: string, sent = true): void {
    const s = this.settledAsks.get(agent);
    if (s) s.typed = true;
    const w = this.waiting.get(agent);
    if (!w) return;
    if (!openAsk(w)) this.clear(agent);
    else if (sent) this.drop(agent);
  }

  hasSettled(): boolean {
    return this.settledAsks.size > 0;
  }

  settle(
    agent: string,
    id: string,
    s: { reason: string; by: string },
  ): Notification | null {
    const row = this.d.store.list().find((n) => n.id === id);
    if (!row || row.settled) return null;
    const name = this.d.nameOf(agent);
    const v = row.msg?.vars.text;
    const question =
      typeof v === "string" ? v : row.text.replace(/^.*? asked: /, "");
    const out = this.d.store.settle(
      id,
      s,
      settledSay(s.by === "person" ? "person" : "agent", {
        name,
        question,
        reason: s.reason,
      }),
    );
    if (!out) return null;
    const w = this.waiting.get(agent);
    if (w?.why === "asked") this.clear(agent);
    if (row.msg?.key === "bell.m.toLead" && w?.lead)
      void this.d
        .tellLead?.(
          w.lead,
          `Den: ${name}'s question to you is settled: ${out.settled?.reason ?? s.reason}. It asked: "${question}". Nothing is left to decide.`,
        )
        .catch(() => false);
    this.settledAsks.set(agent, {
      id,
      reason: out.settled?.reason ?? s.reason,
      name,
      question,
      typed: false,
    });
    return out;
  }

  private async lateAnswer(agent: string): Promise<void> {
    const s = this.settledAsks.get(agent);
    if (!s?.typed) return;
    this.settledAsks.delete(agent);
    this.d.store.settledLate(
      s.id,
      settledSay("late", {
        name: s.name,
        question: s.question,
        reason: s.reason,
      }),
    );
    await this.d
      .tell?.(
        agent,
        `Den: your person answered after you withdrew your question (settled: ${s.reason}). Their answer is the input you just got; it is kept. Check whether it changes anything.`,
      )
      .catch(() => false);
  }

  answered(agent: string): void {
    const s = this.settledAsks.get(agent);
    if (s) s.typed = true;
    this.d.store.remove(
      (n) => n.subject === `agent:${agent}` && isOpenAsk(n),
    );
    if (this.waiting.get(agent)?.why === "asked") this.clear(agent);
  }

  approvedAbout(
    agent: string,
    workspace: string,
    keys: string[],
    version?: number,
  ): { agent: string; key: string }[] {
    const out: { agent: string; key: string }[] = [];
    for (const [a, w] of [...this.waiting]) {
      if (w.why !== "asked") continue;
      if (a !== agent && w.workspace !== workspace) continue;
      const key = keys.find((k) => namesKey(w.text, k));
      if (!key) continue;
      const asked = askedVersions(w.text);
      if (
        version !== undefined &&
        asked.size &&
        (asked.size > 1 || !asked.has(version))
      )
        continue;
      this.drop(a);
      out.push({ agent: a, key });
    }
    return out;
  }

  private drop(agent: string): void {
    this.d.store.remove(
      (n) => n.subject === `agent:${agent}` && isOpenAsk(n),
    );
    this.clear(agent);
  }

  private clear(agent: string): void {
    const w = this.waiting.get(agent);
    this.waiting.delete(agent);
    const subject = `agent:${agent}`;
    this.d.store.remove(
      (n) =>
        n.subject === subject &&
        n.kind === "waiting" &&
        !n.settled &&
        !isOpenAsk(n),
    );
    if (w?.why === "input") this.d.store.withdraw(`agent:${agent}`, "finished");
    const asked = this.d.store
      .list()
      .find((n) => n.subject === subject && isOpenAsk(n));
    if (asked)
      this.waiting.set(agent, markFrom(asked, !!this.d.hooked?.(agent)));
  }

  hubFinished(
    agent: string,
    workspace: string,
    w: { count: number; artifact?: string; url?: string },
  ): void {
    if (this.onScreen(agent)) return;
    const name = this.d.nameOf(agent);
    const what = w.count === 1 ? "1 Hub comment" : `${w.count} Hub comments`;
    const vars = { name, n: w.count, artifact: w.artifact ?? "" };
    this.d.store.add({
      kind: "answer",
      subject: `agent:${agent}`,
      scope: `workspace/${workspace}`,
      text: `${name} finished ${what}${w.artifact ? ` on ${w.artifact}` : ""}`,
      msg: { key: w.artifact ? "bell.m.hubOn" : "bell.m.hub", vars },
      link:
        w.url && /^https?:\/\//.test(w.url)
          ? w.url
          : agentPagePath(workspace, agent),
    });
  }

  hubNoAnswer(
    agent: string,
    workspace: string,
    w: { count: number; minutes: number; artifact?: string; url?: string },
  ): void {
    const name = this.d.nameOf(agent);
    const what = w.count === 1 ? "1 Hub comment" : `${w.count} Hub comments`;
    this.d.store.add({
      kind: "answer",
      subject: `agent:${agent}`,
      scope: `workspace/${workspace}`,
      text: `${name}: ${what} typed in, no answer yet after ${w.minutes} min`,
      msg: {
        key: "bell.m.hubNoAnswer",
        vars: { name, n: w.count, m: w.minutes },
      },
      link:
        w.url && /^https?:\/\//.test(w.url)
          ? w.url
          : agentPagePath(workspace, agent),
    });
  }

  async bells(
    list: readonly { agent: string; workspace: string; bellAt: string }[],
  ): Promise<void> {
    for (const b of list) {
      const prev = this.bellSeen.get(b.agent);
      if (prev === b.bellAt) continue;
      this.bellSeen.set(b.agent, b.bellAt);
      if (prev === undefined && this.now() - Date.parse(b.bellAt) > 10_000)
        continue;
      if (this.waiting.has(b.agent)) continue;
      await this.event(b.agent, b.workspace, {
        event: "waiting",
        why: "input",
      });
    }
  }

  async statuses(list: readonly StatusReport[]): Promise<void> {
    for (const r of list) {
      if (!(STATUS_STATES as readonly string[]).includes(r.state)) continue;
      const key = `${r.state}@${r.at}`;
      const prev = this.statusSeen.get(r.agent);
      if (prev === key) continue;
      this.statusSeen.set(r.agent, key);
      this.status.set(r.agent, r.state);
      this.statusAt.set(r.agent, r.at);
      const raises = r.state === "blocked" || r.state === "error";
      if (
        !raises &&
        prev === undefined &&
        this.now() - Date.parse(r.at) > 10_000
      )
        continue;
      const w = this.waiting.get(r.agent);
      if (raises) {
        if (w) w.byStatus = true;
        else
          await this.event(r.agent, r.workspace, {
            event: "waiting",
            why: "input",
            status: true,
          });
      } else if (w && !w.fromStatus) {
        w.byStatus = false;
        continue;
      } else if (r.state === "done") {
        await this.event(r.agent, r.workspace, { event: "finished" });
      } else if (w) this.clear(r.agent);
    }
  }

  async check(): Promise<void> {
    await this.reconcile();
    await this.sweepEnded();
    this.sweepDismissed();
    for (const [agent, w] of [...this.waiting]) {
      if (w.byHook || w.byStatus || openAsk(w)) continue;
      const m = await this.d.outputMark(agent);
      if (m === null || m === w.mark) continue;
      if (w.mark === null || this.now() - w.at < SETTLE_MS) {
        w.mark = m;
        continue;
      }
      this.clear(agent);
    }
  }

  private sweepDismissed(): void {
    for (const [agent, w] of [...this.waiting]) {
      if (!openAsk(w) || !w.rowed) continue;
      const kept = this.d.store
        .list()
        .some((n) => n.subject === `agent:${agent}` && isOpenAsk(n));
      if (!kept) this.waiting.delete(agent);
    }
  }

  async reconcile(): Promise<void> {
    if (!this.orphansLeft) return;
    let undecided = false;
    try {
      const rows = this.d.store
        .list()
        .filter(
          (n) =>
            (!n.read || isOpenAsk(n)) &&
            n.kind === "waiting" &&
            n.source === "den" &&
            n.subject.startsWith("agent:") &&
            !this.waiting.has(n.subject.slice("agent:".length)),
        )
        .flatMap((n) => {
          const why = rowWhy(n);
          return why ? [{ n, why }] : [];
        });
      if (!rows.length) {
        this.orphansLeft = false;
        return;
      }
      const agents = [
        ...new Set(rows.map((x) => x.n.subject.slice("agent:".length))),
      ];
      const ended = this.d.ended ? await this.d.ended(agents) : new Map();
      for (const { n, why } of rows) {
        const agent = n.subject.slice("agent:".length);
        if (this.waiting.has(agent)) continue;
        const how = ended.get(agent);
        const drop = () => this.d.store.remove((x) => x.id === n.id);
        const dialog = why === "asked" && n.msg?.vars.dialog === 1;
        if (
          how === "stopped" ||
          (how === "exited" && (why !== "asked" || dialog))
        ) {
          drop();
          continue;
        }
        if (why === "permission") {
          const open = this.d.dialogOpen
            ? await this.d.dialogOpen(agent).catch(() => null)
            : true;
          if (open === null) {
            undecided = true;
            continue;
          }
          if (!open) {
            drop();
            continue;
          }
        }
        const at = Date.parse(n.at);
        this.waiting.set(agent, {
          why,
          text: n.text,
          what: keptWhat(n),
          at: Number.isFinite(at) ? at : this.now(),
          mark: await this.d.outputMark(agent),
          workspace: n.scope.startsWith("workspace/")
            ? n.scope.slice("workspace/".length)
            : n.scope,
          byHook: !!this.d.hooked?.(agent),
          ...(why === "asked" && n.msg?.vars.turn === 1 ? { turn: true } : {}),
          ...(dialog ? { dialog: true } : {}),
        });
      }
    } catch {
      undecided = true;
    }
    this.orphansLeft = undecided;
  }

  gone(agent: string): void {
    this.lastRun.delete(agent);
    this.working.delete(agent);
    this.status.delete(agent);
    this.statusAt.delete(agent);
    this.drop(agent);
  }

  private async sweepEnded(): Promise<void> {
    if (!this.d.ended || !this.waiting.size) return;
    let ended: ReadonlyMap<string, "stopped" | "exited">;
    try {
      ended = await this.d.ended([...this.waiting.keys()]);
    } catch {
      return;
    }
    for (const [agent, how] of ended) {
      const w = this.waiting.get(agent);
      if (!w) continue;
      if (how === "exited" && w.why === "asked" && !w.dialog) continue;
      if (how === "stopped") this.drop(agent);
      else this.clear(agent);
    }
  }
}

const openAsk = (w: Waiting | undefined): boolean =>
  w?.why === "asked" && !w.turn && !w.dialog && !w.lead;

function markFrom(n: Notification, hooked: boolean): Waiting {
  const at = Date.parse(n.at);
  return {
    why: "asked",
    text: n.text,
    what: keptWhat(n),
    at: Number.isFinite(at) ? at : 0,
    mark: null,
    workspace: n.scope.replace(/^workspace\//, ""),
    byHook: hooked,
    rowed: true,
  };
}

function namesKey(text: string, key: string): boolean {
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9_-])${esc}($|[^A-Za-z0-9_-])`, "i").test(
    text,
  );
}

function askedVersions(text: string): Set<number> {
  const plain = text.replace(/\bhttps?:\/\/\S+/gi, " ");
  const out = new Set<number>();
  for (const m of plain.matchAll(/\b(?:v|version\s+)(\d+)\b/gi))
    out.add(Number(m[1]));
  return out;
}
