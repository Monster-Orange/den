
export type RestartWhy =
  | "resume"
  | "hub-tools"
  | "tools"
  | "settings"
  | "services";

export interface RestartJob {
  id: string;
  why: RestartWhy;
  working?: boolean;
  run: () => Promise<unknown>;
}

export interface RestartQueueConfig {
  batch: number;
  gapMs: number;
  loadCeiling: number;
  maxWaitMs?: number;
}

export interface RestartQueueDeps {
  config(): RestartQueueConfig;
  load(): number;
  sleep(ms: number): Promise<void>;
  now?(): number;
  log?(line: string): void;
  changed?(waiting: number): void;
  heldBy?(err: unknown): string | null;
  stillWanted?(id: string, heldAt: number): boolean;
}

interface Entry extends RestartJob {
  seq: number;
  addedAt: number;
  heldAt?: number;
  promise: Promise<unknown>;
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
}

export class RestartQueue {
  private readonly pending: Entry[] = [];
  private seq = 0;
  private draining: Promise<void> | null = null;
  private lastAt: number | null = null;
  private inWindow = 0;
  private readonly holding = new Map<
    string,
    { e: Entry; why: string; at: number }
  >();
  private retrying = false;
  private loadPaused = false;

  constructor(private readonly d: RestartQueueDeps) {}

  add(job: RestartJob): Promise<unknown> {
    const there = this.pending.find((e) => e.id === job.id);
    if (there) {
      if (job.working) there.working = true;
      return there.promise;
    }
    let resolve!: (v: unknown) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<unknown>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    promise.catch(() => undefined);
    this.pending.push({
      ...job,
      seq: ++this.seq,
      addedAt: (this.d.now ?? Date.now)(),
      promise,
      resolve,
      reject,
    });
    this.d.changed?.(this.pending.length);
    this.kick();
    return promise;
  }

  private kick(): void {
    this.draining ??= this.drain().finally(() => {
      this.draining = null;
      if (this.pending.length) this.kick();
    });
  }

  openNow(id: string, run?: () => Promise<unknown>): Promise<unknown> | null {
    this.forget(id);
    const i = this.pending.findIndex((e) => e.id === id);
    if (i < 0) return null;
    const [e] = this.pending.splice(i, 1);
    if (run) e.run = run;
    delete e.heldAt;
    this.d.changed?.(this.pending.length);
    this.start(e);
    return e.promise;
  }

  waiting(): { id: string; why: RestartWhy }[] {
    return this.ordered().map((e) => ({ id: e.id, why: e.why }));
  }

  pausedFor(): "load" | null {
    return this.loadPaused && this.pending.length ? "load" : null;
  }

  held(): { id: string; why: string }[] {
    return [...this.holding.values()]
      .sort((a, b) => a.e.seq - b.e.seq)
      .map((h) => ({ id: h.e.id, why: h.why }));
  }

  forget(id: string): void {
    this.holding.delete(id);
  }

  async idle(): Promise<void> {
    while (this.draining) await this.draining;
  }

  private ordered(): Entry[] {
    return [...this.pending].sort(
      (a, b) =>
        Number(b.working === true) - Number(a.working === true) ||
        a.seq - b.seq,
    );
  }

  private start(e: Entry): void {
    if (
      e.heldAt !== undefined &&
      this.d.stillWanted &&
      !this.d.stillWanted(e.id, e.heldAt)
    ) {
      e.reject(new Error(`agent ${e.id} was stopped while it waited`));
      return;
    }
    let p: Promise<unknown>;
    try {
      p = Promise.resolve(e.run());
    } catch (err) {
      p = Promise.reject(err);
    }
    p.then(e.resolve, (err) => {
      const why = this.d.heldBy?.(err);
      if (why) this.hold(e, why);
      e.reject(err);
    });
  }

  private hold(e: Entry, why: string): void {
    const maxWait = this.d.config().maxWaitMs ?? 0;
    const waited = (this.d.now ?? Date.now)() - e.addedAt;
    if (maxWait > 0 && waited >= maxWait) {
      this.holding.delete(e.id);
      this.d.log?.(
        `Agent ${e.id} stops waiting for room: it waited ${Math.round(waited / 1000)} s, the most wait (agents.resume.max_wait_seconds) is ${Math.round(maxWait / 1000)} s (${why})`,
      );
      return;
    }
    e.heldAt ??= (this.d.now ?? Date.now)();
    this.holding.set(e.id, { e, why, at: e.heldAt });
    this.retryLater();
  }

  private retryLater(): void {
    if (this.retrying) return;
    this.retrying = true;
    void (async () => {
      try {
        while (this.holding.size) {
          const gap = this.d.config().gapMs;
          await this.d.sleep(gap > 0 ? gap : 30_000);
          const due = [...this.holding.values()];
          this.holding.clear();
          for (const { e, at } of due) {
            if (this.pending.some((x) => x.id === e.id)) continue;
            if (this.d.stillWanted && !this.d.stillWanted(e.id, at)) continue;
            const again: Entry = { ...e, seq: ++this.seq };
            again.promise = new Promise<unknown>((res, rej) => {
              again.resolve = res;
              again.reject = rej;
            });
            again.promise.catch(() => undefined);
            this.pending.push(again);
          }
          if (due.length) {
            this.d.changed?.(this.pending.length);
            this.kick();
          }
          await this.idle();
          await Promise.resolve();
        }
      } finally {
        this.retrying = false;
      }
    })();
  }

  private async drain(): Promise<void> {
    await Promise.resolve();
    const now = () => (this.d.now ?? Date.now)();
    while (this.pending.length) {
      const cfg = this.d.config();
      if (!(cfg.batch > 0)) {
        for (const e of this.ordered()) this.take(e);
        this.d.changed?.(0);
        return;
      }
      const t = now();
      if (this.lastAt === null || t - this.lastAt >= cfg.gapMs) {
        this.lastAt = t;
        const load = this.d.load();
        const maxWait = cfg.maxWaitMs ?? 0;
        const waited = t - Math.min(...this.pending.map((e) => e.addedAt));
        if (cfg.loadCeiling > 0 && load > cfg.loadCeiling) {
          if (maxWait > 0 && waited >= maxWait) {
            this.inWindow = 0;
            this.loadPaused = false;
            this.d.log?.(
              `Agent restarts go although load ${load.toFixed(1)} is over ${cfg.loadCeiling}: the oldest waited ${Math.round(waited / 1000)} s, the most wait (agents.resume.max_wait_seconds) is ${Math.round(maxWait / 1000)} s`,
            );
          } else {
            this.loadPaused = true;
            this.inWindow = cfg.batch;
            this.d.log?.(
              `Agent restarts wait: load ${load.toFixed(1)} is over ${cfg.loadCeiling} (${this.pending.length} waiting)`,
            );
          }
        } else {
          this.inWindow = 0;
          this.loadPaused = false;
        }
      }
      if (this.inWindow < cfg.batch) {
        for (const e of this.ordered().slice(0, cfg.batch - this.inWindow)) {
          this.take(e);
          this.inWindow += 1;
        }
        this.d.changed?.(this.pending.length);
        if (!this.pending.length) return;
      }
      await this.d.sleep(Math.max(0, cfg.gapMs - (now() - this.lastAt)));
      this.lastAt = null;
    }
  }

  private take(e: Entry): void {
    const i = this.pending.indexOf(e);
    if (i >= 0) this.pending.splice(i, 1);
    this.start(e);
  }
}
