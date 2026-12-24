import type { OnboardCheck } from "./doctor-onboard.js";
import { ROLE_CANNOT_MINT_CODES } from "../hub-link/hub-agent-retry.js";

import type { AgentTokenProblem } from "../hub-link/hub-agent-tokens.js";

export function hubAgentTokenLines(problems: readonly AgentTokenProblem[]): {
  lines: string[];
  checks: OnboardCheck[];
} {
  const lines: string[] = [];
  const checks: OnboardCheck[] = [];
  for (const p of problems) {
    const when = Number.isFinite(Date.parse(p.at))
      ? new Date(p.at).toLocaleString()
      : p.at;
    const roleCannot = !!p.code && ROLE_CANNOT_MINT_CODES.includes(p.code);
    const reconnect = p.code === "agents_not_covered";
    const fix = reconnect
      ? "Settings › Hub: Reconnect"
      : roleCannot
        ? "this agent uses the install's token (hub_role_cannot_mint)"
        : p.what === "mint"
          ? "Den asks Hub again after hub.agent_token_retry_seconds; this agent has no Hub access meanwhile"
          : undefined;
    const detail = `agent ${p.agentId}: ${p.detail} (${when})`;
    lines.push(
      `  hub agent  ${roleCannot ? "⚠" : "✗"}  ${detail}${fix ? `. ${fix}` : ""}`,
    );
    checks.push({
      id: `hub:agent-token:${p.agentId}`,
      status: roleCannot ? "warn" : "fail",
      detail,
      ...(reconnect ? { ask: "Reconnect to Hub in Settings › Hub" } : {}),
    });
  }
  return { lines, checks };
}
