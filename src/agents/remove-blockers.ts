import type { StopBlocker } from "./agent-stop-cli.js";

let live: ((agent: string) => StopBlocker[]) | null = null;

export function setRemoveBlockers(
  fn: ((agent: string) => StopBlocker[]) | null,
): void {
  live = fn;
}

export function removeBlockers(agent: string): StopBlocker[] {
  return live?.(agent) ?? [];
}

export interface BlockedRow {
  removeBlockers?: StopBlocker[];
}

export function blockedRow(agent: string, state: string): BlockedRow {
  const found = state === "running" ? [] : removeBlockers(agent);
  return found.length ? { removeBlockers: found } : {};
}
