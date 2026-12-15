import {
  readConversations,
  type AgentRecord,
} from "../shared/agents/records.js";

interface StandingRow {
  standing?: true;
  sessionNo?: number;
  poc?: true;
}

export const standingFields = (
  stateDir: string,
  rec: AgentRecord,
  poc?: string,
): StandingRow => ({
  standing: true,
  sessionNo: readConversations(stateDir, rec).length || 1,
  ...(poc === rec.id ? { poc: true as const } : {}),
});

export const standingOf = ({ standing, sessionNo, poc }: StandingRow) =>
  standing ? { standing, sessionNo, ...(poc ? { poc } : {}) } : {};
