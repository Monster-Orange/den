import { COACH_NOTE_SUBJECT } from "../notifications/notifications.js";
import * as fs from "fs";
import * as path from "path";
import { writePrivate } from "../shared/agents/records.js";
import type { NotificationStore } from "../notifications/notifications.js";
import type { CoachReport } from "./breakdown.js";
import type { CoachPage } from "./page-shape.js";
import type { RunTracker } from "./run-state.js";
import type { CoachSettings } from "./settings.js";

export const DAILY_TICK_MS = 60_000;
export const COACH_PAGE_LINK = "/server-agent?tab=coach";
export const DEFAULT_RUN_AT = "06:00";

export interface DailyDeps {
  stateDir: string;
  settings: () => CoachSettings;
  now: () => number;
  tracker: RunTracker;
  run: (
    progress: (done: number, total: number) => void,
  ) => Promise<CoachReport>;
  page: () => CoachPage;
  bell: () => Pick<NotificationStore, "add">;
}

function at(day: Date, runAt: string): number {
  const [h, m] = runAt.split(":").map(Number);
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    h,
    m,
    0,
    0,
  ).getTime();
}

export function lastDue(now: number, runAt: string): number {
  const today = at(new Date(now), runAt);
  if (today <= now) return today;
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  return at(y, runAt);
}

export function nextRunAt(now: number, runAt: string): number {
  const today = at(new Date(now), runAt);
  if (today > now) return today;
  const t = new Date(now);
  t.setDate(t.getDate() + 1);
  return at(t, runAt);
}

const dailyFile = (stateDir: string) => path.join(stateDir, "coach-daily.json");

interface DailyState {
  ranFor?: number;
  started?: number;
  tries?: number;
  notedDay?: string;
}

function readState(stateDir: string): DailyState {
  try {
    const v = JSON.parse(
      fs.readFileSync(dailyFile(stateDir), "utf-8"),
    ) as DailyState;
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

function writeState(stateDir: string, patch: DailyState): void {
  writePrivate(
    dailyFile(stateDir),
    JSON.stringify({ ...readState(stateDir), ...patch }) + "\n",
  );
}

export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function noteAfterRun(d: DailyDeps): boolean {
  const now = d.now();
  if (readState(d.stateDir).notedDay === dayKey(now)) return false;
  const page = d.page();
  if (page.state === "off" || page.state === "failed") return false;
  const unseen = new Set(page.unseenWorth);
  if (!unseen.size) return false;
  const biggest = page.worth.find((f) => unseen.has(f.id));
  if (!biggest) return false;
  writeState(d.stateDir, { notedDay: dayKey(now) });
  d.bell().add({
    kind: "finished",
    subject: COACH_NOTE_SUBJECT,
    scope: "den/coach",
    text: `The Coach found ${unseen.size} worth doing, the biggest on ${biggest.agent}.`,
    msg: {
      key: "bell.m.coachWorth",
      vars: {
        count: unseen.size,
        id: biggest.id,
        agent: biggest.agent,
        kind: biggest.kind,
        ...(page.run.lastAt ? { ranAt: page.run.lastAt } : {}),
        ...(biggest.detail?.perDay === undefined
          ? {}
          : { n: biggest.detail.perDay }),
      },
    },
    link: COACH_PAGE_LINK,
  });
  return true;
}

export async function dailyTick(
  d: DailyDeps,
): Promise<{ ran: boolean; noted: boolean }> {
  const s = d.settings();
  if (!s.enabled) return { ran: false, noted: false };
  if (d.tracker.snapshot().running) return { ran: false, noted: false };
  const now = d.now();
  const runAt = s.run_at ?? DEFAULT_RUN_AT;
  const { ranFor: prior, started, tries = 0 } = readState(d.stateDir);
  const due = lastDue(now, runAt);
  if (
    prior === undefined &&
    started === undefined &&
    now - due >= DAILY_TICK_MS
  ) {
    writeState(d.stateDir, { ranFor: due });
    return { ran: false, noted: false };
  }
  if (prior !== undefined && prior >= due) return { ran: false, noted: false };
  const again = started === due ? tries : 0;
  if (again >= 2) return { ran: false, noted: false };
  writeState(d.stateDir, { started: due, tries: again + 1 });
  const out = await d.tracker.start(d.run, d.now);
  writeState(d.stateDir, { ranFor: due });
  return { ran: true, noted: out.ok ? noteAfterRun(d) : false };
}

export function startDailyCoach(
  d: DailyDeps,
  every: (fn: () => void, ms: number) => () => void = (fn, ms) => {
    const t = setInterval(fn, ms);
    t.unref();
    return () => clearInterval(t);
  },
): () => void {
  let busy = false;
  const tick = () => {
    if (busy) return;
    busy = true;
    dailyTick(d)
      .catch(() => undefined)
      .finally(() => {
        busy = false;
      });
  };
  tick();
  return every(tick, DAILY_TICK_MS);
}
