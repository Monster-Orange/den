import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { SWAP_FLAGS } from "./swap-pressure.js";

export const LOCK_BUSY_CODE = "gate_lock_busy";
const STALE_MS = 30_000;
const STEP_MS = 25;
const STEP_MAX_MS = 500;
const SHOWN_MS = 24 * 60 * 60_000;
const KEPT = 50;

export const GATE_PAIRS = [
  ...SWAP_FLAGS,
  ["--lock-wait-seconds", "lock_wait_seconds"],
] as const;

export function takeLock(
  lock: string,
  waitMs: number,
  holderGone: (lock: string) => boolean,
): boolean {
  const until = Date.now() + waitMs;
  let step = STEP_MS;
  for (;;) {
    try {
      fs.mkdirSync(lock);
      try {
        fs.writeFileSync(path.join(lock, "pid"), String(process.pid));
      } catch (e) {
        void e;
      }
      return true;
    } catch (e) {
      if ((e as { code?: string }).code !== "EEXIST") throw e;
    }
    try {
      if (
        Date.now() - fs.statSync(lock).mtimeMs > STALE_MS ||
        holderGone(lock)
      ) {
        fs.rmSync(lock, { recursive: true, force: true });
        continue;
      }
    } catch (e) {
      void e;
    }
    const left = until - Date.now();
    if (left <= 0) return false;
    const nap = Math.min(step, left);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, nap);
    step = Math.min(step * 2, STEP_MAX_MS);
  }
}

const file = (dir: string) => path.join(dir, "lock-give-ups.jsonl");

function giveUps(dir: string, now: number): number[] {
  let text = "";
  try {
    text = fs.readFileSync(file(dir), "utf-8");
  } catch {
    return [];
  }
  return text
    .split("\n")
    .map(Number)
    .filter((at) => at > 0 && now - at <= SHOWN_MS)
    .slice(-KEPT);
}

export function noteLockGiveUp(dir: string, now: number): void {
  const kept = [...giveUps(dir, now), now].slice(-KEPT);
  try {
    writeFileAtomic(file(dir), kept.join("\n") + "\n");
  } catch (e) {
    void e;
  }
}

export function lockGiveUps(dir: string, now: number) {
  const seen = giveUps(dir, now);
  const last = seen.at(-1);
  return last === undefined
    ? undefined
    : {
        code: LOCK_BUSY_CODE,
        count: seen.length,
        lastAt: new Date(last).toISOString(),
      };
}

export function lockGiveUpLines(dir: string, now = Date.now()): string[] {
  const g = lockGiveUps(dir, now);
  return g
    ? [
        `! gate lock: ${g.count} wait(s) ran past lock_wait_seconds in the last day (${g.code}), last at ${g.lastAt}`,
      ]
    : [];
}

export function skipBusy(fn: () => void, store?: { patient: boolean }) {
  return () => {
    const was = store?.patient;
    if (store) store.patient = false;
    try {
      fn();
    } catch (e) {
      if ((e as Error).name !== "GateLockBusy") throw e;
    } finally {
      if (store) store.patient = was!;
    }
  };
}

export function patientRun<S extends { patient: boolean }>(d: {
  store: S;
  every: (ms: number, fn: () => void) => () => void;
}): S {
  const every = d.every;
  d.every = (ms, fn) => every(ms, skipBusy(fn, d.store));
  return Object.assign(d.store, { patient: true });
}
