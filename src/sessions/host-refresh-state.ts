import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { readStateJson } from "../shared/state-backup.js";

export type HostRefreshPhase =
  | "waiting"
  | "held"
  | "restarted"
  | "failed"
  | "kept"
  | "current"
  | "none";

export interface HostRefreshState {
  state: HostRefreshPhase;
  startedAt: string;
  waitSeconds: number;
  pid: number;
  endedAt?: string;
  why?: string;
  by?: "start" | "held";
  jobs?: { agent: string; minutes: number }[];
}

export const hostRefreshFile = (stateDir: string): string =>
  path.join(stateDir, "host-refresh.json");

export function writeHostRefreshState(
  stateDir: string,
  s: HostRefreshState,
): void {
  const file = hostRefreshFile(stateDir);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileAtomic(file, JSON.stringify(s) + "\n", { mode: 0o600 });
  } catch {
    /* empty */
  }
}

const PHASES: readonly string[] = [
  "waiting",
  "restarted",
  "failed",
  "kept",
  "current",
  "none",
];

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function readHostRefreshState(
  stateDir: string,
  alive: (pid: number) => boolean = pidAlive,
): HostRefreshState | null {
  let v: Partial<HostRefreshState>;
  try {
    const r = readStateJson(stateDir, hostRefreshFile(stateDir));
    if (!r.ok) return null;
    v = r.value as Partial<HostRefreshState>;
  } catch {
    return null;
  }
  if (
    !v ||
    typeof v.state !== "string" ||
    !PHASES.includes(v.state) ||
    typeof v.startedAt !== "string" ||
    Number.isNaN(Date.parse(v.startedAt)) ||
    typeof v.waitSeconds !== "number" ||
    typeof v.pid !== "number"
  )
    return null;
  if (v.state === "waiting" && !alive(v.pid)) return null;
  const out = { ...v } as HostRefreshState;
  delete out.jobs;
  const jobs = Array.isArray(v.jobs)
    ? v.jobs.filter(
        (j): j is { agent: string; minutes: number } =>
          !!j &&
          typeof j.agent === "string" &&
          j.agent.length > 0 &&
          j.agent.length <= 64 &&
          typeof j.minutes === "number" &&
          Number.isFinite(j.minutes) &&
          j.minutes >= 0,
      )
    : [];
  return jobs.length
    ? {
        ...out,
        jobs: jobs.map((j) => ({ agent: j.agent, minutes: j.minutes })),
      }
    : out;
}

export const HOST_RESTART_ACTION = "host_restart";
export const HOST_RESTART_TITLE =
  "Restart the terminal host when agents are idle";
