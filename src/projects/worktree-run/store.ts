import fs from "node:fs";
import path from "node:path";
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
  const to = file();
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const next = `${to}.${process.pid}.tmp`;
  fs.writeFileSync(next, JSON.stringify(runs), { mode: 0o600 });
  fs.renameSync(next, to);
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
