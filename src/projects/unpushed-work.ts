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
  unreadable: boolean;
  branches: BranchWork[];
}

export const UNPUSHED_CODE = "unpushed_work";
export const UNPUSHED_ERROR =
  "Tick the box to delete this work, or press Keep.";

export class UnpushedWorkError extends Error {
  readonly code = UNPUSHED_CODE;
  constructor(readonly work: RepoWork[]) {
    super(UNPUSHED_ERROR);
  }
}

const MAX_DEPTH = 3;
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

export function unpushedWork(
  repoDir: string,
  label = path.basename(repoDir),
): RepoWork | null {
  const work: RepoWork = {
    repo: label,
    commits: 0,
    files: 0,
    stashes: 0,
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
  return work.commits || work.files || work.stashes ? work : null;
}

export function reposUnder(dir: string, depth = 0): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const e of entries) {
    if (!e.isDirectory() || SKIP.has(e.name) || e.name === ".git") continue;
    const sub = path.join(dir, e.name);
    if (fs.existsSync(path.join(sub, ".git"))) out.push(sub);
    else if (depth + 1 < MAX_DEPTH) out.push(...reposUnder(sub, depth + 1));
  }
  return out.sort();
}

export function unpushedUnder(dir: string): RepoWork[] {
  if (!fs.existsSync(dir)) return [];
  const out: RepoWork[] = [];
  for (const repo of reposUnder(dir)) {
    const w = unpushedWork(repo, path.relative(dir, repo));
    if (w) out.push(w);
  }
  return out;
}

const plural = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;

export function describeWork(w: RepoWork): string {
  if (w.unreadable)
    return "Den couldn't check it, so it may hold unpushed work";
  const parts = [
    w.commits ? `${plural(w.commits, "commit", "commits")} not pushed` : "",
    w.files ? `${plural(w.files, "file", "files")} not committed` : "",
    w.stashes ? plural(w.stashes, "stash", "stashes") : "",
  ].filter(Boolean);
  return parts.join(", ");
}
