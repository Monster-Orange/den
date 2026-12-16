import type { AgentsResolved } from "./agent-ops.js";
import { agentTurnBusy } from "./lifecycle-cli.js";
import { listRecords } from "../shared/agents/records.js";
import type { Unsent } from "./typed-box-cli.js";

export function retypeGate(
  d: AgentsResolved,
  sessionId: string,
  left: Unsent | undefined,
): () => Promise<boolean> {
  return async () => {
    if ((left?.retyped ?? 0) >= 1) return false;
    const rec = listRecords(d.stateDir()).find(
      (r) => r.session.id === sessionId,
    );
    if (!rec) return false;
    try {
      return (await agentTurnBusy(d, rec)) === false;
    } catch {
      return false;
    }
  };
}
