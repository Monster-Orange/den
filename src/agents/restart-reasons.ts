import {
  denToolsOld,
  type DenToolsOld,
} from "../shared/agents/den-tools-version.js";
import { onOtherAccount } from "../shared/agents/login-account.js";
import type { AgentRecord } from "../shared/agents/records.js";

export interface McpStale {
  adds: string[];
  drops: string[];
  den?: DenToolsOld;
  account?: boolean;
}

export function withDenTools(
  st: McpStale | undefined,
  den: DenToolsOld | undefined,
): McpStale | undefined {
  if (!den) return st;
  return { ...(st ?? { adds: [], drops: [] }), den };
}

export function withAccount(
  st: McpStale | undefined,
  other: boolean,
): McpStale | undefined {
  if (!other) return st;
  return { ...(st ?? { adds: [], drops: [] }), account: true };
}

export const restartReasons = (
  hub: McpStale | undefined,
  rec: AgentRecord,
  startedAt: string | undefined,
  stateDir: string,
  account: string | null,
): McpStale | undefined =>
  withAccount(
    withDenTools(hub, denToolsOld(rec, startedAt, stateDir)),
    onOtherAccount(rec, account),
  );
