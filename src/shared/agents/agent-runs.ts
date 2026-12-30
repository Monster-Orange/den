import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../atomic-write.js";

export interface AgentRun {
  agent: string;
  cwd: string;
  startedAt: string;
  endedAt?: string;
}

export interface RunRecord {
  id: string;
  runtime: string;
  cwd: string;
  startedAt: string;
  stoppedAt?: string;
  endedAt?: string;
  interruptedAt?: string;
}

const KEPT_RUNTIMES: readonly string[] = ["codex"];

const runsDir = (stateDir: string) => path.join(stateDir, "agent-runs");
const runFile = (stateDir: string, agent: string, started: number) =>
  path.join(runsDir(stateDir), `${agent}@${started}.json`);

export function keepRun(stateDir: string, rec: RunRecord): void {
  const started = Date.parse(rec.startedAt);
  if (!KEPT_RUNTIMES.includes(rec.runtime) || !Number.isFinite(started)) return;
  const endedAt = rec.stoppedAt ?? rec.endedAt ?? rec.interruptedAt;
  const run: AgentRun = {
    agent: rec.id,
    cwd: rec.cwd,
    startedAt: rec.startedAt,
    ...(endedAt ? { endedAt } : {}),
  };
  fs.mkdirSync(runsDir(stateDir), { recursive: true, mode: 0o700 });
  writeFileAtomic(
    runFile(stateDir, rec.id, started),
    JSON.stringify(run) + "\n",
    { mode: 0o600 },
  );
}

export function closeRun(stateDir: string, rec: RunRecord): void {
  const stoppedAt =
    rec.stoppedAt ??
    rec.endedAt ??
    rec.interruptedAt ??
    new Date().toISOString();
  keepRun(stateDir, { ...rec, stoppedAt });
}

export function runEnd(run: AgentRun, runs: readonly AgentRun[]): number {
  if (run.endedAt) return Date.parse(run.endedAt);
  const started = Date.parse(run.startedAt);
  const later = runs
    .filter((r) => r.agent === run.agent)
    .map((r) => Date.parse(r.startedAt))
    .filter((t) => t > started);
  return later.length ? Math.min(...later) : Infinity;
}

const ends = (run: AgentRun, runs: readonly AgentRun[], by: number) => {
  const end = runEnd(run, runs);
  return Number.isFinite(end) && end <= by;
};

export function dropRuns(stateDir: string, kept: readonly RunRecord[]): void {
  const oldest = Math.min(
    ...kept
      .filter((r) => KEPT_RUNTIMES.includes(r.runtime))
      .map((r) => Date.parse(r.startedAt)),
  );
  const runs = listRuns(stateDir);
  for (const run of runs.filter((r) => ends(r, runs, oldest)))
    fs.rmSync(runFile(stateDir, run.agent, Date.parse(run.startedAt)), {
      force: true,
    });
}

export function listRuns(stateDir: string): AgentRun[] {
  let names: string[];
  try {
    names = fs.readdirSync(runsDir(stateDir));
  } catch {
    return [];
  }
  return names.flatMap((n) => {
    if (!n.endsWith(".json")) return [];
    try {
      const raw = fs.readFileSync(path.join(runsDir(stateDir), n), "utf-8");
      return [JSON.parse(raw) as AgentRun];
    } catch {
      return [];
    }
  });
}
