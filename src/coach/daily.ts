import type { NotificationStore } from "../notifications/notifications.js";
import type { CoachReport } from "./breakdown.js";
import type { CoachPage } from "./page-shape.js";
import type { RunTracker } from "./run-state.js";
import type { CoachSettings } from "./settings.js";

export interface DailyDeps {
  stateDir: string;
  settings: () => CoachSettings;
  now: () => number;
  tracker: RunTracker;
  run: (progress: (done: number, total: number) => void) => Promise<CoachReport>;
  page: () => CoachPage;
  bell: () => Pick<NotificationStore, "add">;
}

export function nextRunAt(_now: number, _runAt: string): number {
  return 0;
}

export async function dailyTick(
  _d: DailyDeps,
): Promise<{ ran: boolean; noted: boolean }> {
  return { ran: false, noted: false };
}

export function startDailyCoach(
  _d: DailyDeps,
  _every?: (fn: () => void, ms: number) => () => void,
): () => void {
  return () => undefined;
}

export function noteAfterRun(_d: DailyDeps): boolean {
  return false;
}
