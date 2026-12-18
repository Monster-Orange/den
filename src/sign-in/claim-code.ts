import { panes } from "./access-words.js";
import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { isAgentTokenEnv } from "./actor-token.js";
import { AGENT_ACTOR_ENV } from "../sessions/env.js";
import { writeFileAtomic } from "../shared/atomic-write.js";

export const CLAIM_CODE_TTL_MS = 30 * 60_000;
const SKEW_MS = 5_000;
const CONTEXT = "den-claim-v1:";
export const CLAIM_NONCES_FILE = "claim-nonces.json";

function mac(secret: Buffer, body: string): Buffer {
  return createHmac("sha256", secret)
    .update(CONTEXT + body)
    .digest();
}

export function mintClaimCode(
  secret: Buffer,
  now: number = Date.now(),
): string {
  const nonce = randomBytes(16).toString("base64url");
  const body = `c1.${nonce}.${(now + CLAIM_CODE_TTL_MS).toString(36)}`;
  return `${body}.${mac(secret, body).toString("base64url")}`;
}

export type ClaimCodeCheck =
  | { ok: true; nonce: string; expiresAt: number }
  | { ok: false; reason: "malformed" | "bad_mac" | "expired" };

export function checkClaimCode(
  code: string,
  secret: Buffer,
  now: number = Date.now(),
): ClaimCodeCheck {
  const m =
    /^(c1\.([A-Za-z0-9_-]{22})\.([0-9a-z]{1,11}))\.([A-Za-z0-9_-]{43})$/.exec(
      code,
    );
  if (!m) return { ok: false, reason: "malformed" };
  const given = Buffer.from(m[4], "base64url");
  const want = mac(secret, m[1]);
  if (given.length !== want.length || !timingSafeEqual(given, want))
    return { ok: false, reason: "bad_mac" };
  const expiresAt = parseInt(m[3], 36);
  if (
    !Number.isFinite(expiresAt) ||
    now >= expiresAt ||
    expiresAt - now > CLAIM_CODE_TTL_MS + SKEW_MS
  )
    return { ok: false, reason: "expired" };
  return { ok: true, nonce: m[2], expiresAt };
}

export function claimLink(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, "")}/auth?claim=${encodeURIComponent(code)}`;
}

export function personGrantRefusal(env: NodeJS.ProcessEnv): string | null {
  if (env[AGENT_ACTOR_ENV] !== undefined || isAgentTokenEnv(env))
    return AGENT_REFUSAL();
  return null;
}

export const AGENT_REFUSAL = () =>
  `This command can't let a browser in from here. Run it in your own terminal. Already signed in in a browser? Open ${panes.pair()} there to add another device.`;

export function claimRefusalForAgent(env: NodeJS.ProcessEnv): string | null {
  return personGrantRefusal(env)
    ? "An agent can't make a claim link: it signs a browser in as the person. Run it in your own terminal."
    : null;
}

export class ClaimNonces {
  constructor(
    private readonly stateDir: string,
    private readonly fileName: string = CLAIM_NONCES_FILE,
  ) {}

  private file(): string {
    return path.join(this.stateDir, this.fileName);
  }

  private read(): Record<string, number> | null {
    let raw: string;
    try {
      raw = fs.readFileSync(this.file(), "utf-8");
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === "ENOENT" ? {} : null;
    }
    let o: unknown;
    try {
      o = JSON.parse(raw);
    } catch {
      return null;
    }
    if (!o || typeof o !== "object" || Array.isArray(o)) return null;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(o as Record<string, unknown>))
      if (/^[A-Za-z0-9_-]{22}$/.test(k) && typeof v === "number") out[k] = v;
    return out;
  }

  private write(used: Record<string, number>): void {
    fs.mkdirSync(this.stateDir, { recursive: true });
    writeFileAtomic(this.file(), JSON.stringify(used) + "\n", { mode: 0o600 });
  }

  consume(nonce: string, expiresAt: number, now: number = Date.now()): boolean {
    const used = this.read();
    if (!used) return false;
    for (const [k, exp] of Object.entries(used)) if (exp <= now) delete used[k];
    if (nonce in used) {
      this.write(used);
      return false;
    }
    used[nonce] = expiresAt;
    this.write(used);
    return true;
  }
}
