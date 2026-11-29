
import { isLoopbackName } from "../../shared/web/web-url-check.js";

export type NamedAnswer = "den" | "other" | "nothing" | "unknown";

export interface NamedWatchDeps {
  webUrl: () => string | null;
  pick?: (url: string | null) => URL | null;
  probe: (url: string) => Promise<NamedAnswer>;
  cacheMs: () => number;
  dropAfter: () => number;
  unknownKeepMs: () => number;
  onChange?: (s: { proven: boolean; lastAnswered: number | null }) => void;
  onProven?: () => void;
  now?: () => number;
}

export function httpsAddress(url: string | null): URL | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !isLoopbackName(u.hostname) ? u : null;
  } catch {
    return null;
  }
}

export function localHttpsAddress(url: string | null): URL | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && isLoopbackName(u.hostname) ? u : null;
  } catch {
    return null;
  }
}

export class NamedAddressWatch {
  private url: string | null = null;
  private proven = false;
  private failures = 0;
  private answeredAt: number | null = null;
  private saidAt: number | null = null;
  private checkedAt: number | null = null;
  private running = false;

  constructor(private readonly d: NamedWatchDeps) {}

  private now(): number {
    return (this.d.now ?? Date.now)();
  }

  private current(): URL | null {
    const u = (this.d.pick ?? httpsAddress)(this.d.webUrl());
    const url = u?.origin ?? null;
    if (url !== this.url) {
      this.url = url;
      this.proven = false;
      this.failures = 0;
      this.checkedAt = null;
      this.answeredAt = null;
    }
    return u;
  }

  address(): string | null {
    const u = this.current();
    if (!u) return null;
    const url = u.origin;
    if (
      this.checkedAt === null ||
      this.now() - this.checkedAt > this.d.cacheMs()
    )
      this.check(url);
    return this.proven ? url : null;
  }

  lastAnswered(): number | null {
    this.current();
    return this.answeredAt;
  }

  works(): boolean {
    return this.address() !== null;
  }

  saw(host: string): void {
    const u = this.current();
    const h = host.toLowerCase().replace(/:\d+$/, "");
    if (u && u.hostname.toLowerCase() === h) this.prove();
  }

  private prove(): void {
    this.failures = 0;
    this.answeredAt = this.now();
    const was = this.proven;
    if (!this.proven) {
      this.proven = true;
      try {
        this.d.onProven?.();
      } catch {
        /* empty */
      }
    }
    if (!was || this.saidAt === null || this.answeredAt - this.saidAt >= 60_000)
      this.changed();
  }

  private changed(): void {
    this.saidAt = this.now();
    try {
      this.d.onChange?.({
        proven: this.proven,
        lastAnswered: this.answeredAt,
      });
    } catch {
      /* empty */
    }
  }

  private answer(url: string, a: NamedAnswer): void {
    if (url !== this.url) return;
    this.checkedAt = this.now();
    if (a === "den") return this.prove();
    if (
      a === "unknown" &&
      (this.answeredAt === null ||
        this.now() - this.answeredAt <= this.d.unknownKeepMs())
    )
      return;
    this.failures++;
    if (this.proven && this.failures >= Math.max(1, this.d.dropAfter())) {
      this.proven = false;
      this.failures = 0;
      this.changed();
    }
  }

  private check(url: string): void {
    if (this.running) return;
    this.running = true;
    const done = (a: NamedAnswer) => {
      this.running = false;
      this.answer(url, a);
    };
    let p: Promise<NamedAnswer>;
    try {
      p = this.d.probe(url);
    } catch {
      done("unknown");
      return;
    }
    p.then(done, () => done("unknown"));
  }
}
