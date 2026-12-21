import { listRecords } from "../shared/agents/records.js";
import { getStateDir } from "../shared/paths.js";
import { resolveAgentsDeps } from "../agents/deps-cli.js";
import { personaLookup } from "../agents/rows-cli.js";
import type { AgentFact } from "../hub-link/journal-reach.js";

export async function agentFactsOf(): Promise<AgentFact[]> {
  const find = personaLookup(resolveAgentsDeps({}));
  return listRecords(getStateDir()).map((r) => ({
    id: r.id,
    workspace: r.workspace,
    ...(find(r)?.role ? { role: find(r)!.role } : {}),
  }));
}
