import type { CoachReport } from "./breakdown.js";
import type { CoachFinding } from "./findings.js";
import type { Improved } from "./improved.js";
import type { CoachPage, CoachCost } from "./page-shape.js";
import type { RunSnapshot } from "./run-state.js";
import type { CoachSettings } from "./settings.js";

export interface PageInput {
  settings: CoachSettings;
  report: CoachReport | null;
  open: readonly CoachFinding[];
  improved: Record<string, Improved>;
  run: RunSnapshot;
  seen: readonly string[];
  nextAt: number | null;
}

export function costOf(_f: Pick<CoachFinding, "kind" | "evidence">, _days: number): CoachCost {
  return { count: 0, unit: "stops" };
}

export function buildCoachPage(_i: PageInput): CoachPage {
  return {
    ok: true,
    state: "idle",
    run: { lastAt: null, nextAt: null, progress: null, failed: null },
    worth: [],
    also: [],
    earlier: [],
    unseenWorth: [],
  };
}
