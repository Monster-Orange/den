import type * as http from "http";
import type { AskedBy } from "../../approvals/approvals.js";
import { portHolder } from "../../edge/port-holder.js";
import { restartPort } from "../../edge/server-web-up.js";
import { carrySession } from "../../sign-in/carry-session.js";
import type { GuardResult } from "../../sign-in/request-guard.js";
import { spawnDetachedWebRestart } from "../../edge/web-command.js";
import { recordAction } from "../../logs-audit/audit.js";
import { engineVersion, getStateDir } from "../../shared/paths.js";
import { writeRestartMarker } from "../../updates/server-restart.js";
import { sendJson } from "./http-helpers.js";

export interface RestartDeps {
  lease: (current: number) => Promise<number>;
  spawn: (port: number) => void;
}

const real: RestartDeps = {
  lease: (current) =>
    restartPort(current, async (p) =>
      p === current ? { kind: "ours" } : portHolder(p, () => false),
    ),
  spawn: spawnDetachedWebRestart,
};

export async function restartSoon(
  current: number,
  log: (line: string) => void,
  delayMs = 250,
  deps = real,
): Promise<{ port?: number }> {
  const port = await deps.lease(current);
  setTimeout(() => {
    try {
      deps.spawn(port);
    } catch (e) {
      log(`  ⚠ web restart failed to spawn: ${(e as Error).message}`);
    }
  }, delayMs);
  return port === current ? {} : { port };
}

export async function restartFromPage(
  res: http.ServerResponse,
  current: number,
  log: (line: string) => void,
  guard: GuardResult,
  deps = real,
): Promise<void> {
  const moved = await restartSoon(current, log, 0, deps);
  const answer = { restarting: true, pid: process.pid, ...moved };
  carrySession(res.req, res, guard, answer);
  sendJson(res, answer);
}

export function updateRestart(
  current: number,
  log: (line: string) => void,
  deps = real,
) {
  let going: Promise<{ port?: number }> | undefined;
  return {
    restart: () => {
      going = restartSoon(current, log, 250, deps);
    },
    answer: async <T extends { ok: boolean }>(res: T) =>
      res.ok ? { ...res, ...(await going) } : res,
  };
}

export function heldRestart(
  current: number,
  log: (line: string, kind: string) => void,
  deps = real,
  note: {
    stateDir: () => string;
    record: (...entry: Parameters<typeof recordAction>) => unknown;
  } = { stateDir: getStateDir, record: recordAction },
) {
  return async (reason: string, asked?: AskedBy) => {
    const auto = !!asked?.decidedBy?.startsWith("auto:");
    try {
      writeRestartMarker(note.stateDir(), {
        id: asked?.id ?? "",
        reason,
        ...(asked?.agent ? { agent: asked.agent } : {}),
        allowed: auto ? "auto" : "person",
        fromVersion: engineVersion() ?? "?",
        fromPid: process.pid,
        at: new Date().toISOString(),
      });
    } catch (e) {
      return {
        ok: false,
        error: `Den couldn't leave its restart note: ${(e as Error).message}`,
      };
    }
    const by = asked?.agent ? `agent:${asked.agent}` : "the person";
    note.record(
      null,
      {
        verb: "server-restart",
        detail: `asked by ${by}, allowed ${auto ? "by server_agent.self_update: auto" : "by the person"}: ${reason}${asked?.id ? ` [${asked.id}]` : ""}`,
      },
      asked?.agent ? `agent:${asked.agent}` : undefined,
    );
    log(`↻ web restart asked by ${by}: ${reason}`, "lifecycle");
    const moved = await restartSoon(current, (l) => log(l, "info"), 250, deps);
    return { ok: true, restarting: true, pid: process.pid, ...moved };
  };
}
