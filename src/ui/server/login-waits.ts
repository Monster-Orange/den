import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { normalizeConfirmCode } from "../../shared/confirm-code.js";

export const MAX_LOGIN_WAITS = 10;
const ENDED_KEEP_MS = 5 * 60_000;
export const CONFIRM_WINDOW_MS = 5 * 60_000;
export const MAX_WRONG_PER_LINK = 5;
export const MAX_WRONG_PER_MINUTE = 20;

const hash = (s: string) => createHash("sha256").update(s).digest();

export type LoginWaitState =
  | "waiting"
  | "opened"
  | "pairing"
  | "used"
  | "denied"
  | "refused"
  | "expired";

export interface LoginWaitView {
  state: LoginWaitState;
  device?: string;
  client?: string;
  usedAt?: number;
  startedAt: number;
  openedAt?: number;
  expiresAt: number;
  confirmable: boolean;
}

interface LoginWait {
  id: string;
  nonce: string;
  state: LoginWaitState;
  device?: string;
  client?: string;
  usedAt?: number;
  openedAt?: number;
  codeHash?: Buffer;
  wrong: number;
  createdAt: number;
  expiresAt: number;
  forgetAt?: number;
}

export type ConfirmResult =
  | { ok: true }
  | {
      ok: false;
      error: "wrong" | "refused" | "expired" | "rate_limited";
      left?: number;
    };

export class LoginWaits {
  private readonly byId = new Map<string, LoginWait>();
  private readonly now: () => number;
  private wrongAt: number[] = [];

  constructor(opts: { now?: () => number } = {}) {
    this.now = opts.now ?? Date.now;
  }

  register(
    nonce: string,
    code: string | undefined,
    linkExpiresAt: number,
  ): string | null {
    const norm = code === undefined ? null : normalizeConfirmCode(code);
    if (code !== undefined && !norm) return null;
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(nonce)) return null;
    this.sweep();
    if (this.find(nonce)) return null;
    const live = [...this.byId.values()].sort(
      (a, b) => a.createdAt - b.createdAt,
    );
    while (live.length >= MAX_LOGIN_WAITS) this.byId.delete(live.shift()!.id);
    const id = randomBytes(24).toString("base64url");
    this.byId.set(id, {
      id,
      nonce,
      ...(norm ? { codeHash: hash(norm) } : {}),
      state: "waiting",
      wrong: 0,
      createdAt: this.now(),
      expiresAt: linkExpiresAt,
    });
    return id;
  }

  get(id: string): LoginWaitView | null {
    this.sweep();
    const w = this.byId.get(id);
    return w ? view(w) : null;
  }

  forNonce(nonce: string): LoginWaitView | null {
    this.sweep();
    const w = this.find(nonce);
    return w ? view(w) : null;
  }

  open(nonce: string): void {
    this.sweep();
    const w = this.find(nonce);
    if (!w || w.state !== "waiting") return;
    w.state = "opened";
    w.openedAt = this.now();
    w.expiresAt = this.now() + CONFIRM_WINDOW_MS;
  }

  confirm(nonce: string, typed: string): ConfirmResult {
    this.sweep();
    const now = this.now();
    const w = this.find(nonce);
    if (!w || w.state === "expired" || w.state === "used")
      return { ok: false, error: "expired" };
    if (w.state === "refused") return { ok: false, error: "refused" };
    if (w.state !== "opened" || !w.codeHash)
      return { ok: false, error: "expired" };
    this.wrongAt = this.wrongAt.filter((t) => now - t < 60_000);
    if (this.wrongAt.length >= MAX_WRONG_PER_MINUTE)
      return { ok: false, error: "rate_limited" };
    const norm = normalizeConfirmCode(typed);
    const given = hash(norm ?? `\u0000${typed}`);
    if (norm && timingSafeEqual(given, w.codeHash)) return { ok: true };
    this.wrongAt.push(now);
    w.wrong++;
    if (w.wrong >= MAX_WRONG_PER_LINK) {
      this.end(w, "refused");
      return { ok: false, error: "refused" };
    }
    return { ok: false, error: "wrong", left: MAX_WRONG_PER_LINK - w.wrong };
  }

  pairing(
    nonce: string,
    until: number,
    meta: { device: string; client?: string },
  ): void {
    const w = this.find(nonce);
    if (!w || (w.state !== "waiting" && w.state !== "opened")) return;
    w.state = "pairing";
    w.device = meta.device;
    if (meta.client) w.client = meta.client;
    w.expiresAt = until;
  }

  used(nonce: string, meta: { device: string; client?: string }): void {
    const w = this.find(nonce);
    if (
      !w ||
      (w.state !== "waiting" && w.state !== "opened" && w.state !== "pairing")
    )
      return;
    w.device = meta.device;
    if (meta.client) w.client = meta.client;
    w.usedAt = this.now();
    this.end(w, "used");
  }

  denied(nonce: string): void {
    const w = this.find(nonce);
    if (!w || w.state !== "pairing") return;
    this.end(w, "denied");
  }

  private find(nonce: string): LoginWait | undefined {
    for (const w of this.byId.values()) if (w.nonce === nonce) return w;
    return undefined;
  }

  private end(
    w: LoginWait,
    state: "used" | "denied" | "refused" | "expired",
  ): void {
    w.state = state;
    w.forgetAt = this.now() + ENDED_KEEP_MS;
  }

  private sweep(): void {
    const now = this.now();
    for (const [id, w] of this.byId) {
      if (
        (w.state === "waiting" ||
          w.state === "opened" ||
          w.state === "pairing") &&
        now >= w.expiresAt
      ) {
        this.end(w, "expired");
      }
      if (w.forgetAt !== undefined && now >= w.forgetAt) this.byId.delete(id);
    }
  }
}

function view(w: LoginWait): LoginWaitView {
  return {
    state: w.state,
    ...(w.device ? { device: w.device } : {}),
    ...(w.client ? { client: w.client } : {}),
    ...(w.usedAt ? { usedAt: w.usedAt } : {}),
    startedAt: w.createdAt,
    ...(w.openedAt ? { openedAt: w.openedAt } : {}),
    expiresAt: w.expiresAt,
    confirmable: !!w.codeHash,
  };
}
