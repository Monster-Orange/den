import * as fs from "fs";
import * as path from "path";
import type { ClauseRecord } from "./imports.js";
import type { ModuleRun, RunResult } from "./run.js";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { readStateJson } from "../../shared/state-backup.js";

export interface RunActor {
  kind: "agent" | "person" | "den" | "runner";
  name?: string;
}

export interface ModuleRecord extends ModuleRun {
  tail?: string[];
  clauses?: ClauseRecord[];
}

export interface RunRecord {
  runId: string;
  project: string;
  env: string;
  scope: string;
  verdict: RunResult["verdict"];
  exitCode: number;
  reason?: RunResult["reason"];
  startedAt: string;
  endedAt: string;
  startedBy?: RunActor;
  allowedBy?: RunActor;
  source?: "import";
  trigger?: "schedule";
  schedule?: string;
  commit?: string | null;
  modules: ModuleRecord[];
}

const PROJECT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const RUN_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

function runsDir(stateDir: string, project: string): string {
  if (!PROJECT_RE.test(project))
    throw new Error(`"${project}" is not a project's name`);
  return path.join(stateDir, "verify", project, "runs");
}

function pointersFile(stateDir: string, project: string): string {
  return path.join(path.dirname(runsDir(stateDir, project)), "imports.json");
}

function readPointers(
  stateDir: string,
  project: string,
): Record<string, string> {
  try {
    const r = readStateJson(stateDir, pointersFile(stateDir, project));
    const v: unknown = r.ok ? r.value : null;
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

function writePointers(
  stateDir: string,
  project: string,
  all: Record<string, string>,
): void {
  const file = pointersFile(stateDir, project);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeFileAtomic(file, JSON.stringify(all, null, 2) + "\n");
}

export function writeRunRecord(stateDir: string, rec: RunRecord): void {
  if (!RUN_RE.test(rec.runId))
    throw new Error(`"${rec.runId}" is not a run's id`);
  const dir = path.join(runsDir(stateDir, rec.project), rec.runId);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "run.json");
  writeFileAtomic(file, JSON.stringify(rec, null, 2) + "\n");
  if (rec.source !== "import") return;
  const ptr = readPointers(stateDir, rec.project);
  const cur = ptr[rec.env];
  const was =
    cur && cur !== rec.runId ? readRunRecord(stateDir, rec.project, cur) : null;
  if (!was || rec.endedAt >= was.endedAt) {
    ptr[rec.env] = rec.runId;
    writePointers(stateDir, rec.project, ptr);
  }
}

export function readRunRecord(
  stateDir: string,
  project: string,
  runId: string,
): RunRecord | null {
  if (!RUN_RE.test(runId)) return null;
  try {
    const r = readStateJson(
      stateDir,
      path.join(runsDir(stateDir, project), runId, "run.json"),
    );
    const v: unknown = r.ok ? r.value : null;
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as RunRecord)
      : null;
  } catch {
    return null;
  }
}

export function removeRunRecord(
  stateDir: string,
  project: string,
  runId: string,
): boolean {
  if (!RUN_RE.test(runId)) return false;
  const dir = path.join(runsDir(stateDir, project), runId);
  if (!fs.existsSync(path.join(dir, "run.json"))) return false;
  const rec = readRunRecord(stateDir, project, runId);
  fs.rmSync(dir, { recursive: true, force: true });
  const ptr = readPointers(stateDir, project);
  if (rec?.source === "import" && ptr[rec.env] === runId) {
    const next = listRunRecords(
      stateDir,
      project,
      Number.MAX_SAFE_INTEGER,
    ).find((r) => r.env === rec.env && r.source === "import");
    if (next) ptr[rec.env] = next.runId;
    else delete ptr[rec.env];
    writePointers(stateDir, project, ptr);
  }
  return true;
}

export function recentRuns(
  stateDir: string,
  project: string,
  limit: number,
  imported: readonly string[],
): { runs: RunRecord[]; read: number } {
  const dir = runsDir(stateDir, project);
  let ids: string[];
  try {
    ids = fs.readdirSync(dir);
  } catch {
    return { runs: [], read: 0 };
  }
  const byTime = ids
    .map((id) => {
      try {
        return { id, at: fs.statSync(path.join(dir, id, "run.json")).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter((x): x is { id: string; at: number } => x !== null)
    .sort((a, b) => b.at - a.at);
  const top: RunRecord[] = [];
  let read = 0;
  for (const { id } of byTime) {
    if (top.length >= limit) break;
    const rec = readRunRecord(stateDir, project, id);
    read++;
    if (rec) top.push(rec);
  }
  top.sort((a, b) => b.endedAt.localeCompare(a.endedAt));
  const ptr = readPointers(stateDir, project);
  for (const env of imported) {
    const id = ptr[env];
    if (!id || top.some((r) => r.runId === id)) continue;
    const rec = readRunRecord(stateDir, project, id);
    read++;
    if (rec) top.push(rec);
  }
  return { runs: top, read };
}

export function listRunRecords(
  stateDir: string,
  project: string,
  limit = 50,
): RunRecord[] {
  let ids: string[];
  try {
    ids = fs.readdirSync(runsDir(stateDir, project));
  } catch {
    return [];
  }
  return ids
    .map((id) => readRunRecord(stateDir, project, id))
    .filter((r): r is RunRecord => r !== null)
    .sort((a, b) => b.endedAt.localeCompare(a.endedAt))
    .slice(0, Math.max(0, limit));
}
