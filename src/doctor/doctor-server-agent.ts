import type { OnboardCheck } from "./doctor-onboard.js";
import { readRecord } from "../shared/agents/records.js";
import {
  SERVER_AGENT_ID,
  isServerScope,
} from "../shared/agents/server-agent.js";

export function serverAgentRow(
  stateDir: string,
  fresh: boolean,
): { lines: string[]; check: OnboardCheck | null } {
  if (fresh) return { lines: [], check: null };
  if (isServerScope(readRecord(stateDir, SERVER_AGENT_ID)?.workspace))
    return { lines: [], check: null };
  const detail =
    "The server agent was never started, so nothing handles Den's updates. A person starts it at /server-agent (Settings › Server › Server agent).";
  return {
    lines: ["", "Server agent", "", `  ⚠  ${detail}`],
    check: { id: "server_agent", status: "warn", detail },
  };
}
