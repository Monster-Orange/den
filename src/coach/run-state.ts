import type { CoachReport } from "./breakdown.js";
import type { CoachFailReason } from "./page-shape.js";

export interface RunFailed {
  at: string;
  error: string;
  agentId?: string;
  reasonCode?: CoachFailReason;
  retryHelps?: boolean;
}

export interface RunSnapshot {
  running: boolean;
  progress: { done: number; total: number } | null;
  failed: RunFailed | null;
}

export type RunOutcome =
  | { ok: true; report: CoachReport }
  | { ok: false; error: string };

export interface RunTracker {
  snapshot: () => RunSnapshot;
  start: (
    run: (progress: (done: number, total: number) => void) => Promise<CoachReport>,
    now: () => number,
  ) => Promise<RunOutcome>;
}

export function createRunTracker(): RunTracker {
  return {
    snapshot: () => ({ running: false, progress: null, failed: null }),
    start: async () => ({ ok: false, error: "" }),
  };
}

export const coachRunTracker: RunTracker = createRunTracker();

export class CoachRunError extends Error {
  agentId = "";
  reasonCode: CoachFailReason = "read_failed";
}

export function classifyReadError(_e: unknown): CoachFailReason {
  return "read_failed";
}

export function retryHelps(code: CoachFailReason): boolean {
  return code === "read_failed";
}
