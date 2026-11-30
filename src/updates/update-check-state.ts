import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { readStateJson } from "../shared/state-backup.js";

export type UpdateTick =
  | { did: "current" }
  | { did: "skipped"; version?: string; why: string }
  | {
      did: "asked" | "updating";
      version: string;
      security?: boolean;
    }
  | {
      did: "waiting";
      version: string;
      why?: string;
      wait?: string;
    }
  | { did: "failed"; version: string; why: string };

export interface CheckState {
  everyMinutes: number;
  next: string | null;
  last?: { at: string } & UpdateTick;
}

export const updateCheckFile = (stateDir: string): string =>
  path.join(stateDir, "server-agent", "update", "check.json");

export function writeCheckState(stateDir: string, s: CheckState): void {
  const p = updateCheckFile(stateDir);
  fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 });
  writeFileAtomic(p, JSON.stringify(s) + "\n", { mode: 0o600 });
}

export function readCheckState(stateDir: string): CheckState | null {
  try {
    const r = readStateJson(stateDir, updateCheckFile(stateDir));
    if (!r.ok) return null;
    const s = (r.value ?? {}) as Partial<CheckState>;
    if (typeof s.everyMinutes !== "number") return null;
    return {
      everyMinutes: s.everyMinutes,
      next: typeof s.next === "string" ? s.next : null,
      ...(s.last && typeof s.last.at === "string" ? { last: s.last } : {}),
    };
  } catch {
    return null;
  }
}

export function firstCheckDelay(
  prev: CheckState | null,
  everyMs: number,
  now: number,
): number | null {
  if (!everyMs) return null;
  const next = prev?.next ? Date.parse(prev.next) : NaN;
  const last = prev?.last ? Date.parse(prev.last.at) : NaN;
  const due = Number.isFinite(next)
    ? next
    : Number.isFinite(last)
      ? last + everyMs
      : NaN;
  if (!Number.isFinite(due)) return everyMs;
  return Math.min(Math.max(due - now, 0), everyMs);
}

export function tickBegun(
  prev: CheckState | null,
  everyMinutes: number,
  everyMs: number,
  now: number,
): CheckState {
  return {
    everyMinutes,
    next: new Date(now + everyMs).toISOString(),
    ...(prev?.last ? { last: prev.last } : {}),
  };
}

export interface CheckTimers {
  once: (fn: () => void, ms: number) => void;
  every: (fn: () => void, ms: number) => void;
}

export function scheduleUpdateChecks(o: {
  every: number;
  prev: CheckState | null;
  now: number;
  tick: () => void;
  timers: CheckTimers;
}): { next: string | null } {
  const first = firstCheckDelay(o.prev, o.every, o.now);
  if (first === null) return { next: null };
  o.timers.once(() => {
    o.tick();
    o.timers.every(o.tick, o.every);
  }, first);
  return { next: new Date(o.now + first).toISOString() };
}

function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const z = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;
}

export function tickText(t: UpdateTick): string {
  switch (t.did) {
    case "current":
      return "on the newest version";
    case "skipped":
      return `skipped: ${t.why}`;
    case "asked":
      return `${t.version} is out, waiting for the person's Allow`;
    case "waiting":
      return t.why
        ? `${t.version} is out, waiting: ${t.why}`
        : `${t.version} is out, waiting for a quiet moment`;
    case "updating":
      return `updating to ${t.version}`;
    case "failed":
      return `couldn't update to ${t.version}: ${t.why}`;
  }
}

export function selfUpdateSummary(
  cfg: {
    selfUpdate: "ask" | "auto";
    selfUpdateFrom: "user" | "org" | "default";
    updateCheckMs: number;
  },
  check: CheckState | null,
  orgFile: string,
  now: number = Date.now(),
): { status: "ok" | "warn"; detail: string } {
  const from =
    cfg.selfUpdateFrom === "user"
      ? "set in config/local/user.yml"
      : cfg.selfUpdateFrom === "org"
        ? `from ${orgFile}, copied to config/local/user.yml at the next start`
        : "the default (nothing set in config/local/user.yml)";
  const head = `self_update: ${cfg.selfUpdate}, ${from}`;
  if (!cfg.updateCheckMs)
    return {
      status: "ok",
      detail: `${head}; new-version checks are off (server_agent.update_check_minutes: 0)`,
    };
  const mins = Math.round(cfg.updateCheckMs / 60_000);
  if (!check)
    return {
      status: "ok",
      detail: `${head}; no check yet: Den looks for a new version every ${mins} min while it runs`,
    };
  const last = check.last
    ? `last check ${when(check.last.at)}: ${tickText(check.last)}`
    : "no check yet";
  if (!check.next) return { status: "ok", detail: `${head}; ${last}` };
  const due = Date.parse(check.next);
  const late =
    Number.isFinite(due) && now - due > 2 * check.everyMinutes * 60_000;
  return late
    ? {
        status: "warn",
        detail: `${head}; ${last}; the next check was due ${when(check.next)} and hasn't run: is Den running?`,
      }
    : {
        status: "ok",
        detail: `${head}; ${last}; next check ${when(check.next)}`,
      };
}
