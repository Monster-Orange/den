import type { OnboardCheck } from "./doctor-onboard.js";
import { serverAgentStarted } from "../shared/agents/server-agent-started.js";

export function serverAgentRow(
  stateDir: string,
  fresh: boolean,
  title: string,
): { lines: string[]; check: OnboardCheck | null } {
  if (fresh) return { lines: [], check: null };
  if (serverAgentStarted(stateDir)) return { lines: [], check: null };
  const name = `${title} agent`;
  const detail = `${name} was never started, so nothing handles new versions. A person starts it at /server-agent.`;
  return {
    lines: ["", name, "", `  ⚠  ${detail}`],
    check: { id: "server_agent", status: "warn", detail },
  };
}
