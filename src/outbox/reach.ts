import * as net from "node:net";
import * as os from "node:os";
import type { AgentsResolved } from "../agents/deps-cli.js";
import { agentInputState } from "../agents/input-cli.js";
import { readUserConfig } from "../shared/den-config.js";
import { readRecord } from "../shared/agents/records.js";
import { locateSessionById } from "./session-files.js";
import { socketRouteEnabled } from "./socket-switch.js";

function socketOf(d: AgentsResolved, id: string) {
  if (!socketRouteEnabled(readUserConfig)) return null;
  const rec = readRecord(d.stateDir(), id);
  if (!rec?.resumeToken) return null;
  const env = {
    CLAUDE_CONFIG_DIR: rec.claudeConfigDir ?? process.env.CLAUDE_CONFIG_DIR,
  };
  return locateSessionById(os.homedir(), rec.resumeToken, undefined, env);
}

const connects = (path: string): Promise<boolean> =>
  new Promise((resolve) => {
    const c = net.createConnection(path);
    const done = (ok: boolean): void => {
      c.destroy();
      resolve(ok);
    };
    c.setTimeout(3000, () => done(false));
    c.on("error", () => done(false));
    c.on("connect", () => done(true));
  });

export async function deliveryState(
  d: AgentsResolved,
  id: string,
  waiting: ReadonlySet<string>,
) {
  const socket = socketOf(d, id);
  return agentInputState(d, id, waiting, undefined, {
    overSocket: !!socket,
    handOver: !!socket && (await connects(socket.path)),
  });
}

export function turnState(
  d: AgentsResolved,
  id: string,
  waiting: ReadonlySet<string>,
) {
  return agentInputState(d, id, waiting, undefined, {
    overSocket: !!socketOf(d, id),
  });
}
