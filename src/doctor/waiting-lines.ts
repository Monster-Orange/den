import { listRecords, type AgentRecord } from "../shared/agents/records.js";
import {
  readRestartsWaiting,
  type RestartsWaiting,
} from "../shared/agents/restarts-waiting.js";
import { localDateTime } from "../shared/local-time.js";

const named = (ids: string[]): string =>
  ids.slice(0, 5).join(", ") +
  (ids.length > 5 ? ` and ${ids.length - 5} more` : "");

export function restartsWaitingLines(
  read: () => RestartsWaiting | null,
): string[] {
  const w = read();
  if (!w || w.waiting <= 0) return [];
  return [
    "",
    `  ℹ ${w.waiting} agent${w.waiting === 1 ? "" : "s"} waiting to restart, a few at a time (as of ${localDateTime(w.at)}): ${named(w.ids)}`,
  ];
}

export function accountHeldLines(records: AgentRecord[]): string[] {
  const held = records.filter((r) => r.accountHeld && !r.stoppedAt);
  if (!held.length) return [];
  const since = held.map((r) => r.accountHeld!).sort()[0];
  return [
    "",
    `  ⚠ ${held.length} agent${held.length === 1 ? "" : "s"} stopped on the runtime's "another account" dialog since ${localDateTime(since)}; answer it in each: ${named(held.map((r) => r.id).sort())}`,
  ];
}

export function waitingLines(stateDir: string): string[] {
  return [
    ...restartsWaitingLines(() => readRestartsWaiting(stateDir)),
    ...accountHeldLines(listRecords(stateDir)),
  ];
}
