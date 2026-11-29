import { createHmac, randomBytes, timingSafeEqual } from "crypto";

export const ATTEST_CODE_TTL_MS = 2 * 60_000;
const SKEW_MS = 5_000;
const CONTEXT = "den-attest-v1:";
export const ATTEST_NONCES_FILE = "attest-nonces.json";

function mac(secret: Buffer, body: string, host: string): Buffer {
  return createHmac("sha256", secret)
    .update(`${CONTEXT}${body}\n${host.toLowerCase()}`)
    .digest();
}

export function mintAttestCode(
  secret: Buffer,
  host: string,
  now: number = Date.now(),
): string {
  const nonce = randomBytes(16).toString("base64url");
  const body = `a1.${nonce}.${(now + ATTEST_CODE_TTL_MS).toString(36)}`;
  return `${body}.${mac(secret, body, host).toString("base64url")}`;
}

export type AttestCodeCheck =
  | { ok: true; nonce: string; expiresAt: number }
  | { ok: false; reason: "malformed" | "bad_mac" | "expired" };

export function checkAttestCode(
  code: string,
  secret: Buffer,
  host: string,
  now: number = Date.now(),
): AttestCodeCheck {
  const m =
    /^(a1\.([A-Za-z0-9_-]{22})\.([0-9a-z]{1,11}))\.([A-Za-z0-9_-]{43})$/.exec(
      code,
    );
  if (!m) return { ok: false, reason: "malformed" };
  const given = Buffer.from(m[4], "base64url");
  const want = mac(secret, m[1], host);
  if (given.length !== want.length || !timingSafeEqual(given, want))
    return { ok: false, reason: "bad_mac" };
  const expiresAt = parseInt(m[3], 36);
  if (
    !Number.isFinite(expiresAt) ||
    now >= expiresAt ||
    expiresAt - now > ATTEST_CODE_TTL_MS + SKEW_MS
  )
    return { ok: false, reason: "expired" };
  return { ok: true, nonce: m[2], expiresAt };
}

export function attestReturn(
  raw: string | null | undefined,
  edgeHosts: readonly string[],
): { origin: string; host: string; next: string } | null {
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (!edgeHosts.map((h) => h.toLowerCase()).includes(host)) return null;
  const next = `${u.pathname}${u.search}`;
  return {
    origin: u.origin,
    host,
    next: next.startsWith("/auth") ? "/" : next,
  };
}

export const ATTEST_FRAGMENT = "den-attest";

export function attestRedirect(
  ret: { origin: string; next: string },
  code: string,
): string {
  return `${ret.origin}${ret.next}#${ATTEST_FRAGMENT}=${encodeURIComponent(code)}`;
}
