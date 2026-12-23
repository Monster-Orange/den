import type * as http from "http";
import { portHolder } from "../../edge/port-holder.js";
import { restartPort } from "../../edge/server-web-up.js";
import { spawnDetachedWebRestart } from "../../edge/web-command.js";
import { sendJson } from "./http-helpers.js";

export async function restartFromPage(
  res: http.ServerResponse,
  current: number,
  log: (line: string) => void,
): Promise<void> {
  const port = await restartPort(current, async (p) =>
    p === current ? { kind: "ours" } : portHolder(p, () => false),
  );
  sendJson(res, {
    restarting: true,
    pid: process.pid,
    ...(port === current ? {} : { port }),
  });
  setImmediate(() => {
    try {
      spawnDetachedWebRestart(port);
    } catch (e) {
      log(`  ⚠ web restart failed to spawn: ${(e as Error).message}`);
    }
  });
}
