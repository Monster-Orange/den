export type CoachPageState = "off" | "first" | "idle" | "running" | "failed";

export type CoachCostUnit =
  | "stops"
  | "extra_calls"
  | "unclear_asks"
  | "slow_answers"
  | "repeated_messages"
  | "unanswered_messages"
  | "dear_calls"
  | "fork_calls"
  | "compactions"
  | "megabytes"
  | "repeated_asks"
  | "small_asks"
  | "passed_on";

export interface CoachCost {
  count: number;
  unit: CoachCostUnit;
}

export interface CoachImprovedShape {
  at: string;
  before: number | null;
  after: number | null;
}

export interface CoachDetail {
  perDay?: number;
  of?: number;
  limit?: number;
}

export interface CoachPageFinding {
  id: string;
  kind: string;
  agent: string;
  project: string;
  cost: CoachCost;
  detail?: CoachDetail;
  improved: CoachImprovedShape | null;
  canImprove: boolean;
  stopped?: true;
  waits?: true;
  told?: string;
  applied?: { at: string; undo: boolean };
}

export interface CoachEarlierFinding extends CoachPageFinding {
  improved: CoachImprovedShape;
}

export type CoachFailReason =
  | "file_being_written"
  | "record_missing"
  | "read_failed";

export interface CoachRunFailure {
  at: string;
  agentId: string;
  reasonCode: CoachFailReason;
  retryHelps: boolean;
}

export interface CoachRunShape {
  lastAt: string | null;
  nextAt: string | null;
  progress: { done: number; total: number } | null;
  failed: CoachRunFailure | null;
}

export interface CoachPage {
  ok: true;
  state: CoachPageState;
  run: CoachRunShape;
  worth: CoachPageFinding[];
  also: CoachPageFinding[];
  earlier: CoachEarlierFinding[];
  unseenWorth: string[];
}

export interface CoachTurnOn {
  ok: true;
  enabled: true;
}
