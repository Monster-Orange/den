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
    path.join(runsDir(stateDir), `${rec.id}@${started}.json`),
    JSON.stringify(run) + "\n",
    { mode: 0o600 },
  );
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
