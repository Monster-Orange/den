import type { AgentRecord } from "../shared/agents/records.js";
import { readRotateFile } from "../shared/agents/rotate-settings.js";

interface FactRow {
  agent?: string;
  standing?: true;
  state: string;
  resumesOnRestart?: boolean;
  keeps?: string[];
}

export function addRowFacts(
  stateDir: string,
  rows: FactRow[],
  records: AgentRecord[],
  resumes: (rec: AgentRecord) => boolean,
): void {
  const marked = readRotateFile(stateDir).overrides?.agent;
  const byId = new Map(records.map((rec) => [rec.id, rec]));
  for (const row of rows) {
    const rec = row.agent ? byId.get(row.agent) : undefined;
    if (!rec) continue;
    row.resumesOnRestart = resumes(rec);
    if (row.standing) continue;
    const keeps = [
      ...(marked?.[rec.id]?.on_pr_merged === false ? ["marked"] : []),
      ...(row.state === "running" ? (rec.keptFor ?? []) : []),
    ];
    if (keeps.length) row.keeps = keeps;
  }
}
