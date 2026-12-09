import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { ghGet, type GhResponse } from "../../github/watch/gh-http.js";
import { runGh } from "../../reports/report-routes.js";
import { ownerRepo } from "../../hub-link/hub.js";
import { pinGit } from "../../updates/pin-commit.js";
import {
  agentGitIdentity,
  agentKeyInForce,
} from "../../shared/agents/git-signing.js";
import { readAgentsConfig } from "../../shared/den-config.js";
import { getStateDir } from "../../shared/paths.js";
import { readCatalog } from "../environment-manager/catalog.js";
import {
  listWorkspaceServices,
  readWorkspacesFile,
} from "../environment-manager/workspaces.js";
import type { NotificationStore } from "../../notifications/notifications.js";
import {
  countsFile,
  stateFile,
  readManagedCounts,
  type ManagedCountsFile,
} from "./managed-counts.js";
import { gather, ringFindings, rowOf } from "./managed-checks.js";
import {
  MANAGED_BRANCH,
  MANAGED_FILES,
  REFUSED_NO_IDENTITY,
  managedText,
  syncRepo,
  type ManagedDeps,
  type OpenPrAsk,
  type OpenPrResult,
} from "./managed-files.js";

export const MANAGED_PAUSE_MS = 30_000;
export const MANAGED_IDLE_DAYS = 90;
export const MANAGED_DAY_MS = 86_400_000;

export interface ProjectRepo {
  project: string;
  repo: string;
  dir: string | null;
}

export function projectRepoList(): ProjectRepo[] {
  const out: ProjectRepo[] = [];
  try {
    const cat = readCatalog();
    for (const [project, cfg] of Object.entries(
      readWorkspacesFile().workspaces ?? {},
    )) {
      for (const r of listWorkspaceServices(cfg, cat, project)) {
        const repo = ownerRepo(cat[r.repoName]);
        if (repo)
          out.push({
            project,
            repo,
            dir: r.repoPath && path.isAbsolute(r.repoPath) ? r.repoPath : null,
          });
      }
    }
  } catch {
    return out;
  }
  return out;
}

export interface AgentsWho {
  name: string;
  email: string;
  signingKey: string;
}

export function agentsWho(): AgentsWho | null {
  try {
    const git = readAgentsConfig().git;
    const key = agentKeyInForce(git, getStateDir())?.signingKey;
    if (!key) return null;
    return { ...agentGitIdentity(git), signingKey: key };
  } catch {
    return null;
  }
}

function whoEnv(w: AgentsWho): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_AUTHOR_NAME: w.name,
    GIT_AUTHOR_EMAIL: w.email,
    GIT_COMMITTER_NAME: w.name,
    GIT_COMMITTER_EMAIL: w.email,
  };
}

export function openPrViaClone(
  dirOf: (repo: string) => string | null,
  gh: typeof runGh = runGh,
  who: () => AgentsWho | null = agentsWho,
): ManagedDeps["openPr"] {
  return async (a: OpenPrAsk): Promise<OpenPrResult> => {
    const dir = dirOf(a.repo);
    if (!dir) return { ok: false, error: `no local clone of ${a.repo}` };
    const agents = who();
    if (!agents)
      return { ok: false, error: REFUSED_NO_IDENTITY, refused: true };
    const opts = { signingKey: agents.signingKey, env: whoEnv(agents) };
    const git = pinGit(dir, opts);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-managed-"));
    const work = path.join(tmp, "w");
    const branch = `${a.branch}-${Date.now()}`;
    const fail = (error: string): OpenPrResult => ({ ok: false, error });
    try {
      const fetched = await git(["fetch", "origin", a.base]);
      if (fetched.code !== 0) return fail(`fetch: ${fetched.out.slice(0, 200)}`);
      const wt = await git([
        "worktree",
        "add",
        "--detach",
        work,
        `origin/${a.base}`,
      ]);
      if (wt.code !== 0) return fail(`worktree: ${wt.out.slice(0, 200)}`);
      const inWork = pinGit(work, opts);
      for (const f of a.files) {
        fs.mkdirSync(path.dirname(path.join(work, f.path)), { recursive: true });
        fs.writeFileSync(path.join(work, f.path), f.text);
      }
      for (const step of [
        ["add", "--", ...a.files.map((f) => f.path)],
        ["commit", "-m", a.title],
        ["push", "origin", `HEAD:refs/heads/${branch}`],
      ]) {
        const r = await inWork(step);
        if (r.code !== 0)
          return fail(`${step[0]}: ${r.out.slice(0, 200)}`);
      }
      const pr = await gh([
        "pr",
        "create",
        "--repo",
        a.repo,
        "--base",
        a.base,
        "--head",
        branch,
        "--title",
        a.title,
        "--body",
        a.body,
      ]);
      if (pr.code !== 0) return fail(`pr create: ${pr.stderr.slice(0, 200)}`);
      const url = pr.stdout.trim().split("\n").pop() ?? "";
      const n = /\/pull\/(\d+)/.exec(url);
      return n ? { ok: true, number: Number(n[1]), url } : fail("no PR url");
    } finally {
      await git(["worktree", "remove", "--force", work]);
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  };
}

export function managedDeps(o: {
  mayCall: () => boolean;
  noteAnswer: (r: GhResponse) => void;
  dirs?: ProjectRepo[];
}): ManagedDeps {
  const dirs = o.dirs ?? projectRepoList();
  return {
    get: ghGet(runGh),
    mayCall: o.mayCall,
    noteAnswer: o.noteAnswer,
    openPr: openPrViaClone((repo) => dirs.find((d) => d.repo === repo)?.dir ?? null),
    now: Date.now,
    canCommit: () => agentsWho() !== null,
  };
}

export function cliDeps(): ManagedDeps {
  let stop = false;
  return managedDeps({
    mayCall: () => !stop,
    noteAnswer: (r) => {
      if (r.status === 429 || r.status === 403) stop = true;
    },
  });
}

interface ManagedState {
  done: Record<string, string>;
  failed: Record<string, number>;
  first?: true;
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8")) as T;
  } catch {
    return null;
  }
}

function write(file: string, v: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeFileAtomic(file, JSON.stringify(v));
}

export function managedHash(): string {
  return MANAGED_FILES.map((f) => managedText(f.source)).join("\0");
}

export const MANAGED_RETRY_MS = MANAGED_DAY_MS;

const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function joinTick(d: {
  stateDir: string;
  repos: () => string[];
  deps: ManagedDeps;
  hash?: string;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (line: string) => void;
}): Promise<{ opened: string[] }> {
  const file = stateFile(d.stateDir);
  const repos = [...new Set(d.repos())];
  const prev = readJson<ManagedState>(file);
  const hash = d.hash ?? managedHash();
  const at = d.now?.() ?? Date.now();
  if (d.deps.canCommit && !d.deps.canCommit()) return { opened: [] };
  const seen = prev?.first ? prev : null;
  const state: ManagedState = {
    first: true,
    done: Object.fromEntries(
      Object.entries(seen?.done ?? {}).filter(([r]) => repos.includes(r)),
    ),
    failed: Object.fromEntries(
      Object.entries(seen?.failed ?? {}).filter(([r]) => repos.includes(r)),
    ),
  };
  const log = d.log ?? ((l: string) => console.warn(l));
  const opened: string[] = [];
  for (const repo of repos) {
    if (state.done[repo] === hash) continue;
    if (at - (state.failed[repo] ?? -Infinity) < MANAGED_RETRY_MS) continue;
    const row = await syncRepo(repo, d.deps, { idleDays: MANAGED_IDLE_DAYS });
    if (row.code === "paused") break;
    if (row.code === "refused") break;
    if (row.code === "error") {
      state.failed[repo] = at;
      log(`managed files: ${repo}: ${row.error ?? "failed"}`);
    } else if (row.code === "idle") state.failed[repo] = at;
    else {
      state.done[repo] = hash;
      delete state.failed[repo];
    }
    if (row.code === "opened") {
      opened.push(repo);
      log(`managed files: ${repo}: opened PR ${row.pr}${row.url ? ` ${row.url}` : ""}`);
      await (d.sleep ?? sleepMs)(MANAGED_PAUSE_MS);
    }
  }
  write(file, state);
  return { opened };
}

export async function dailyTick(d: {
  stateDir: string;
  projects: () => Record<string, string[]>;
  deps: ManagedDeps;
  bell: () => Pick<NotificationStore, "add">;
  now?: () => number;
}): Promise<boolean> {
  const at = d.now?.() ?? Date.now();
  const last = readManagedCounts(d.stateDir);
  if (last && at - Date.parse(last.at) < MANAGED_DAY_MS) return false;
  const rungFile = path.join(d.stateDir, "managed-files", "rung.json");
  const ringed = new Set(readJson<string[]>(rungFile) ?? []);
  const ring = (key: string): boolean => {
    if (ringed.has(key)) return false;
    ringed.add(key);
    const [kind, rest] = key.split(":");
    const [repo, issue] = rest.split("#");
    d.bell().add({
      kind: "service",
      subject: `record:${key}`,
      scope: "den",
      text:
        kind === "managed-files"
          ? `${rest} is missing Den's managed workflow files, or has an old copy.`
          : `${repo}: a merged pull request names issue ${issue}, but it is still open.`,
      msg:
        kind === "managed-files"
          ? { key: "bell.m.managedFiles", vars: { repo: rest } }
          : { key: "bell.m.staleFix", vars: { repo, issue } },
    });
    return true;
  };
  const projects: ManagedCountsFile["projects"] = {};
  const off = new Set<string>();
  const stale = new Set<string>();
  for (const [name, repos] of Object.entries(d.projects())) {
    const g = await gather(repos, d.deps);
    ringFindings(g, ring);
    const row = rowOf(name, g);
    projects[name] = {
      status: row.check.status,
      detail: row.check.detail,
      lines: row.lines,
    };
    for (const c of g.checks) if (c.problems.length) off.add(c.repo);
    for (const s of g.stale) stale.add(`${s.repo}#${s.issue}`);
  }
  write(rungFile, [...ringed]);
  write(countsFile(d.stateDir), {
    at: new Date(at).toISOString(),
    missing: off.size,
    stale: stale.size,
    projects,
  });
  return true;
}

export const MANAGED_TICK_MS = 10 * 60_000;

export function startManagedFiles(d: {
  stateDir: string;
  repos: () => string[];
  projects: () => Record<string, string[]>;
  deps: () => ManagedDeps;
  bell: () => Pick<NotificationStore, "add">;
}): () => void {
  let busy = false;
  const t = setInterval(() => {
    if (busy) return;
    busy = true;
    const deps = d.deps();
    joinTick({ stateDir: d.stateDir, repos: d.repos, deps })
      .then(() => dailyTick({ stateDir: d.stateDir, projects: d.projects, deps, bell: d.bell }))
      .catch(() => undefined)
      .finally(() => {
        busy = false;
      });
  }, MANAGED_TICK_MS);
  t.unref();
  return () => clearInterval(t);
}

export { MANAGED_BRANCH };

export function startManagedFilesFor(
  watcher: {
    paused: () => unknown;
    noteRate: (r: GhResponse) => unknown;
  },
  bell: () => Pick<NotificationStore, "add">,
): () => void {
  return startManagedFiles({
    stateDir: getStateDir(),
    repos: () => [...new Set(projectRepoList().map((r) => r.repo))],
    projects: () => {
      const out: Record<string, string[]> = {};
      for (const r of projectRepoList()) (out[r.project] ??= []).push(r.repo);
      return out;
    },
    deps: () =>
      managedDeps({
        mayCall: () => !watcher.paused(),
        noteAnswer: (r) => void watcher.noteRate(r),
      }),
    bell,
  });
}
