import { listRecords, type AgentRecord } from "../shared/agents/records.js";
import type { Unsent } from "./typed-box-cli.js";

export function retypeGate(
  d: { stateDir(): string },
  sessionId: string,
  left: Unsent | undefined,
  turnBusy: (rec: AgentRecord) => Promise<boolean | null>,
): () => Promise<boolean> {
  return async () => {
    if ((left?.retyped ?? 0) >= 1) return false;
    const rec = listRecords(d.stateDir()).find(
      (r) => r.session.id === sessionId,
    );
    if (!rec) return false;
    try {
      return (await turnBusy(rec)) === false;
    } catch {
      return false;
    }
  };
}
