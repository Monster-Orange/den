import { rowMessages, type RowMessages } from "../outbox/row.js";
import type { AgentRecord } from "../shared/agents/records.js";
import { readRotateFile } from "../shared/agents/rotate-settings.js";
import { savedWork } from "./saved-work.js";

interface FactRow {
  agent?: string;
  standing?: true;
  state: string;
  resumesOnRestart?: boolean;
  keeps?: string[];
}

export interface RowFacts {
  keeps?: string[];
  ends?: true;
  loses?: string[];
  ended?: { why: "pr_done"; prs: string[] };
  messages?: RowMessages;
}

export function marksOf(stateDir: string) {
  return readRotateFile(stateDir).overrides?.agent;
}

export function rowFacts(
  stateDir: string,
  rec: AgentRecord,
  row: { standing?: true; state: string },
  marked: ReturnType<typeof marksOf>,
  onPrMerged = false,
): RowFacts {
  const running = row.state === "running";
  const out: RowFacts = {};
  const messages = rowMessages(stateDir)(rec.id);
  if (messages) out.messages = messages;
  if (rec.endedBy && rec.endedBy.stoppedAt === rec.stoppedAt)
    out.ended = { why: rec.endedBy.why, prs: rec.endedBy.prs };
  if (!running) {
    const loses = [
      ...savedWork(stateDir, rec),
      ...(rec.keptFor?.includes("work") ? ["work"] : []),
    ];
    if (loses.length) out.loses = loses;
  }
  if (row.standing) return out;
  if (onPrMerged) out.ends = true;
  const keeps = [
    ...(marked?.[rec.id]?.on_pr_merged === false ? ["marked"] : []),
    ...(running ? (rec.keptFor ?? []) : []),
  ];
  if (keeps.length) out.keeps = keeps;
  return out;
}

export function addRowFacts(
  stateDir: string,
  rows: FactRow[],
  records: AgentRecord[],
  resumes: (rec: AgentRecord) => boolean,
): void {
  const marked = marksOf(stateDir);
  const byId = new Map(records.map((rec) => [rec.id, rec]));
  for (const row of rows) {
    const rec = row.agent ? byId.get(row.agent) : undefined;
    if (!rec) continue;
    row.resumesOnRestart = resumes(rec);
    const { keeps } = rowFacts(stateDir, rec, row, marked);
    if (keeps) row.keeps = keeps;
  }
}
