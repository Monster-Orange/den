import { randomBytes, randomInt, timingSafeEqual } from "crypto";
import { PAIR_ALPHABET } from "../../shared/confirm-code.js";
import { deviceName } from "../../shared/web/web-session.js";

export const PAIR_TTL_MS = 10 * 60_000;
export const PAIR_UNSEEN_MS = 15_000;

export function pairUnseenMs(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.DEN_PAIR_UNSEEN_MS);
  return Number.isFinite(n) && n > 0 ? n : PAIR_UNSEEN_MS;
}
export const MAX_PENDING_PAIRS = 5;
export const MAX_WITHDRAWN_KEPT = 20;
export const PAIR_ENDED_KEEP_MS = 60_000;
export const MAX_APPROVE_ATTEMPTS = 10;
export const APPROVE_WINDOW_MS = 30_000;
export const MAX_PAIRS_PER_CLIENT_MINUTE = 30;

export { PAIR_ALPHABET };
const CODE_LEN = 6;

export function newPairCode(rand: (n: number) => number = randomInt): string {
  let s = "";
  for (let i = 0; i < CODE_LEN; i++) s += PAIR_ALPHABET[rand(32)];
  return s;
}

export function formatPairCode(code: string): string {
  return `${code.slice(0, 3)}-${code.slice(3)}`;
}

export function normalizePairCode(input: string): string | null {
  const s = String(input ?? "")
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (s.length !== CODE_LEN) return null;
  for (const c of s) if (!PAIR_ALPHABET.includes(c)) return null;
  return s;
}

export type PairState =
  | "pending"
  | "approved"
  | "denied"
  | "expired"
  | "withdrawn";

export interface PairEvent {
  event: "start" | "end";
  ref: string;
  device: string;
  client?: string;
  clientName?: string;
  host?: string;
  link?: boolean;
  outcome?:
    | "approved"
    | "denied"
    | "withdrawn"
    | "unseen"
    | "expired"
    | "replaced";
}

export interface PairView {
  code: string;
  ref: string;
  state: PairState;
  device: string;
  client?: string;
  clientName?: string;
  host?: string;
  createdAt: number;
  expiresAt: number;
  link?: string;
  linkAt?: number;
}

interface PairRequest extends PairView {
  id: string;
  userAgent: string;
  forgetAt?: number;
  seenAt: number;
}

export type ApproveResult =
  | { ok: true; request: PairView }
  | {
      ok: false;
      error:
        | "malformed"
        | "unknown"
        | "expired"
        | "ended"
        | "wrong"
        | "rate_limited";
    };

export type Decision = string | { code?: string; ref?: string };

export type CreateResult =
  | { ok: true; id: string; ref: string; code: string; expiresAt: number }
  | { ok: false; error: "rate_limited" | "full" };

type Live = number | (() => number);
const live = (v: Live): number => (typeof v === "function" ? v() : v);

export class PairRequests {
  private readonly byId = new Map<string, PairRequest>();
  private readonly now: () => number;
  private readonly max: number;
  private readonly ttlMs: number;
  private readonly maxAttempts: Live;
  private readonly windowMs: Live;
  private readonly perClient: Live;
  private readonly unseenMs: number;
  private attempts: number[] = [];
  private madeBy = new Map<string, number[]>();
  private readonly onEvent?: (e: PairEvent) => void;

  constructor(
    opts: {
      now?: () => number;
      max?: number;
      ttlMs?: number;
      maxAttempts?: Live;
      windowMs?: Live;
      perClient?: Live;
      unseenMs?: number;
      onEvent?: (e: PairEvent) => void;
    } = {},
  ) {
    this.onEvent = opts.onEvent;
    this.now = opts.now ?? Date.now;
    this.max = opts.max ?? MAX_PENDING_PAIRS;
    this.ttlMs = opts.ttlMs ?? PAIR_TTL_MS;
    this.maxAttempts = opts.maxAttempts ?? MAX_APPROVE_ATTEMPTS;
    this.windowMs = opts.windowMs ?? APPROVE_WINDOW_MS;
    this.perClient = opts.perClient ?? MAX_PAIRS_PER_CLIENT_MINUTE;
    this.unseenMs = opts.unseenMs ?? PAIR_UNSEEN_MS;
  }

  create(meta: {
    userAgent?: string;
    client?: string;
    host?: string;
    link?: string;
    linkAt?: number;
  }): { id: string; ref: string; code: string; expiresAt: number } {
    const r = this.tryCreate(meta);
    if (!r.ok) throw new Error(`no request: ${r.error}`);
    return r;
  }

  tryCreate(meta: {
    userAgent?: string;
    client?: string;
    host?: string;
    link?: string;
    linkAt?: number;
  }): CreateResult {
    this.sweep();
    const now = this.now();
    const who = String(meta.client ?? "");
    const made = (this.madeBy.get(who) ?? []).filter((t) => now - t < 60_000);
    if (made.length >= live(this.perClient)) {
      this.madeBy.set(who, made);
      return { ok: false, error: "rate_limited" };
    }
    const pending = [...this.byId.values()]
      .filter((r) => r.state === "pending")
      .sort((a, b) => a.createdAt - b.createdAt);
    while (pending.length >= this.max) {
      const i = pending.findIndex((r) => !r.link);
      if (i < 0 && !meta.link) return { ok: false, error: "full" };
      const [gone] = pending.splice(i < 0 ? 0 : i, 1);
      this.byId.delete(gone.id);
      this.emit(gone, "replaced");
    }
    made.push(now);
    this.madeBy.set(who, made);
    if (this.madeBy.size > 1000)
      for (const [k, v] of this.madeBy)
        if (!v.some((t) => now - t < 60_000)) this.madeBy.delete(k);
    const liveCodes = new Set([...this.byId.values()].map((r) => r.code));
    let code = newPairCode();
    while (liveCodes.has(code)) code = newPairCode();
    const ua = String(meta.userAgent ?? "").slice(0, 300);
    const r: PairRequest = {
      id: randomBytes(24).toString("base64url"),
      ref: randomBytes(12).toString("base64url"),
      code,
      state: "pending",
      device: deviceName(ua),
      userAgent: ua,
      ...(meta.client ? { client: String(meta.client).slice(0, 64) } : {}),
      ...(meta.host ? { host: String(meta.host).slice(0, 255) } : {}),
      ...(meta.link ? { link: String(meta.link).slice(0, 64) } : {}),
      ...(meta.link && meta.linkAt ? { linkAt: meta.linkAt } : {}),
      createdAt: now,
      expiresAt: now + this.ttlMs,
      seenAt: now,
    };
    this.byId.set(r.id, r);
    this.emit(r);
    return {
      ok: true,
      id: r.id,
      ref: r.ref,
      code: formatPairCode(code),
      expiresAt: r.expiresAt,
    };
  }

  get(id: string): PairView | null {
    this.sweep();
    const r = this.byId.get(id);
    if (!r || r.state === "withdrawn") return null;
    r.seenAt = this.now();
    return view(r);
  }

  withdraw(id: string): boolean {
    this.sweep();
    const r = this.byId.get(id);
    if (!r || r.state !== "pending") return false;
    this.end(r, "withdrawn");
    return true;
  }

  setClientName(ref: string, name: string): void {
    const r = [...this.byId.values()].find((x) => x.ref === ref);
    if (r && /^[A-Za-z0-9.-]{1,253}$/.test(name)) r.clientName = name;
  }

  private emit(r: PairRequest, outcome?: PairEvent["outcome"]): void {
    if (!this.onEvent) return;
    try {
      this.onEvent({
        event: outcome ? "end" : "start",
        ref: r.ref,
        device: r.device,
        ...(r.client ? { client: r.client } : {}),
        ...(r.clientName ? { clientName: r.clientName } : {}),
        ...(r.host ? { host: r.host } : {}),
        ...(r.link ? { link: true } : {}),
        ...(outcome ? { outcome } : {}),
      });
    } catch {
      /* empty */
    }
  }

  private end(r: PairRequest, why: "withdrawn" | "unseen"): void {
    const kept = [...this.byId.values()]
      .filter((x) => x.state === "withdrawn")
      .sort((x, y) => (x.forgetAt ?? 0) - (y.forgetAt ?? 0));
    while (kept.length >= MAX_WITHDRAWN_KEPT)
      this.byId.delete(kept.shift()!.id);
    r.state = "withdrawn";
    r.forgetAt = this.now() + PAIR_ENDED_KEEP_MS;
    this.emit(r, why);
  }

  waiting(): PairView[] {
    this.sweep();
    return [...this.byId.values()]
      .filter((r) => r.state === "pending")
      .sort(
        (a, b) =>
          Number(!!b.link) - Number(!!a.link) || b.createdAt - a.createdAt,
      )
      .map(view);
  }

  approve(input: Decision): ApproveResult {
    return this.decide(input, "approved");
  }

  deny(input: Decision): ApproveResult {
    return this.decide(input, "denied");
  }

  claim(id: string): PairView | null {
    this.sweep();
    const r = this.byId.get(id);
    if (!r || r.state !== "approved") return null;
    this.byId.delete(id);
    return view(r);
  }

  clear(): void {
    this.byId.clear();
  }

  private decide(input: Decision, state: "approved" | "denied"): ApproveResult {
    const now = this.now();
    const windowMs = live(this.windowMs);
    this.attempts = this.attempts.filter((t) => now - t < windowMs);
    if (this.attempts.length >= live(this.maxAttempts))
      return { ok: false, error: "rate_limited" };
    const typed = typeof input === "string" ? { code: input } : input;
    const r =
      typed.ref !== undefined
        ? this.byRef(String(typed.ref), typed.code, state === "denied")
        : this.match(String(typed.code ?? ""));
    if (!r.ok) {
      if (r.error === "wrong" || (r.error === "unknown" && !typed.ref))
        this.attempts.push(now);
      return r;
    }
    r.request.state = state;
    if (state === "denied") r.request.forgetAt = now + PAIR_ENDED_KEEP_MS;
    this.emit(r.request, state);
    return { ok: true, request: view(r.request) };
  }

  private byRef(
    ref: string,
    input: string | undefined,
    codeOptional: boolean,
  ):
    | { ok: true; request: PairRequest }
    | {
        ok: false;
        error: "malformed" | "unknown" | "expired" | "ended" | "wrong";
      } {
    const code =
      input === undefined && codeOptional
        ? ""
        : normalizePairCode(String(input ?? ""));
    if (code === null) return { ok: false, error: "malformed" };
    this.sweep();
    const r = [...this.byId.values()].find((x) => x.ref === ref);
    if (!r) return { ok: false, error: "unknown" };
    if (r.state === "expired") return { ok: false, error: "expired" };
    if (r.state === "withdrawn") return { ok: false, error: "ended" };
    if (r.state !== "pending") return { ok: false, error: "ended" };
    if (code) {
      const want = Buffer.from(code);
      const have = Buffer.from(r.code);
      if (have.length !== want.length || !timingSafeEqual(have, want))
        return { ok: false, error: "wrong" };
    }
    return { ok: true, request: r };
  }

  private match(
    input: string,
  ):
    | { ok: true; request: PairRequest }
    | { ok: false; error: "malformed" | "unknown" | "expired" | "ended" } {
    const code = normalizePairCode(input);
    if (!code) return { ok: false, error: "malformed" };
    this.sweep();
    const want = Buffer.from(code);
    let r: PairRequest | undefined;
    for (const x of this.byId.values()) {
      const have = Buffer.from(x.code);
      if (have.length === want.length && timingSafeEqual(have, want) && !r)
        r = x;
    }
    if (!r) return { ok: false, error: "unknown" };
    if (r.state === "expired") return { ok: false, error: "expired" };
    if (r.state === "withdrawn") return { ok: false, error: "ended" };
    if (r.state !== "pending") return { ok: false, error: "unknown" };
    return { ok: true, request: r };
  }

  private sweep(): void {
    const now = this.now();
    for (const r of this.byId.values())
      if (
        r.state === "pending" &&
        now < r.expiresAt &&
        now - r.seenAt >= this.unseenMs
      )
        this.end(r, "unseen");
    for (const [id, r] of this.byId) {
      if (
        (r.state === "pending" || r.state === "approved") &&
        now >= r.expiresAt
      ) {
        if (r.state === "pending") this.emit(r, "expired");
        r.state = "expired";
        r.forgetAt = r.expiresAt + PAIR_ENDED_KEEP_MS;
      }
      if (r.forgetAt !== undefined && now >= r.forgetAt) this.byId.delete(id);
    }
  }
}

function view(r: PairRequest): PairView {
  return {
    code: formatPairCode(r.code),
    ref: r.ref,
    state: r.state,
    device: r.device,
    ...(r.client ? { client: r.client } : {}),
    ...(r.clientName ? { clientName: r.clientName } : {}),
    ...(r.host ? { host: r.host } : {}),
    ...(r.link ? { link: r.link } : {}),
    ...(r.linkAt ? { linkAt: r.linkAt } : {}),
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
  };
}
