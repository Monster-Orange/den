import fs from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { readStateJson } from "../shared/state-backup.js";

export const BOOTS_FILE = "web-boots.json";
const KEEP = 50;
const BASE_WAIT_S = 30;

export interface CrashLoopSettings {
  restarts: number;
  minutes: number;
  maxWaitSeconds: number;
}

export const CRASH_LOOP_DEFAULTS: CrashLoopSettings = {
  restarts: 5,
  minutes: 10,
  maxWaitSeconds: 300,
};

interface Boot {
  at: string;
  pid: number;
  clean?: boolean;
  stoppedAt?: string;
}

function num(
  web: Record<string, unknown> | undefined,
  key: string,
  dflt: number,
  min: number,
): number {
  const v = web?.[key];
  return typeof v === "number" && Number.isFinite(v) && v >= min ? v : dflt;
}

export function crashLoopSettings(web: unknown): CrashLoopSettings {
  const w =
    web && typeof web === "object" && !Array.isArray(web)
      ? (web as Record<string, unknown>)
      : undefined;
  return {
    restarts: num(w, "crash_loop_restarts", CRASH_LOOP_DEFAULTS.restarts, 1),
    minutes: num(w, "crash_loop_minutes", CRASH_LOOP_DEFAULTS.minutes, 1),
    maxWaitSeconds: num(
      w,
      "crash_loop_max_wait_seconds",
      CRASH_LOOP_DEFAULTS.maxWaitSeconds,
      0,
    ),
  };
}

function readBoots(stateDir: string): Boot[] {
  try {
    const r = readStateJson(stateDir, path.join(stateDir, BOOTS_FILE));
    if (!r.ok) return [];
    const v = r.value;
    return Array.isArray(v)
      ? (v as Boot[]).filter(
          (b) => b && typeof b.at === "string" && typeof b.pid === "number",
        )
      : [];
  } catch {
    return [];
  }
}

function writeBoots(file: string, boots: Boot[]): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeFileAtomic(file, `${JSON.stringify(boots.slice(-KEEP))}\n`, {
      mode: 0o600,
    });
  } catch {
    /* empty */
  }
}

export interface BootCheck {
  crashes: number;
  waitMs: number;
}

export function recordBoot(
  stateDir: string,
  s: CrashLoopSettings,
  now: number = Date.now(),
  pid: number = process.pid,
): BootCheck {
  const file = path.join(stateDir, BOOTS_FILE);
  const boots = readBoots(stateDir);
  const since = now - s.minutes * 60_000;
  const crashes = boots.filter(
    (b) => !b.clean && b.pid !== pid && Date.parse(b.at) >= since,
  ).length;
  boots.push({ at: new Date(now).toISOString(), pid });
  writeBoots(file, boots);
  if (crashes < s.restarts) return { crashes, waitMs: 0 };
  const extra = crashes - s.restarts;
  const waitS = Math.min(s.maxWaitSeconds, BASE_WAIT_S * 2 ** extra);
  return { crashes, waitMs: Math.max(0, waitS) * 1000 };
}

export function markCleanStop(
  stateDir: string,
  pid: number = process.pid,
): void {
  const file = path.join(stateDir, BOOTS_FILE);
  const boots = readBoots(stateDir);
  const mine = [...boots].reverse().find((b) => b.pid === pid && !b.clean);
  if (!mine) return;
  mine.clean = true;
  writeBoots(file, boots);
}

export function markStopped(
  stateDir: string,
  pid: number = process.pid,
  now: number = Date.now(),
): void {
  const file = path.join(stateDir, BOOTS_FILE);
  const boots = readBoots(stateDir);
  const mine = [...boots].reverse().find((b) => b.pid === pid);
  if (!mine || mine.stoppedAt) return;
  mine.stoppedAt = new Date(now).toISOString();
  writeBoots(file, boots);
}

export function webAwayMs(
  stateDir: string,
  pid: number = process.pid,
): number | null {
  const boots = readBoots(stateDir);
  const i = boots.map((b) => b.pid).lastIndexOf(pid);
  if (i < 1) return null;
  const prev = boots[i - 1]!;
  if (!prev.stoppedAt) return null;
  const ms = Date.parse(boots[i]!.at) - Date.parse(prev.stoppedAt);
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

export function runByServiceManager(
  env: NodeJS.ProcessEnv = process.env,
  ppid: number = process.ppid,
): boolean {
  if (env.DEN_CRASH_LOOP_GUARD === "1") return true;
  if (env.DEN_CRASH_LOOP_GUARD === "0") return false;
  return ppid === 1 || Boolean(env.INVOCATION_ID);
}
