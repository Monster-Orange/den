import type * as http from "http";
import { portHolder } from "../../edge/port-holder.js";
import { restartPort } from "../../edge/server-web-up.js";
import { carrySession } from "../../sign-in/carry-session.js";
import type { GuardResult } from "../../sign-in/request-guard.js";
import { spawnDetachedWebRestart } from "../../edge/web-command.js";
import { sendJson } from "./http-helpers.js";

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
  guard: GuardResult,
): Promise<void> {
  const moved = await restartSoon(current, log, 0);
  const answer = { restarting: true, pid: process.pid, ...moved };
  carrySession(res.req, res, guard, answer);
  sendJson(res, answer);
}
