import type * as http from "http";
import { portHolder } from "../../edge/port-holder.js";
import { restartPort } from "../../edge/server-web-up.js";
import type { GuardResult } from "../../sign-in/request-guard.js";
import {
  readSessionCookie,
  sessionSetCookie,
} from "../../sign-in/session-cookie.js";
import { spawnDetachedWebRestart } from "../../edge/web-command.js";
import { sendJson } from "./http-helpers.js";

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
  port: unknown,
  current: number,
  secure: boolean,
): void {
  if (typeof port !== "number" || port === current) return;
  if (!ownBrowser(guard) || (guard.ok && guard.via === "edge")) return;
  if (!LOOPBACK.test(req.headers.host ?? "")) return;
  const id = readSessionCookie(req.headers.cookie, current, secure);
  if (id) res.setHeader("Set-Cookie", sessionSetCookie(port, id, secure));
}

const leased = (current: number) =>
  restartPort(current, async (p) =>
    p === current ? { kind: "ours" } : portHolder(p, () => false),
  );

export async function movedTo(current: number): Promise<{ port?: number }> {
  const port = await leased(current);
  return port === current ? {} : { port };
}

export async function restartSoon(
  current: number,
  log: (line: string) => void,
  delayMs = 250,
): Promise<{ port?: number }> {
  const moved = await movedTo(current);
  setTimeout(() => {
    try {
      spawnDetachedWebRestart(moved.port ?? current);
    } catch (e) {
      log(`  ⚠ web restart failed to spawn: ${(e as Error).message}`);
    }
  }, delayMs);
  return moved;
}

export async function restartFromPage(
  res: http.ServerResponse,
  current: number,
  log: (line: string) => void,
  carry: (res: http.ServerResponse, port: unknown) => void,
): Promise<void> {
  const moved = await restartSoon(current, log, 0);
  carry(res, moved.port);
  sendJson(res, { restarting: true, pid: process.pid, ...moved });
}
