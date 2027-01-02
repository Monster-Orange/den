import * as fs from "node:fs";
import { enginePath } from "../../shared/engine.js";
import type { GhGet, GhResponse } from "../../github/watch/gh-http.js";

export interface ManagedFile {
  path: string;
  source: string;
  satisfiedBy?: string;
}

export const MANAGED_FILES: readonly ManagedFile[] = [
  {
    path: ".github/workflows/close-on-merge.yml",
    source: "close-on-merge.yml",
  },
  {
    path: ".github/workflows/pr-issue-ref.yml",
    source: "pr-issue-ref.yml",
    satisfiedBy: "scripts/pr-issue-ref.mjs",
  },
];

export const MANAGED_BRANCH = "den/managed-files";
export const QUEUE_BRANCH = "next/queue";

export function managedText(source: string): string {
  return fs.readFileSync(
    enginePath("src/projects/managed-files/files", source),
    "utf-8",
  );
}

export interface OpenPrAsk {
  repo: string;
  base: string;
  branch: string;
  title: string;
  body: string;
  files: { path: string; text: string }[];
}

export type OpenPrResult =
  | { ok: true; number: number; url: string }
  | { ok: false; error: string; refused?: true };

export interface UpdatePrAsk {
  repo: string;
  branch: string;
  title: string;
  files: { path: string; text: string }[];
}

export type UpdatePrResult =
  | { ok: true }
  | { ok: false; error: string; refused?: true };

export const REFUSED_NO_IDENTITY = "no agents' git identity";

export interface ManagedDeps {
  get: GhGet;
  mayCall: () => boolean;
  noteAnswer: (r: GhResponse) => void;
  openPr: (a: OpenPrAsk) => Promise<OpenPrResult>;
  updatePr?: (a: UpdatePrAsk) => Promise<UpdatePrResult>;
  now: () => number;
  canCommit?: () => boolean;
}

export type FileState = "ok" | "missing" | "old";
export interface Problem {
  branch: string;
  path: string;
  state: "missing" | "old";
}

export interface RepoCheck {
  repo: string;
  defaultBranch: string;
  queueBranch: string | null;
  pushedAt: string | null;
  openPr: number | null;
  openPrBranch: string | null;
  needsRunner: boolean;
  problems: Problem[];
}

export type RepoCode =
  | "opened"
  | "updated"
  | "no-runner"
  | "current"
  | "open-pr"
  | "pending-train"
  | "paused"
  | "refused"
  | "error"
  | "idle";

export interface RepoRow {
  repo: string;
  code: RepoCode;
  pr?: number;
  url?: string;
  base?: string;
  error?: string;
}

class Paused extends Error {}

async function call(d: ManagedDeps, path: string): Promise<GhResponse> {
  if (!d.mayCall()) throw new Paused();
  const r = await d.get(path);
  d.noteAnswer(r);
  return r;
}

const asObj = (x: unknown): Record<string, unknown> =>
  x && typeof x === "object" ? (x as Record<string, unknown>) : {};

export const RUNNER_VARIABLE = "CI_RUNNER";
export const NO_RUNNER = `private, and ${RUNNER_VARIABLE} is not set: on GitHub's machines these workflows would cost money. Set the repository variable ${RUNNER_VARIABLE} to your runner's labels`;

const RUNS_ON = /^([ \t]*runs-on:)[ \t]*(.*)$/gm;
const withoutRunner = (text: string) => text.replace(RUNS_ON, "$1");
const fixedToGithub = (text: string) =>
  [...text.matchAll(RUNS_ON)].some((m) => /^["']?ubuntu-latest\b/.test(m[2]));

const sameButRunner = (text: string, managed: string) =>
  text === managed ||
  (!fixedToGithub(text) && withoutRunner(text) === withoutRunner(managed));

const isSet = (v: unknown) => typeof v === "string" && v.trim() !== "";

async function hasRunner(d: ManagedDeps, repo: string): Promise<boolean> {
  const own = await call(
    d,
    `repos/${repo}/actions/variables/${RUNNER_VARIABLE}`,
  );
  if (own.status === 200) return isSet(asObj(own.body).value);
  if (own.status !== 404)
    throw new Error(`HTTP ${own.status} reading ${RUNNER_VARIABLE}`);
  const org = await call(
    d,
    `repos/${repo}/actions/organization-variables?per_page=100`,
  );
  if (org.status !== 200 && org.status !== 404)
    throw new Error(`HTTP ${org.status} reading ${RUNNER_VARIABLE}`);
  const list = asObj(org.body).variables;
  return (Array.isArray(list) ? list : []).some(
    (v) => asObj(v).name === RUNNER_VARIABLE && isSet(asObj(v).value),
  );
}

async function fileState(
  d: ManagedDeps,
  repo: string,
  branch: string,
  f: ManagedFile,
): Promise<FileState> {
  const r = await call(
    d,
    `repos/${repo}/contents/${f.path}?ref=${encodeURIComponent(branch)}`,
  );
  if (r.status === 404) return "missing";
  if (r.status !== 200) throw new Error(`HTTP ${r.status} on ${f.path}`);
  const b = asObj(r.body);
  const text =
    b.encoding === "base64"
      ? Buffer.from(String(b.content ?? ""), "base64").toString("utf-8")
      : null;
  return text !== null && sameButRunner(text, managedText(f.source))
    ? "ok"
    : "old";
}

async function satisfied(
  d: ManagedDeps,
  repo: string,
  branch: string,
  f: ManagedFile,
): Promise<boolean> {
  if (!f.satisfiedBy) return false;
  const r = await call(
    d,
    `repos/${repo}/contents/${f.satisfiedBy}?ref=${encodeURIComponent(branch)}`,
  );
  return r.status === 200;
}

export async function checkRepo(
  repo: string,
  d: ManagedDeps,
): Promise<RepoCheck> {
  const info = await call(d, `repos/${repo}`);
  if (info.status !== 200)
    throw new Error(`HTTP ${info.status || 0} reading ${repo}`);
  const ib = asObj(info.body);
  const defaultBranch = String(ib.default_branch ?? "main");
  const q = await call(d, `repos/${repo}/branches/${encodeURIComponent(QUEUE_BRANCH)}`);
  const queueBranch =
    q.status === 200 && defaultBranch !== QUEUE_BRANCH ? QUEUE_BRANCH : null;
  const problems: Problem[] = [];
  for (const branch of [queueBranch, defaultBranch]) {
    if (!branch) continue;
    for (const f of MANAGED_FILES) {
      const s = await fileState(d, repo, branch, f);
      if (s === "ok") continue;
      if (s === "missing" && (await satisfied(d, repo, branch, f))) continue;
      problems.push({ branch, path: f.path, state: s });
    }
  }
  const open = await call(d, `repos/${repo}/pulls?state=open&per_page=100`);
  const prs = Array.isArray(open.body) ? open.body : [];
  const mine = prs.find((p) =>
    String(asObj(asObj(p).head).ref ?? "").startsWith(MANAGED_BRANCH),
  );
  const head = asObj(asObj(mine).head);
  return {
    repo,
    defaultBranch,
    queueBranch,
    pushedAt: typeof ib.pushed_at === "string" ? ib.pushed_at : null,
    openPr: mine ? Number(asObj(mine).number) : null,
    openPrBranch:
      asObj(head.repo).full_name === repo ? String(head.ref) : null,
    needsRunner:
      ib.private === true && problems.length > 0 && !(await hasRunner(d, repo)),
    problems,
  };
}

const UPDATE_TITLE = "Update Den's managed workflows to the current copy";
const TITLE = "Add Den's managed workflows: close issues on merge, name the issue";

function prBody(files: string[]): string {
  return [
    "Den manages these files in every project repo so a merged pull request closes the issues its text names, whatever its base branch, and every pull request names its issue.",
    "",
    `They run on the machine the repository variable \`${RUNNER_VARIABLE}\` names. When it is not set, and for a pull request from a fork, they run on ubuntu-latest.`,
    "",
    ...files.map((f) => `- \`${f}\``),
    "",
    "Opened by Den. Merge it to keep the repo current; Den opens no second one while this is open.",
    "",
    "no-issue: Den-managed workflow files",
  ].join("\n");
}

async function updateOpenPr(
  c: RepoCheck,
  pr: number,
  d: ManagedDeps,
): Promise<RepoRow> {
  const { repo, openPrBranch: branch } = c;
  const same: RepoRow = { repo, code: "open-pr", pr };
  if (!branch || !d.updatePr) return same;
  const files: UpdatePrAsk["files"] = [];
  for (const f of MANAGED_FILES)
    if ((await fileState(d, repo, branch, f)) === "old")
      files.push({ path: f.path, text: managedText(f.source) });
  if (files.length === 0) return same;
  const r = await d.updatePr({ repo, branch, title: UPDATE_TITLE, files });
  if (r.ok) return { repo, code: "updated", pr };
  return r.refused
    ? { repo, code: "refused", error: REFUSED_NO_IDENTITY }
    : { repo, code: "error", error: r.error };
}

export async function syncRepo(
  repo: string,
  d: ManagedDeps,
  o: { idleDays?: number } = {},
): Promise<RepoRow> {
  if (d.canCommit && !d.canCommit())
    return { repo, code: "refused", error: REFUSED_NO_IDENTITY };
  let c: RepoCheck;
  try {
    c = await checkRepo(repo, d);
  } catch (e) {
    if (e instanceof Paused) return { repo, code: "paused" };
    return { repo, code: "error", error: String((e as Error).message) };
  }
  if (o.idleDays !== undefined) {
    const at = Date.parse(c.pushedAt ?? "");
    if (Number.isFinite(at) && d.now() - at > o.idleDays * 86_400_000)
      return { repo, code: "idle" };
  }
  if (c.problems.length === 0) return { repo, code: "current" };
  if (c.needsRunner)
    return {
      repo,
      code: "no-runner",
      error: NO_RUNNER,
      ...(c.openPr !== null ? { pr: c.openPr } : {}),
    };
  if (c.openPr !== null) {
    try {
      return await updateOpenPr(c, c.openPr, d);
    } catch (e) {
      if (e instanceof Paused) return { repo, code: "paused" };
      return { repo, code: "error", error: String((e as Error).message) };
    }
  }
  const base = c.queueBranch ?? c.defaultBranch;
  const todo = c.problems.filter((p) => p.branch === base);
  if (todo.length === 0) return { repo, code: "pending-train", base };
  const files = todo.map((p) => {
    const f = MANAGED_FILES.find((x) => x.path === p.path)!;
    return { path: f.path, text: managedText(f.source) };
  });
  const made = await d.openPr({
    repo,
    base,
    branch: MANAGED_BRANCH,
    title: TITLE,
    body: prBody(files.map((f) => f.path)),
    files,
  });
  if (made.ok)
    return { repo, code: "opened", pr: made.number, url: made.url, base };
  return made.refused
    ? { repo, code: "refused", error: REFUSED_NO_IDENTITY }
    : { repo, code: "error", error: made.error };
}

export interface BackfillOpts {
  sleep: (ms: number) => Promise<void>;
  pauseMs: number;
  idleDays: number;
}

export async function backfill(
  repos: readonly string[],
  d: ManagedDeps,
  o: BackfillOpts,
): Promise<RepoRow[]> {
  const rows: RepoRow[] = [];
  let paused = false;
  let wrote = false;
  const spaced: ManagedDeps = {
    ...d,
    openPr: async (a) => {
      if (wrote) await o.sleep(o.pauseMs);
      wrote = true;
      return d.openPr(a);
    },
  };
  for (const repo of [...new Set(repos)]) {
    if (paused || !d.mayCall()) {
      paused = true;
      rows.push({ repo, code: "paused" });
      continue;
    }
    let idle = false;
    try {
      const info = await call(d, `repos/${repo}`);
      const at = Date.parse(String(asObj(info.body).pushed_at ?? ""));
      idle = Number.isFinite(at) && d.now() - at > o.idleDays * 86_400_000;
    } catch (e) {
      if (e instanceof Paused) {
        paused = true;
        rows.push({ repo, code: "paused" });
        continue;
      }
    }
    if (idle) {
      rows.push({ repo, code: "idle" });
      continue;
    }
    const row = await syncRepo(repo, spaced);
    if (row.code === "paused") paused = true;
    rows.push(row);
  }
  return rows;
}

const CLOSING =
  /\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?):?[ \t]+#(\d+)/gi;

export interface StaleFix {
  repo: string;
  pr: number;
  issue: number;
}

export async function staleFixes(
  repo: string,
  d: ManagedDeps,
  days = 7,
): Promise<StaleFix[]> {
  const r = await call(
    d,
    `repos/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=50`,
  );
  const list = Array.isArray(r.body) ? r.body : [];
  const out: StaleFix[] = [];
  for (const p of list) {
    const o = asObj(p);
    const at = Date.parse(String(o.merged_at ?? ""));
    if (!Number.isFinite(at) || d.now() - at > days * 86_400_000) continue;
    const named = [...String(o.body ?? "").matchAll(CLOSING)].map((m) =>
      Number(m[1]),
    );
    for (const issue of new Set(named)) {
      const i = await call(d, `repos/${repo}/issues/${issue}`);
      const ib = asObj(i.body);
      if (i.status === 200 && ib.state === "open" && !ib.pull_request)
        out.push({ repo, pr: Number(o.number), issue });
    }
  }
  return out;
}
