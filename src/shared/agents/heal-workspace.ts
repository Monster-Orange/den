import { resolveWorkspaceKey } from "../../projects/workspace-name.js";
import { listRecords, writeRecord } from "./records.js";

export function healRecordWorkspaces(
  stateDir: string,
  workspaces: Record<string, { name?: unknown }>,
  isServerScope: (ws: string) => boolean = () => false,
): string[] {
  const healed: string[] = [];
  for (const rec of listRecords(stateDir)) {
    const ws = rec.workspace;
    if (typeof ws !== "string" || !ws || isServerScope(ws)) continue;
    if (Object.prototype.hasOwnProperty.call(workspaces, ws)) continue;
    const key = resolveWorkspaceKey(ws, workspaces);
    if (!key || key === ws) continue;
    const next = { ...rec, workspace: key };
    if (rec.project === ws) next.project = key;
    try {
      writeRecord(stateDir, next);
      healed.push(rec.id);
    } catch {
      /* empty */
    }
  }
  return healed;
}
