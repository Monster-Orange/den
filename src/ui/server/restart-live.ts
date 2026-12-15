import type {
  NoteMsg,
  NotificationStore,
} from "../../notifications/notifications.js";
import { jobCommandOf } from "../../shared/process/jobs.js";
import { redactSecrets } from "../../secrets/redact.js";
import type {
  RestartOutcome,
  RestartPlan,
  RestartState,
} from "../../agents/agent-ops.js";

export type LiveState = RestartState | "restarted" | "timedOut" | "failed";

export interface LiveRow {
  id: string;
  workspace: string;
  state: LiveState;
  job?: { command: string; minutes: number };
  minutes?: number;
  error?: string;
  at: number;
}

export const KEEP_DONE_MS = 10_000;

export function restartBellSubject(ws: string, id: string): string {
  return `record:restart-wait:${ws}/${id}`;
}

const key = (ws: string, id: string) => `${ws}\u0000${id}`;

export const ERROR_SHOWN_MAX = 200;

export function errorShown(text: string): string {
  const first =
    redactSecrets(String(text))
      .split(/\r?\n/)
      .find((l) => l.trim()) ?? "";
  const one = first
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return one.length > ERROR_SHOWN_MAX
    ? `${one.slice(0, ERROR_SHOWN_MAX - 1)}…`
    : one;
}

const jobShown = (j: { command: string; minutes: number }) => ({
  command: jobCommandOf(String(j.command ?? "")),
  minutes: Number(j.minutes) || 0,
});

const WAITING: ReadonlySet<LiveState> = new Set(["now", "turn"]);

export interface RestartRun {
  total: number;
  done: number;
}

export const restartingKeys = (): string[] =>
  RestartLive.current?.waitingKeys() ?? [];

export class RestartLive {
  static current: RestartLive | null = null;
  private readonly rows = new Map<string, LiveRow>();
  private run: RestartRun = { total: 0, done: 0 };
  private readonly claimed = new Set<string>();
  private readonly keepDoneMs: number;
  private readonly now: () => number;
  private readonly store: Pick<NotificationStore, "add" | "remove"> | null;

  constructor(
    o: {
      keepDoneMs?: number;
      now?: () => number;
      store?: Pick<NotificationStore, "add" | "remove"> | null;
    } = {},
  ) {
    RestartLive.current = this;
    this.keepDoneMs = o.keepDoneMs ?? KEEP_DONE_MS;
    this.now = o.now ?? Date.now;
    this.store = o.store ?? null;
  }

  claim<T extends { id: string; workspace: string }>(
    agents: readonly T[],
  ): T[] {
    const mine = agents.filter((a) => !this.inProgress(a.workspace, a.id));
    for (const a of mine) this.claimed.add(key(a.workspace, a.id));
    return mine;
  }

  release(agents: readonly { id: string; workspace: string }[]): void {
    for (const a of agents) this.claimed.delete(key(a.workspace, a.id));
  }

  begin(plan: readonly RestartPlan[], o: { tell?: boolean } = {}): void {
    if (!this.restarting()) this.run = { total: 0, done: 0 };
    this.run.total += plan.filter((p) => WAITING.has(p.state)).length;
    for (const p of plan) {
      const row: LiveRow = {
        id: p.id,
        workspace: p.workspace,
        state: p.state,
        ...(p.job ? { job: jobShown(p.job) } : {}),
        at: this.now(),
      };
      this.rows.set(key(p.workspace, p.id), row);
      if (o.tell && !WAITING.has(row.state)) this.bell(row);
    }
  }

  done(o: RestartOutcome): void {
    const k = key(o.workspace, o.id);
    const was = this.rows.get(k);
    if (!was) return;
    if (WAITING.has(was.state)) this.run.done++;
    const row: LiveRow = {
      id: o.id,
      workspace: o.workspace,
      state: o.outcome,
      ...(o.job ? { job: jobShown(o.job) } : {}),
      ...(o.minutes !== undefined ? { minutes: o.minutes } : {}),
      ...(o.error ? { error: errorShown(o.error) } : {}),
      at: this.now(),
    };
    this.rows.set(k, row);
    this.bell(row);
  }

  inProgress(ws: string, id: string): boolean {
    if (this.claimed.has(key(ws, id))) return true;
    const r = this.rows.get(key(ws, id));
    return !!r && WAITING.has(r.state);
  }

  waitingKeys(): string[] {
    const out: string[] = [];
    for (const r of this.rows.values())
      if (WAITING.has(r.state)) out.push(`${r.workspace}/${r.id}`);
    return out;
  }

  rowOf(ws: string, id: string): LiveRow | undefined {
    const r = this.rows.get(key(ws, id));
    return r ? { ...r, ...(r.job ? { job: { ...r.job } } : {}) } : undefined;
  }

  restarting(): boolean {
    for (const r of this.rows.values()) if (WAITING.has(r.state)) return true;
    return false;
  }

  progress(): RestartRun | null {
    return this.restarting() ? { ...this.run } : null;
  }

  list(): LiveRow[] {
    const t = this.now();
    for (const [k, r] of this.rows)
      if (r.state === "restarted" && t - r.at > this.keepDoneMs)
        this.rows.delete(k);
    return [...this.rows.values()].map((r) => ({
      ...r,
      ...(r.job ? { job: { ...r.job } } : {}),
    }));
  }

  private bell(r: LiveRow): void {
    if (!this.store) return;
    const subject = restartBellSubject(r.workspace, r.id);
    try {
      if (r.state === "restarted") {
        this.store.remove((n) => n.subject === subject);
        return;
      }
      const say: { text: string; msg: NoteMsg } | null =
        r.state === "timedOut"
          ? {
              text: `${r.id} was not restarted: still working after ${r.minutes ?? 0} min`,
              msg: {
                key: "bell.m.rsTimedOut",
                vars: { id: r.id, min: r.minutes ?? 0 },
              },
            }
          : r.state === "job"
            ? {
                text: `${r.id} was not restarted: a background job is running (${r.job?.command ?? ""}, ${r.job?.minutes ?? 0} min)`,
                msg: {
                  key: "bell.m.rsJob",
                  vars: {
                    id: r.id,
                    cmd: r.job?.command ?? "",
                    min: r.job?.minutes ?? 0,
                  },
                },
              }
            : r.state === "unknown"
              ? {
                  text: `${r.id} was not restarted: Den can't tell when its turn ends`,
                  msg: { key: "bell.m.rsUnknown", vars: { id: r.id } },
                }
              : r.state === "failed"
                ? {
                    text: `${r.id} was not restarted`,
                    msg: { key: "bell.m.rsFailed", vars: { id: r.id } },
                  }
                : null;
      if (!say) return;
      this.store.add({
        kind: "service",
        subject,
        scope: "workspace/den-server",
        link: "/agents",
        ...say,
      });
    } catch {
      /* empty */
    }
  }
}
