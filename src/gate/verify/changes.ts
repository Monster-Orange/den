import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { readStateJson } from "../../shared/state-backup.js";

export type ResultState = "passed" | "failed" | "error" | "blocked" | "notrun";

export interface LatestResult {
  commit: string | null;
  state: ResultState;
  at: string;
  runId?: string;
}

export type LatestByEnv = Record<string, Record<string, LatestResult>>;

const PROJECT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

function latestFile(stateDir: string, project: string): string {
  if (!PROJECT_RE.test(project))
    throw new Error(`"${project}" is not a project's name`);
  return path.join(stateDir, "verify", project, "latest.json");
}

export function readLatest(stateDir: string, project: string): LatestByEnv {
  try {
    const r = readStateJson(stateDir, latestFile(stateDir, project));
    const v: unknown = r.ok ? r.value : null;
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as LatestByEnv)
      : {};
  } catch {
    return {};
  }
}

export function writeLatest(
  stateDir: string,
  project: string,
  env: string,
  results: Record<string, LatestResult>,
): void {
  const file = latestFile(stateDir, project);
  const all = readLatest(stateDir, project);
  all[env] = { ...(all[env] ?? {}), ...results };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeFileAtomic(file, JSON.stringify(all, null, 2) + "\n");
}

export interface GitProbe {
  head(repoPath: string): string | null;
  changedSince(repoPath: string, commit: string): string[] | null;
}

function git(repoPath: string, args: string[]): string {
  return execFileSync("git", ["-C", repoPath, ...args], {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "ignore"],
  });
}

export const realGit: GitProbe = {
  head(repoPath) {
    try {
      return git(repoPath, ["rev-parse", "HEAD"]).trim() || null;
    } catch {
      return null;
    }
  },
  changedSince(repoPath, commit) {
    try {
      return git(repoPath, ["diff", "--name-only", commit, "--"])
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
    } catch {
      return null;
    }
  },
};

export function globRegExp(glob: string): RegExp {
  let g = glob.replace(/^\.\//, "");
  if (!/[*?[]/.test(g)) g = g.replace(/\/$/, "") + "{,/**}";
  let re = "";
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (g.startsWith("{,/**}", i)) {
      re += "(?:/.*)?";
      i += 5;
    } else if (g.startsWith("**/", i)) {
      re += "(?:.*/)?";
      i += 2;
    } else if (g.startsWith("**", i)) {
      re += ".*";
      i += 1;
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

export type ChangeState = "changed" | "never" | "unchanged";

export function moduleChanges(
  modules: readonly {
    id: string;
    repoPath: string;
    watch?: string[];
  }[],
  latest: Record<string, LatestResult>,
  probe: GitProbe = realGit,
): Record<string, ChangeState> {
  const seen = new Map<string, string[] | null>();
  const filesSince = (repoPath: string, commit: string) => {
    const k = `${repoPath}\0${commit}`;
    if (!seen.has(k)) seen.set(k, probe.changedSince(repoPath, commit));
    return seen.get(k) ?? null;
  };
  const out: Record<string, ChangeState> = {};
  for (const m of modules) {
    const rec = latest[m.id];
    if (!rec) {
      out[m.id] = "never";
      continue;
    }
    const files = rec.commit ? filesSince(m.repoPath, rec.commit) : null;
    if (files === null) {
      out[m.id] = "changed";
      continue;
    }
    const res = m.watch?.map(globRegExp);
    const hit = res
      ? files.some((f) => res.some((r) => r.test(f)))
      : files.length > 0;
    out[m.id] = hit ? "changed" : "unchanged";
  }
  return out;
}
