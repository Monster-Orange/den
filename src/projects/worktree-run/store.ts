import fs from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { getStateDir } from "../../shared/paths.js";

export interface WorktreeRun {
  id: string;
  address: string;
  workspace: string;
  agent: string;
  dir: string;
  branch: string;
  command: string;
  startedAt: number;
  endsAt: number;
  mainRan: boolean;
  starting?: boolean;
}

const file = () => path.join(getStateDir(), "worktree-runs.json");

export function listRuns(): WorktreeRun[] {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), "utf-8")) as unknown;
    return Array.isArray(raw) ? (raw as WorktreeRun[]) : [];
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
}

function write(runs: WorktreeRun[]): void {
  writeFileAtomic(file(), JSON.stringify(runs), { mode: 0o600 });
}

export const runHolding = (address: string): WorktreeRun | undefined =>
  listRuns().find((r) => r.address === address);

export function saveRun(run: WorktreeRun): void {
  write([...listRuns().filter((r) => r.address !== run.address), run]);
}

export function dropRun(address: string): void {
  const runs = listRuns();
  const kept = runs.filter((r) => r.address !== address);
  if (kept.length !== runs.length) write(kept);
}
