import { spawn } from "child_process";
import { createHash } from "crypto";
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
  loose: string[];
  unreadable: boolean;
  branches: BranchWork[];
  key: string;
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

const GIT_TIMEOUT_MS = 30_000;

function run(dir: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn("git", ["-c", "core.quotePath=false", ...args], {
      cwd: dir,
      stdio: ["ignore", "pipe", "ignore"],
      env: {
        ...process.env,
        GIT_OPTIONAL_LOCKS: "0",
        GIT_TERMINAL_PROMPT: "0",
      },
    });
    const out: Buffer[] = [];
    const timer = setTimeout(() => child.kill("SIGKILL"), GIT_TIMEOUT_MS);
    child.stdout.on("data", (c: Buffer) => out.push(c));
    child.on("error", () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0 ? Buffer.concat(out).toString("utf-8") : null);
    });
  });
}

const lines = (s: string): string[] => s.split("\n").filter(Boolean);

async function walkGuarded(dir: string): Promise<string[] | null> {
  const found: string[] = [];
  let seen = 0;
  const walk = async (rel: string): Promise<boolean> => {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(path.join(dir, rel), {
        withFileTypes: true,
      });
    } catch {
      return false;
    }
    for (const e of entries) {
      if (++seen > WALK_LIMIT) return false;
      const sub = path.posix.join(rel, e.name);
      if (e.isDirectory()) {
        if (fs.existsSync(path.join(dir, sub, ".git"))) found.push(`${sub}/`);
        else if (!(await walk(sub))) return false;
      } else if (IGNORED_GUARDED.some((re) => re.test(e.name))) found.push(sub);
    }
    return true;
  };
  return (await walk("")) ? found.sort() : null;
}

export async function ignoredWork(repoDir: string): Promise<string[] | null> {
  const out = await run(repoDir, [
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
    const guarded = await walkGuarded(path.join(repoDir, trimmed));
    if (guarded === null) return null;
    names.push(...guarded.map((f) => path.posix.join(trimmed, f)));
  }
  return names.sort();
}

async function otherWorktrees(repoDir: string): Promise<string[] | null> {
  const out = await run(repoDir, ["worktree", "list", "--porcelain"]);
  if (out === null) return null;
  const paths = out
    .split("\n\n")
    .slice(1)
    .filter((block) => block.trim() && !/^prunable/m.test(block))
    .map((block) => /^worktree (.+)$/m.exec(block)?.[1] ?? "")
    .filter(Boolean);
  return paths.every((p) => fs.existsSync(p)) ? paths : null;
}

const NUL = "\0";
const HASH_CHUNK = 500;

async function unwatchedEdits(dir: string): Promise<string[] | null> {
  const flagged = await run(dir, ["ls-files", "-v", "-z"]);
  if (flagged === null) return null;
  const paths = flagged
    .split(NUL)
    .filter((e) => /^[a-zS] /.test(e))
    .map((e) => e.slice(2))
    .filter((p) => {
      try {
        return fs.lstatSync(path.join(dir, p)).isFile();
      } catch {
        return false;
      }
    });
  const edited: string[] = [];
  for (let i = 0; i < paths.length; i += HASH_CHUNK) {
    const chunk = paths.slice(i, i + HASH_CHUNK);
    const staged = await run(dir, [
      "--literal-pathspecs",
      "ls-files",
      "-s",
      "-z",
      "--",
      ...chunk,
    ]);
    const onDisk = await run(dir, ["hash-object", "--", ...chunk]);
    if (staged === null || onDisk === null) return null;
    const blob = new Map(
      staged
        .split(NUL)
        .filter(Boolean)
        .map((e) => [e.slice(e.indexOf("\t") + 1), e.split(" ")[1]]),
    );
    const hashes = lines(onDisk);
    chunk.forEach((p, n) => {
      if (blob.get(p) !== hashes[n]) edited.push(p);
    });
  }
  return edited;
}

async function worktreeState(dir: string): Promise<string | null> {
  const status = await run(dir, [
    "status",
    "--porcelain",
    "--untracked-files=all",
  ]);
  const head = await run(dir, ["rev-parse", "HEAD"]);
  const ahead = await run(dir, [
    "rev-list",
    "--count",
    "HEAD",
    "--not",
    "--remotes",
  ]);
  const ignored = await ignoredWork(dir);
  const edits = await unwatchedEdits(dir);
  if (status === null || ahead === null || ignored === null || edits === null)
    return null;
  const has =
    lines(status).length ||
    parseInt(ahead, 10) ||
    ignored.length ||
    edits.length;
  return has ? JSON.stringify([dir, head, status, ignored, edits]) : "";
}

function row(repo: string, over: Partial<RepoWork> = {}): RepoWork {
  const work: RepoWork = {
    repo,
    commits: 0,
    files: 0,
    stashes: 0,
    worktrees: 0,
    ignored: [],
    loose: [],
    unreadable: false,
    branches: [],
    key: "",
    ...over,
  };
  return { ...work, key: work.key || keyOf(work) };
}

const keyOf = (...parts: unknown[]): string =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);

export const unreadableRow = (repo: string): RepoWork =>
  row(repo, { unreadable: true });

export async function unpushedWork(
  repoDir: string,
  label = path.basename(repoDir),
): Promise<RepoWork | null> {
  const unreadable = (): RepoWork => unreadableRow(label);
  if ((await run(repoDir, ["rev-parse", "--git-dir"])) === null)
    return unreadable();
  const remote = await run(repoDir, [
    "for-each-ref",
    "--format=%(refname)",
    "refs/remotes",
  ]);
  if (remote === null) return unreadable();
  const onRemote = new Set(
    lines(remote).map((r) => r.replace(/^refs\/remotes\/[^/]+\//, "")),
  );
  const heads = await run(repoDir, [
    "for-each-ref",
    "--format=%(refname)",
    "refs/heads",
  ]);
  if (heads === null) return unreadable();
  const branches: BranchWork[] = [];
  for (const ref of lines(heads)) {
    const n = await run(repoDir, [
      "rev-list",
      "--count",
      ref,
      "--not",
      "--remotes",
    ]);
    if (n === null) return unreadable();
    const commits = parseInt(n, 10);
    if (commits > 0) {
      const branch = ref.replace(/^refs\/heads\//, "");
      branches.push({ branch, commits, pushed: onRemote.has(branch) });
    }
  }
  const hasHead =
    (await run(repoDir, ["rev-parse", "--verify", "-q", "HEAD"])) !== null;
  const total = await run(repoDir, [
    "rev-list",
    "--count",
    "--branches",
    "--tags",
    ...(hasHead ? ["HEAD"] : []),
    "--not",
    "--remotes",
  ]);
  if (total === null) return unreadable();
  const commits = parseInt(total, 10);
  const status = await run(repoDir, [
    "status",
    "--porcelain",
    "--untracked-files=all",
  ]);
  if (status === null) return unreadable();
  const edits = await unwatchedEdits(repoDir);
  if (edits === null) return unreadable();
  const files = lines(status).length + edits.length;
  const stash = await run(repoDir, ["stash", "list", "--format=%H"]);
  if (stash === null) return unreadable();
  const stashes = lines(stash).length;
  const ignored = await ignoredWork(repoDir);
  if (ignored === null) return unreadable();
  const trees = await otherWorktrees(repoDir);
  if (trees === null) return unreadable();
  const treeStates: string[] = [];
  for (const t of trees) {
    const state = await worktreeState(t);
    if (state === null) return unreadable();
    if (state) treeStates.push(state);
  }
  if (!(commits || files || stashes || treeStates.length || ignored.length))
    return null;
  const work = row(label, {
    commits,
    files,
    stashes,
    worktrees: treeStates.length,
    ignored,
    branches,
  });
  const refs = await run(repoDir, [
    "for-each-ref",
    "--format=%(refname) %(objectname)",
    "refs/heads",
    "refs/tags",
  ]);
  return {
    ...work,
    key: keyOf(work, refs, status, stash, edits, treeStates),
  };
}

async function submodulePaths(repoDir: string): Promise<string[] | null> {
  const out = await run(repoDir, ["ls-files", "-s", "-z"]);
  if (out === null) return null;
  return out
    .split(NUL)
    .filter((e) => e.startsWith("160000 "))
    .map((e) => e.slice(e.indexOf("\t") + 1));
}

async function submoduleRows(
  repoDir: string,
  label: string,
  depth = 0,
): Promise<RepoWork[]> {
  const subs = await submodulePaths(repoDir);
  if (subs === null || depth >= MAX_DEPTH) return [unreadableRow(label)];
  const rows: RepoWork[] = [];
  for (const sub of subs) {
    const dir = path.join(repoDir, sub);
    if (!fs.existsSync(path.join(dir, ".git"))) continue;
    const name = path.join(label, sub);
    const own = await unpushedWork(dir, name);
    if (own) rows.push(own);
    rows.push(...(await submoduleRows(dir, name, depth + 1)));
  }
  return rows;
}

export async function repoScan(
  repoDir: string,
  label: string,
): Promise<{ work: RepoWork[]; fetchedAt: number | null }> {
  const own = await unpushedWork(repoDir, label);
  const fetchedAt = await lastFetched(repoDir);
  const work = own ? [own] : fetchedAt === null ? [unreadableRow(label)] : [];
  if (!own?.unreadable) work.push(...(await submoduleRows(repoDir, label)));
  return { work, fetchedAt };
}

export interface Found {
  repos: string[];
  bare: string[];
  unreadable: string[];
  loose: string[];
}

function looksBare(dir: string): boolean {
  return ["HEAD", "objects", "refs"].every((n) =>
    fs.existsSync(path.join(dir, n)),
  );
}

function generatedByDen(dir: string, name: string): boolean {
  if (name === ".DS_Store") return true;
  if (name !== `${path.basename(dir)}.code-workspace`) return false;
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, name), "utf-8"));
    return Object.keys(parsed).join() === "folders";
  } catch {
    return false;
  }
}

export function reposUnder(dir: string, depth = 0): Found {
  const out: Found = { repos: [], bare: [], unreadable: [], loose: [] };
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    out.unreadable.push(dir);
    return out;
  }
  for (const e of entries) {
    if (e.isSymbolicLink() || SKIP.has(e.name) || e.name === ".git") continue;
    if (!e.isDirectory()) {
      if (depth > 0 || !generatedByDen(dir, e.name)) out.loose.push(e.name);
      continue;
    }
    const sub = path.join(dir, e.name);
    if (fs.existsSync(path.join(sub, ".git"))) out.repos.push(sub);
    else if (looksBare(sub)) out.bare.push(sub);
    else if (depth + 1 < MAX_DEPTH) {
      const inner = reposUnder(sub, depth + 1);
      out.repos.push(...inner.repos);
      out.bare.push(...inner.bare);
      out.unreadable.push(...inner.unreadable);
      if (inner.repos.length || inner.bare.length || inner.unreadable.length)
        out.loose.push(...inner.loose.map((f) => `${e.name}/${f}`));
      else if (inner.loose.length) out.loose.push(`${e.name}/`);
    } else out.unreadable.push(sub);
  }
  out.repos.sort();
  out.loose.sort();
  return out;
}

async function bareWork(dir: string, label: string): Promise<RepoWork | null> {
  const remotes = await run(dir, ["remote"]);
  if (remotes === null || lines(remotes).length > 0)
    return unreadableRow(label);
  const heads = await run(dir, [
    "for-each-ref",
    "--format=%(refname)",
    "refs/heads",
  ]);
  const total = await run(dir, ["rev-list", "--count", "--branches", "--tags"]);
  if (heads === null || total === null) return unreadableRow(label);
  const branches: BranchWork[] = [];
  for (const ref of lines(heads)) {
    const n = await run(dir, ["rev-list", "--count", ref]);
    if (n === null) return unreadableRow(label);
    branches.push({
      branch: ref.replace(/^refs\/heads\//, ""),
      commits: parseInt(n, 10),
      pushed: false,
    });
  }
  const commits = parseInt(total, 10);
  return commits > 0 ? row(label, { commits, branches }) : null;
}

export interface Scan {
  work: RepoWork[];
  fetchedAt: number | null;
}

export async function unpushedScan(dir: string): Promise<Scan> {
  if (!fs.existsSync(dir)) return { work: [], fetchedAt: null };
  const self = path.basename(dir);
  const isRepo = fs.existsSync(path.join(dir, ".git"));
  const found = reposUnder(dir);
  const work: RepoWork[] = found.unreadable.map((p) =>
    unreadableRow(path.relative(dir, p) || self),
  );
  for (const b of found.bare) {
    const w = await bareWork(b, path.relative(dir, b));
    if (w) work.push(w);
  }
  if (found.loose.length && !isRepo)
    work.push(row(self, { loose: found.loose }));
  let oldest: number | null = null;
  for (const repo of [...(isRepo ? [dir] : []), ...found.repos]) {
    const scan = await repoScan(repo, path.relative(dir, repo) || self);
    work.push(...scan.work);
    const at = scan.fetchedAt;
    if (at !== null && (oldest === null || at < oldest)) oldest = at;
  }
  return { work, fetchedAt: oldest };
}

export async function unpushedUnder(dir: string): Promise<RepoWork[]> {
  return (await unpushedScan(dir)).work;
}

export async function lastFetched(repoDir: string): Promise<number | null> {
  const common = await run(repoDir, ["rev-parse", "--git-common-dir"]);
  if (common === null) return null;
  const gitDir = path.resolve(repoDir, common.trim());
  let fetched = 0;
  let pushed = 0;
  try {
    const file = path.join(gitDir, "FETCH_HEAD");
    const head = fs.statSync(file);
    const listsBranches = /\bbranch '/.test(fs.readFileSync(file, "utf-8"));
    fetched = head.size > 0 && listsBranches ? head.mtimeMs : 0;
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

const looseNames = (names: string[]): string => {
  const more = names.length - IGNORED_SHOWN;
  const shown = names.slice(0, IGNORED_SHOWN).join(", ");
  return more > 0 ? `${shown} and ${more} more` : shown;
};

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
    w.loose.length ? `files in no repo: ${looseNames(w.loose)}` : "",
    w.ignored.length
      ? `files git ignores: ${shown}${more > 0 ? ` and ${more} more` : ""}`
      : "",
  ].filter(Boolean);
  return parts.join(", ");
}
