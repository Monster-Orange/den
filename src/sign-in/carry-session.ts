import type * as http from "http";
import { requestIsHttps, type GuardResult } from "./request-guard.js";
import { readSessionCookie, sessionSetCookie } from "./session-cookie.js";

const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/i;

const ownBrowser = (guard: GuardResult) =>
  guard.ok &&
  guard.principal?.kind === "person-browser" &&
  !!guard.principal.session &&
  !guard.principal.view;

export function renewSessionCookie(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  guard: GuardResult,
  current: number,
  secure: boolean,
): void {
  if (!ownBrowser(guard) || req.method !== "GET") return;
  if (req.headers["sec-fetch-dest"] !== "document" || res.headersSent) return;
  const id = readSessionCookie(req.headers.cookie, current, secure);
  if (id) res.setHeader("Set-Cookie", sessionSetCookie(current, id, secure));
}

export function carrySession(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  guard: GuardResult,
  answer: unknown,
): void {
  const a = answer as { restarting?: unknown; port?: unknown } | undefined;
  const current = req.socket.localPort;
  if (a?.restarting !== true || typeof a.port !== "number") return;
  if (current === undefined || a.port === current) return;
  if (!ownBrowser(guard) || (guard.ok && guard.via === "edge")) return;
  if (!LOOPBACK.test(req.headers.host ?? "")) return;
  const secure = requestIsHttps(req, guard.ok ? (guard.via ?? null) : null);
  const id = readSessionCookie(req.headers.cookie, current, secure);
  if (id) res.setHeader("Set-Cookie", sessionSetCookie(a.port, id, secure));
}
