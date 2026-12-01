import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import * as dns from "dns";
import * as http from "http";
import * as https from "https";
import * as net from "net";
import { isLoopbackName } from "../edge/web-url-check.js";
import { testResolveLookup } from "../test-installs/test-resolve.js";

export const DEN_IDENTITY_PATH = "/api/den-identity";
const KEY_CONTEXT = "den-identity-v1";
const CHALLENGE_RE = /^[0-9a-f]{32,128}$/;
const MAX_BODY = 16 * 1024;

export function identityKey(secret: Buffer): Buffer {
  return createHmac("sha256", secret).update(KEY_CONTEXT).digest();
}

export function newChallenge(): string {
  return randomBytes(16).toString("hex");
}

export function identityAnswer(key: Buffer, challenge: unknown): string | null {
  if (typeof challenge !== "string" || !CHALLENGE_RE.test(challenge))
    return null;
  return createHmac("sha256", key).update(challenge).digest("hex");
}

export function identityBody(
  key: Buffer,
  challenge: unknown,
): { den: "identity"; answer: string } | null {
  const answer = identityAnswer(key, challenge);
  return answer ? { den: "identity", answer } : null;
}

function parseJson(body: string): { den?: unknown; answer?: unknown } | null {
  try {
    const v: unknown = JSON.parse(body);
    return v && typeof v === "object"
      ? (v as { den?: unknown; answer?: unknown })
      : null;
  } catch {
    return null;
  }
}

function answerMatches(key: Buffer, challenge: string, given: unknown) {
  const want = identityAnswer(key, challenge);
  if (!want || typeof given !== "string" || given.length !== want.length)
    return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(want));
}

export type ProbeHit =
  | { kind: "den"; at: string }
  | { kind: "refused"; at: string }
  | {
      kind: "other";
      at: string;
      status: number;
      server: string | null;
      otherDen: boolean;
    }
  | { kind: "error"; at: string; error: string };

export interface ProbeResult {
  ok: boolean;
  url: string;
  hits: ProbeHit[];
  other: Extract<ProbeHit, { kind: "other" }> | null;
}

export interface ProbeOptions {
  key: Buffer;
  timeoutMs: number;
  retries: number;
  lookup?: (host: string) => Promise<string[]>;
}

async function lookupAll(host: string): Promise<string[]> {
  const mapped = testResolveLookup(host);
  if (mapped) return [mapped];
  const r = await dns.promises.lookup(host, { all: true, verbatim: true });
  return r.map((a) => a.address);
}

export async function probeTargets(
  hostname: string,
  lookup: (host: string) => Promise<string[]> = lookupAll,
): Promise<string[]> {
  const h = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(h)) return [h];
  if (isLoopbackName(h)) return ["127.0.0.1", "::1"];
  try {
    return [...new Set(await lookup(h))];
  } catch {
    return [];
  }
}

function once(
  u: URL,
  at: string,
  key: Buffer,
  timeoutMs: number,
): Promise<ProbeHit> {
  const challenge = newChallenge();
  const lib = u.protocol === "https:" ? https : http;
  const port = Number(u.port) || (u.protocol === "https:" ? 443 : 80);
  return new Promise((resolve) => {
    let settled = false;
    const done = (h: ProbeHit) => {
      if (settled) return;
      settled = true;
      resolve(h);
    };
    const req = lib.request(
      {
        host: at,
        port,
        method: "GET",
        path: `${DEN_IDENTITY_PATH}?c=${challenge}`,
        agent: false,
        headers: { host: u.host, accept: "application/json" },
        timeout: timeoutMs,
        ...(u.protocol === "https:"
          ? {
              servername: net.isIP(u.hostname) ? undefined : u.hostname,
              rejectUnauthorized: false,
            }
          : {}),
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (d: string) => {
          body += d;
          if (body.length > MAX_BODY) res.destroy();
        });
        const finish = () => {
          const j = parseJson(body);
          const status = res.statusCode ?? 0;
          if (
            status === 200 &&
            j?.den === "identity" &&
            answerMatches(key, challenge, j.answer)
          )
            return done({ kind: "den", at });
          const server = res.headers.server;
          done({
            kind: "other",
            at,
            status,
            server:
              typeof server === "string" && server.trim()
                ? server.trim().slice(0, 80)
                : null,
            otherDen: j?.den === "identity",
          });
        };
        res.on("end", finish);
        res.on("close", finish);
      },
    );
    req.on("timeout", () => {
      req.destroy();
      done({ kind: "error", at, error: "no answer in time" });
    });
    req.on("error", (e: NodeJS.ErrnoException) =>
      done(
        e.code === "ECONNREFUSED" ||
          e.code === "EADDRNOTAVAIL" ||
          e.code === "ENETUNREACH" ||
          e.code === "EAFNOSUPPORT"
          ? { kind: "refused", at }
          : { kind: "error", at, error: e.code ?? e.message },
      ),
    );
    req.end();
  });
}

export async function probeIdentity(
  url: string,
  o: ProbeOptions,
): Promise<ProbeResult> {
  const u = new URL(url);
  const origin = u.origin;
  const targets = await probeTargets(u.hostname, o.lookup);
  const hits: ProbeHit[] = [];
  for (const at of targets) {
    let h = await once(u, at, o.key, o.timeoutMs);
    for (let i = 0; i < o.retries && h.kind === "error"; i++)
      h = await once(u, at, o.key, o.timeoutMs);
    hits.push(h);
  }
  const other = (hits.find((h) => h.kind === "other") ??
    null) as ProbeResult["other"];
  const answered = hits.filter((h) => h.kind === "den" || h.kind === "other");
  const ok =
    answered.length > 0 &&
    answered.every((h) => h.kind === "den") &&
    !hits.some((h) => h.kind === "error");
  return { ok, url: origin, hits, other };
}
