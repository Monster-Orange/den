import { SERVER_AGENT_ID } from "../shared/agents/server-agent.js";

export const JOURNAL_LEAD_ROLES: readonly string[] = ["lead", "orchestrator"];

export interface AgentFact {
  id: string;
  workspace: string;
  role?: string;
}

export type JournalReach =
  | { ok: true; agent: string }
  | { ok: false; code: "unknown_agent" | "not_your_agent" };

export function journalReach(
  caller: string,
  asked: string | undefined,
  agents: readonly AgentFact[],
): JournalReach {
  if (asked === undefined || asked === caller)
    return { ok: true, agent: caller };
  const target = agents.find((a) => a.id === asked);
  if (!target) return { ok: false, code: "unknown_agent" };
  if (caller === SERVER_AGENT_ID) return { ok: true, agent: asked };
  const me = agents.find((a) => a.id === caller);
  if (
    me &&
    JOURNAL_LEAD_ROLES.includes(me.role ?? "") &&
    me.workspace === target.workspace
  )
    return { ok: true, agent: asked };
  return { ok: false, code: "not_your_agent" };
}
