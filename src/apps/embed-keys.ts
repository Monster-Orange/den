import { createHash, randomBytes } from "crypto";

export const EMBED_KEY_HEADER = "x-den-embed-key";
const PREFIX = "den_ek_";
const MAX_KEYS = 1000;

export interface EmbedGrant {
  project: string;
  agent: string;
  origin: string;
  expiresAt: number;
}

const hash = (key: string) => createHash("sha256").update(key).digest("hex");

export class EmbedKeys {
  private keys = new Map<string, EmbedGrant>();

  constructor(private now: () => number = Date.now) {}

  mint(
    g: Omit<EmbedGrant, "expiresAt">,
    ttlMs: number,
  ): { key: string; expiresAt: number } {
    const t = this.now();
    for (const [h, v] of this.keys) if (v.expiresAt <= t) this.keys.delete(h);
    while (this.keys.size >= MAX_KEYS) {
      const oldest = this.keys.keys().next().value;
      if (oldest === undefined) break;
      this.keys.delete(oldest);
    }
    const key = PREFIX + randomBytes(32).toString("base64url");
    const expiresAt = t + ttlMs;
    this.keys.set(hash(key), { ...g, expiresAt });
    return { key, expiresAt };
  }

  check(
    key: unknown,
  ):
    | { ok: true; grant: EmbedGrant }
    | { ok: false; code: "bad_key" | "key_expired" } {
    if (typeof key !== "string" || !key.startsWith(PREFIX) || key.length > 200)
      return { ok: false, code: "bad_key" };
    const h = hash(key);
    const g = this.keys.get(h);
    if (!g) return { ok: false, code: "bad_key" };
    if (g.expiresAt <= this.now()) {
      this.keys.delete(h);
      return { ok: false, code: "key_expired" };
    }
    return { ok: true, grant: g };
  }
}
