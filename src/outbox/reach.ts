import * as os from "node:os";
import type { AgentsResolved } from "../agents/deps-cli.js";
import { agentInputState } from "../agents/input-cli.js";
import { readUserConfig } from "../shared/den-config.js";
import { readRecord } from "../shared/agents/records.js";
import { locateSessionById } from "./session-files.js";
import { socketRouteEnabled } from "./socket-switch.js";

function reachedOverSocket(d: AgentsResolved, id: string): boolean {
  if (!socketRouteEnabled(readUserConfig)) return false;
  const rec = readRecord(d.stateDir(), id);
  if (!rec?.resumeToken) return false;
  const env = {
    CLAUDE_CONFIG_DIR: rec.claudeConfigDir ?? process.env.CLAUDE_CONFIG_DIR,
  };
  return !!locateSessionById(os.homedir(), rec.resumeToken, undefined, env);
}

export function deliveryState(
  d: AgentsResolved,
  id: string,
  waiting: ReadonlySet<string>,
) {
  return agentInputState(d, id, waiting, undefined, {
    overSocket: reachedOverSocket(d, id),
    handOver: true,
  });
}

export function turnState(
  d: AgentsResolved,
  id: string,
  waiting: ReadonlySet<string>,
) {
  return agentInputState(d, id, waiting, undefined, {
    overSocket: reachedOverSocket(d, id),
  });
}
