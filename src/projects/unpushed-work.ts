import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

export interface BranchWork {
  branch: string;
  commits: number;
  pushed: boolean;
}

export interface RepoWork {
  repo: string;
  commits: number;
  files: number;
  stashes: number;
  worktrees: number;
  ignored: string[];
  unreadable: boolean;
  branches: BranchWork[];
}

export const IGNORED_LEFT_OUT = [
  "node_modules",
  ".venv",
  "__pycache__",
  ".next",
  ".turbo",
  ".cache",
  ".pytest_cache",
  "coverage",
  "dist",
  "build",
  "target",
];
export const IGNORED_NOT_SEARCHED = ["node_modules", ".venv"];
export const IGNORED_GUARDED = [
  /\.env/i,
  /\.pem$/i,
  /\.key$/i,
  /\.sqlite/i,
  /\.db$/i,
];
export const IGNORED_SHOWN = 5;
const WALK_LIMIT = 200_000;

export const UNPUSHED_CODE = "unpushed_work";
export const UNPUSHED_ERROR =
  "Tick the box to delete this work, or press Keep.";

export class UnpushedWorkError extends Error {
  readonly code = UNPUSHED_CODE;
  constructor(readonly work: RepoWork[]) {
    super(UNPUSHED_ERROR);
  }
}

const MAX_DEPTH = 8;
const SKIP = new Set(["node_modules"]);

function run(dir: string, args: string[]): string | null {
  const r = spawnSync("git", args, {
    cwd: dir,
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 30_000,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
  });
  return r.status === 0 && !r.error ? r.stdout : null;
}

const lines = (s: string): string[] => s.split("\n").filter(Boolean);

function walkGuarded(dir: string): string[] | null {
  const found: string[] = [];
  let seen = 0;
  const walk = (rel: string): boolean => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true });
    } catch {
      return false;
    }
    for (const e of entries) {
      if (++seen > WALK_LIMIT) return false;
      const sub = path.posix.join(rel, e.name);
      if (e.isDirectory()) {
        if (!walk(sub)) return false;
      } else if (IGNORED_GUARDED.some((re) => re.test(e.name))) found.push(sub);
    }
    return true;
  };
  return walk("") ? found.sort() : null;
}

export function ignoredWork(repoDir: string): string[] | null {
  const out = run(repoDir, [
    "ls-files",
    "--others",
    "--ignored",
    "--exclude-standard",
    "--directory",
  ]);
  if (out === null) return null;
  const names: string[] = [];
  for (const entry of lines(out)) {
    const folder = entry.endsWith("/");
    const trimmed = folder ? entry.slice(0, -1) : entry;
    const base = path.posix.basename(trimmed);
    if (!folder || !IGNORED_LEFT_OUT.includes(base)) {
      names.push(entry);
      continue;
    }
    if (IGNORED_NOT_SEARCHED.includes(base)) continue;
    const guarded = walkGuarded(path.join(repoDir, trimmed));
    if (guarded === null) return null;
    names.push(...guarded.map((f) => path.posix.join(trimmed, f)));
  }
  return names.sort();
}

function otherWorktrees(repoDir: string): string[] | null {
  const out = run(repoDir, ["worktree", "list", "--porcelain"]);
  if (out === null) return null;
  return out
    .split("\n\n")
    .slice(1)
    .filter((block) => block.trim() && !/^prunable/m.test(block))
    .map((block) => /^worktree (.+)$/m.exec(block)?.[1] ?? "")
    .filter((p) => p && fs.existsSync(p));
}

function worktreeHasWork(dir: string): boolean | null {
  const status = run(dir, ["status", "--porcelain", "--untracked-files=all"]);
  const ahead = run(dir, ["rev-list", "--count", "HEAD", "--not", "--remotes"]);
  const ignored = ignoredWork(dir);
  if (status === null || ahead === null || ignored === null) return null;
  return (
    lines(status).length > 0 || parseInt(ahead, 10) > 0 || ignored.length > 0
  );
}

export function unpushedWork(
  repoDir: string,
  label = path.basename(repoDir),
): RepoWork | null {
  const work: RepoWork = {
    repo: label,
    commits: 0,
    files: 0,
    stashes: 0,
    worktrees: 0,
    ignored: [],
    unreadable: false,
    branches: [],
  };
  const unreadable = (): RepoWork => ({ ...work, unreadable: true });
  if (run(repoDir, ["rev-parse", "--git-dir"]) === null) return unreadable();
  const remote = run(repoDir, [
    "for-each-ref",
    "--format=%(refname)",
    "refs/remotes",
  ]);
  if (remote === null) return unreadable();
  const onRemote = new Set(
    lines(remote).map((r) => r.replace(/^refs\/remotes\/[^/]+\//, "")),
  );
  const heads = run(repoDir, [
    "for-each-ref",
    "--format=%(refname)",
    "refs/heads",
  ]);
  if (heads === null) return unreadable();
  for (const ref of lines(heads)) {
    const n = run(repoDir, ["rev-list", "--count", ref, "--not", "--remotes"]);
    if (n === null) return unreadable();
    const commits = parseInt(n, 10);
    if (commits > 0) {
      const branch = ref.replace(/^refs\/heads\//, "");
      work.branches.push({ branch, commits, pushed: onRemote.has(branch) });
    }
  }
  const hasHead =
    run(repoDir, ["rev-parse", "--verify", "-q", "HEAD"]) !== null;
  const total = run(repoDir, [
    "rev-list",
    "--count",
    "--branches",
    ...(hasHead ? ["HEAD"] : []),
    "--not",
    "--remotes",
  ]);
  if (total === null) return unreadable();
  work.commits = parseInt(total, 10);
  const status = run(repoDir, [
    "status",
    "--porcelain",
    "--untracked-files=all",
  ]);
  if (status === null) return unreadable();
  work.files = lines(status).length;
  const stash = run(repoDir, ["stash", "list"]);
  if (stash === null) return unreadable();
  work.stashes = lines(stash).length;
  const ignored = ignoredWork(repoDir);
  if (ignored === null) return unreadable();
  work.ignored = ignored;
  const trees = otherWorktrees(repoDir);
  if (trees === null) return unreadable();
  for (const t of trees) {
    const has = worktreeHasWork(t);
    if (has === null) return unreadable();
    if (has) work.worktrees++;
  }
  return work.commits ||
    work.files ||
    work.stashes ||
    work.worktrees ||
    work.ignored.length
    ? work
    : null;
}

export interface Found {
  repos: string[];
  unreadable: string[];
}

export function reposUnder(dir: string, depth = 0): Found {
  const out: Found = { repos: [], unreadable: [] };
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    out.unreadable.push(dir);
    return out;
  }
  for (const e of entries) {
    if (!e.isDirectory() || SKIP.has(e.name) || e.name === ".git") continue;
    const sub = path.join(dir, e.name);
    if (fs.existsSync(path.join(sub, ".git"))) out.repos.push(sub);
    else if (depth + 1 < MAX_DEPTH) {
      const inner = reposUnder(sub, depth + 1);
      out.repos.push(...inner.repos);
      out.unreadable.push(...inner.unreadable);
    } else out.unreadable.push(sub);
  }
  out.repos.sort();
  return out;
}

const unreadableRow = (repo: string): RepoWork => ({
  repo,
  commits: 0,
  files: 0,
  stashes: 0,
  worktrees: 0,
  ignored: [],
  unreadable: true,
  branches: [],
});

export interface Scan {
  work: RepoWork[];
  fetchedAt: number | null;
}

export function unpushedScan(dir: string): Scan {
  if (!fs.existsSync(dir)) return { work: [], fetchedAt: null };
  const found = reposUnder(dir);
  const work: RepoWork[] = found.unreadable.map((p) =>
    unreadableRow(path.relative(dir, p) || path.basename(p)),
  );
  let oldest: number | null = null;
  for (const repo of found.repos) {
    const label = path.relative(dir, repo);
    const w = unpushedWork(repo, label);
    const at = lastFetched(repo);
    if (w) work.push(w);
    else if (at === null) work.push(unreadableRow(label));
    if (at !== null && (oldest === null || at < oldest)) oldest = at;
  }
  return { work, fetchedAt: oldest };
}

export function unpushedUnder(dir: string): RepoWork[] {
  return unpushedScan(dir).work;
}

export function lastFetched(repoDir: string): number | null {
  const common = run(repoDir, ["rev-parse", "--git-common-dir"]);
  if (common === null) return null;
  const gitDir = path.resolve(repoDir, common.trim());
  let fetched = 0;
  let pushed = 0;
  try {
    fetched = fs.statSync(path.join(gitDir, "FETCH_HEAD")).mtimeMs;
  } catch {
    fetched = 0;
  }
  const walk = (d: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else
        for (const line of fs.readFileSync(f, "utf-8").split("\n")) {
          const m = /> (\d+) [+-]\d{4}\t(.*)$/.exec(line);
          if (!m) continue;
          const at = Number(m[1]) * 1000;
          if (/^(clone|fetch|pull)/.test(m[2] ?? ""))
            fetched = Math.max(fetched, at);
          else if (/^update by push/.test(m[2] ?? ""))
            pushed = Math.max(pushed, at);
        }
    }
  };
  walk(path.join(gitDir, "logs", "refs", "remotes"));
  const at = fetched || pushed;
  return at > 0 ? at : null;
}

const plural = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;

export function describeWork(w: RepoWork): string {
  if (w.unreadable)
    return "Den couldn't check it, so it may hold unpushed work";
  const shown = w.ignored.slice(0, IGNORED_SHOWN).join(", ");
  const more = w.ignored.length - IGNORED_SHOWN;
  const parts = [
    w.commits ? `${plural(w.commits, "commit", "commits")} not pushed` : "",
    w.files ? `${plural(w.files, "file", "files")} not committed` : "",
    w.stashes ? plural(w.stashes, "stash", "stashes") : "",
    w.worktrees
      ? `${plural(w.worktrees, "linked worktree", "linked worktrees")} with unsaved work`
      : "",
    w.ignored.length
      ? `files git ignores: ${shown}${more > 0 ? ` and ${more} more` : ""}`
      : "",
  ].filter(Boolean);
  return parts.join(", ");
}
