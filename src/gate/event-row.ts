import type { GateKind } from "./rules.js";

export type GateEvent =
  | "asked"
  | "waits"
  | "granted"
  | "released"
  | "taken-back-gone"
  | "taken-back-lapsed"
  | "taken-back-revoked"
  | "overdue"
  | "ended-early"
  | "priority"
  | "priority-waits"
  | "passed-unclaimed"
  | "yielded"
  | "waiter-gone"
  | "skipped"
  | "skip-ended"
  | "reattached"
  | "stopped-leftovers"
  | "start-held"
  | "started-busy"
  | "outside"
  | "containers-removed";

export interface GateEventRow {
  labelled?: false;
  at: string;
  event: GateEvent;
  id: string;
  kind: GateKind;
  who: string;
  label: string;
  minutes?: number;
  behind?: string[];
  reason?: string;
  passed?: string[];
  expectedStart?: string;
  held?: {
    memory?: { free: number | null; limit: number; unavailable?: true };
    swap?: { usedGb: number | null; limitGb: number; unavailable?: true };
  };
  by?: string;
  runner?: string;
  actor?: string;
  install?: string;
  claimBy?: string;
  passes?: number;
  box?: string;
  to?: string;
  class?: string;
  machine?: string;
  hostWhy?: string;
  count?: number;
  images?: string[];
  checkout?: string;
  cmd?: string;
  signal?: "TERM" | "KILL";
  load?: number;
  limit?: number;
}
