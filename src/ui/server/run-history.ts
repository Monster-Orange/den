import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";

export interface RunEntry {
  id: string;
  pillar: string;
  env: string;
  repos: string[];
  startedAt: string;
  endedAt?: string;
  exitCode?: number;
}

type Line =
  | {
      t: "start";
      id: string;
      pillar: string;
      env: string;
      repos: string[];
      at: string;
    }
  | { t: "end"; id: string; at: string; exitCode: number };

export interface RunRepoSources {
  pillarSources(pillar: string): string[];
  suiteRepos(env: string, only: string[]): string[];
  perfModules(): Promise<string[]>;
  repoNames(): string[];
}

export async function reposOfRun(
  pillar: string,
  env: string,
  modules: string[],
  src: RunRepoSources,
): Promise<string[]> {
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
  try {
    if (["synthetic", "smoke", "journeys", "security"].includes(pillar))
      return uniq(src.pillarSources(pillar));
    if (pillar === "suites") return uniq(src.suiteRepos(env, modules));
    if (pillar === "performance") {
      const repos = new Set(src.repoNames());
      const chosen = modules.length ? modules : await src.perfModules();
      return uniq(
        chosen
          .filter((n) => n.includes("/"))
          .map((n) => n.split("/")[0])
          .filter((r) => repos.has(r)),
      );
    }
  } catch {
    /* empty */
  }
  return [];
}

export const MAX_LINES = 2000;
export const KEEP_LINES = 1000;

export function runHistoryFile(stateDir: string): string {
  return path.join(stateDir, "run-history.jsonl");
}

function append(stateDir: string, line: Line): void {
  const file = runHistoryFile(stateDir);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(line)}\n`, { mode: 0o600 });
    const text = fs.readFileSync(file, "utf-8");
    const lines = text.split("\n").filter(Boolean);
    if (lines.length > MAX_LINES) {
      writeFileAtomic(file, `${lines.slice(-KEEP_LINES).join("\n")}\n`, {
        mode: 0o600,
      });
    }
  } catch {
    /* empty */
  }
}

export function recordRunStart(
  stateDir: string,
  run: { id: string; pillar: string; env: string; repos: string[] },
  now = new Date(),
): void {
  append(stateDir, { t: "start", ...run, at: now.toISOString() });
}

export function recordRunEnd(
  stateDir: string,
  id: string,
  exitCode: number,
  now = new Date(),
): void {
  append(stateDir, { t: "end", id, at: now.toISOString(), exitCode });
}

export function readRuns(stateDir: string): RunEntry[] {
  let text = "";
  try {
    text = fs.readFileSync(runHistoryFile(stateDir), "utf-8");
  } catch {
    return [];
  }
  const byId = new Map<string, RunEntry>();
  for (const raw of text.split("\n")) {
    if (!raw) continue;
    let l: Partial<Line> & Record<string, unknown>;
    try {
      l = JSON.parse(raw) as typeof l;
    } catch {
      continue;
    }
    if (typeof l.id !== "string" || typeof l.at !== "string") continue;
    if (l.t === "start") {
      byId.set(l.id, {
        id: l.id,
        pillar: String(l.pillar ?? ""),
        env: String(l.env ?? ""),
        repos: Array.isArray(l.repos) ? l.repos.map(String) : [],
        startedAt: l.at,
      });
    } else if (l.t === "end") {
      const r = byId.get(l.id);
      if (r) {
        r.endedAt = l.at;
        r.exitCode = typeof l.exitCode === "number" ? l.exitCode : 1;
      }
    }
  }
  return [...byId.values()];
}

export function lastRunsByRepo(
  stateDir: string,
  live: ReadonlySet<string> = new Set(),
): Record<string, RunEntry & { running: boolean }> {
  const out: Record<string, RunEntry & { running: boolean }> = {};
  for (const r of readRuns(stateDir)) {
    const running = r.endedAt === undefined && live.has(r.id);
    if (r.endedAt === undefined && !running) continue;
    for (const repo of r.repos) {
      const cur = out[repo];
      if (!cur || cur.startedAt <= r.startedAt) out[repo] = { ...r, running };
    }
  }
  return out;
}
