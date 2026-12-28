import type { OnboardCheck } from "./doctor-onboard.js";
import { fullLink } from "../shared/agent-links.js";
import { readRecord } from "../shared/agents/records.js";
import {
  SERVER_AGENT_ID,
  isServerScope,
} from "../shared/agents/server-agent.js";

export function serverAgentRow(
  stateDir: string,
  fresh: boolean,
  title: string,
  web: string | null = null,
): { lines: string[]; check: OnboardCheck | null } {
  if (fresh) return { lines: [], check: null };
  if (isServerScope(readRecord(stateDir, SERVER_AGENT_ID)?.workspace))
    return { lines: [], check: null };
  const name = `${title} agent`;
  const page = web ? fullLink(web, "/server-agent") : "/server-agent";
  const detail = `${name} was never started, so nothing handles new versions. A person starts it at ${page}.`;
  return {
    lines: ["", name, "", `  ⚠  ${detail}`],
    check: { id: "server_agent", status: "warn", detail },
  };
}
