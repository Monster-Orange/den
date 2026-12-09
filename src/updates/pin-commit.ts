import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";
import {
  agentGitEnv,
  agentGitIdentity,
  agentKeyInForce,
  type AgentGitIdentity,
} from "../shared/agents/git-signing.js";
import { readAgentsConfig } from "../shared/den-config.js";
import { getStateDir } from "../shared/paths.js";
import type { Ran } from "./den-update.js";
import { writeFileAtomic } from "../shared/atomic-write.js";
import {
  pinRecordFile,
  pullNumber,
  readPinRecord,
  type PinRecord,
  type PinVia,
} from "./pin-record.js";
import { parseRepoName } from "../projects/repo-name.js";
import { safeLine } from "../secrets/redact.js";

export { pinRecordFile, readPinRecord, type PinRecord, type PinVia };

export const PIN_FILES = ["package.json", "package-lock.json"] as const;

export type GitRun = (
  args: string[],
  env?: Record<string, string>,
) => Promise<Ran>;

export type PinMode = "push" | "pr";

export type PinStep =
  | {
      did: "pushed";
      version: string;
      sha: string;
      why?: string;
    }
  | {
      did: "push_failed";
      version: string;
      sha: string;
      why: string;
      first: boolean;
      branchWhy?: string;
    }
  | { did: "commit_failed"; version: string; why: string; first: boolean }
  | { did: "clean"; version: string }
  | {
      did: "pr";
      version: string;
      sha: string;
      branch: string;
      url: string;
      unsignedRequired?: true;
      via?: PinVia;
      branchWhy?: string;
    }
  | {
      did: "branch_pushed";
      version: string;
      sha: string;
      branch: string;
      why: string;
      link: string | null;
      first: boolean;
      unsignedRequired?: true;
      via?: PinVia;
      branchWhy?: string;
    }
  | { did: "held"; version: string; first: boolean }
  | { did: "done"; version: string; how?: PinMode }
  | { did: "skipped"; version: string; why: string };

function writePinRecord(stateDir: string, r: PinRecord): void {
  const p = pinRecordFile(stateDir);
  fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 });
  writeFileAtomic(p, JSON.stringify(r) + "\n", { mode: 0o600 });
}

const tail = (s: string) =>
  safeLine(s.trim().split("\n").slice(-2).join(" / ")).trim().slice(0, 300) ||
  "no output";

export interface PinCommitDeps {
  root: string;
  stateDir: string;
  git: GitRun;
  now?: () => number;
  mode?: PinMode;
  gh?: string[];
  run?: (argv: string[], cwd: string) => Promise<Ran>;
  allow?: () => "run" | "ask";
  ask?: (version: string) => Promise<boolean> | boolean;
  signed?: boolean;
  signaturesRequired?: (
    remoteUrl: string,
    branch: string,
  ) => Promise<boolean | null>;
}

export const pinBranch = (version: string): string => `den/pin-${version}`;

export const pinBranchFree = (version: string, n = 1): string =>
  n === 1 ? `den-pin-${version}` : `den-pin-${version}-${n}`;

export function refClash(out: string): boolean {
  return /directory file conflict|cannot lock ref|unable to resolve reference|already exists/i.test(
    out,
  );
}

export async function choosePinBranch(
  git: GitRun,
  remote: string,
  version: string,
  sha: string,
): Promise<{ branch: string; why?: string }> {
  const want = pinBranch(version);
  const ls = await git(["ls-remote", "--heads", remote]);
  if (ls.code !== 0) return { branch: want };
  const heads = new Map<string, string>();
  for (const line of ls.out.split("\n")) {
    const m = /^([0-9a-f]{40})\s+refs\/heads\/(\S+)$/.exec(line.trim());
    if (m) heads.set(m[2], m[1]);
  }
  const blocked = (name: string): string | null => {
    const there = heads.get(name);
    if (there !== undefined) return there === sha ? null : `${name} is taken`;
    const parts = name.split("/");
    for (let i = 1; i < parts.length; i++) {
      const parent = parts.slice(0, i).join("/");
      if (heads.has(parent))
        return `the remote's \`${parent}\` branch leaves no room for ${name}`;
    }
    for (const h of heads.keys())
      if (h.startsWith(`${name}/`))
        return `the remote has branches under ${name}/`;
    return null;
  };
  const why = blocked(want);
  if (!why) return { branch: want };
  for (let n = 1; n <= 9; n++) {
    const name = pinBranchFree(version, n);
    if (!blocked(name)) return { branch: name, why };
  }
  return { branch: want };
}

export function compareLink(
  remoteUrl: string,
  base: string,
  head: string,
): string | null {
  const gh = githubRepo(remoteUrl);
  return gh
    ? `https://github.com/${gh.owner}/${gh.repo}/compare/${base}...${head}?expand=1`
    : null;
}

export function githubRepo(
  remoteUrl: string,
): { owner: string; repo: string } | null {
  const m = remoteUrl
    .trim()
    .match(
      /^(?:(?:https?|ssh):\/\/(?:[^@/]+@)?github\.com\/|[^@/:]+@github\.com:)([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/,
    );
  const r = m ? parseRepoName(`${m[1]}/${m[2]}`) : null;
  return r ? { owner: r.owner, repo: r.name } : null;
}

const PR_RULES = new Set([
  "pull_request",
  "required_status_checks",
  "merge_queue",
  "required_deployments",
  "workflows",
]);

export function ruleRejected(out: string): boolean {
  return /\bGH0(?:06|13)\b|protected branch|required status check|repository rule violations|changes must be made through a pull request|review is required/i.test(
    out,
  );
}

async function remoteUrl(git: GitRun, remote: string): Promise<string> {
  const r = await git(["config", "--get", `remote.${remote}.url`]);
  return r.code === 0 ? r.out.trim() : "";
}

async function branchNeedsPr(
  url: string,
  branch: string,
  d: PinCommitDeps,
): Promise<boolean | null> {
  const gh = githubRepo(url);
  if (!gh) return null;
  const run = d.run ?? runArgv;
  const r = await run(
    [
      ...(d.gh ?? ["gh"]),
      "api",
      `repos/${gh.owner}/${gh.repo}/rules/branches/${encodeURIComponent(branch)}`,
    ],
    d.root,
  ).catch(() => null);
  if (!r || r.code !== 0) return null;
  try {
    const rules = JSON.parse(r.out) as unknown;
    if (!Array.isArray(rules)) return null;
    return rules.some(
      (x) =>
        !!x &&
        typeof (x as { type?: unknown }).type === "string" &&
        PR_RULES.has((x as { type: string }).type),
    );
  } catch {
    return null;
  }
}

function runArgv(argv: string[], cwd: string): Promise<Ran> {
  return new Promise((resolve) =>
    execFile(
      argv[0],
      argv.slice(1),
      {
        cwd,
        timeout: 60_000,
        env: { ...process.env, GH_PROMPT_DISABLED: "1" },
      },
      (err, stdout, stderr) =>
        resolve({
          code: err
            ? typeof (err as { code?: unknown }).code === "number"
              ? (err as { code: number }).code
              : null
            : 0,
          out: `${stdout ?? ""}${stderr ?? ""}${err && typeof (err as { code?: unknown }).code !== "number" ? String(err) : ""}`,
        }),
    ),
  );
}

async function upstream(
  git: GitRun,
): Promise<{ remote: string; branch: string } | null> {
  const b = await git(["symbolic-ref", "-q", "--short", "HEAD"]);
  const branch = b.code === 0 ? b.out.trim() : "";
  if (!branch) return null;
  const r = await git(["config", "--get", `branch.${branch}.remote`]);
  const m = await git(["config", "--get", `branch.${branch}.merge`]);
  return {
    remote: (r.code === 0 && r.out.trim()) || "origin",
    branch:
      (m.code === 0 && m.out.trim().replace(/^refs\/heads\//, "")) || branch,
  };
}

export async function commitPin(
  version: string,
  d: PinCommitDeps,
): Promise<PinStep> {
  const now = d.now ?? Date.now;
  const at = () => new Date(now()).toISOString();
  const rec = readPinRecord(d.stateDir);
  const same = rec?.version === version ? rec : null;
  if (same && (same.state === "pushed" || same.state === "clean"))
    return { did: "done", version };
  if (same?.state === "pr_opened") return { did: "done", version, how: "pr" };
  let mode: PinMode = d.mode ?? "push";
  let unsignedRequired = false;
  let via: PinVia | undefined =
    same?.state === "branch_pushed" ? same.via : undefined;
  if (via) mode = "pr";
  try {
    const top = await d.git(["rev-parse", "--show-toplevel"]);
    if (top.code !== 0)
      return {
        did: "skipped",
        version,
        why: `${d.root} is not a git checkout`,
      };
    const up = await upstream(d.git);
    if (!up)
      return {
        did: "skipped",
        version,
        why: "the distribution's checkout is on no branch (detached HEAD)",
      };

    if (mode === "push" && d.signed === false && d.signaturesRequired) {
      const u = await d.git(["remote", "get-url", up.remote]);
      const req =
        u.code === 0
          ? await d
              .signaturesRequired(u.out.trim(), up.branch)
              .catch(() => null)
          : null;
      if (req === true) {
        mode = "pr";
        unsignedRequired = true;
      }
    }
    let tipRead: Promise<RemoteTip | null> | undefined;
    const tipOf = () => (tipRead ??= remoteTip(d.git, up));

    let sha =
      same?.state === "push_failed" || same?.state === "branch_pushed"
        ? same.sha
        : undefined;
    if (sha && same?.state === "push_failed") {
      const t = await tipOf();
      const parent = await d.git(["rev-parse", "--verify", "-q", `${sha}^`]);
      if (t?.fresh && parent.code === 0 && parent.out.trim() !== t.sha) {
        const h = await d.git(["rev-parse", "HEAD"]);
        if (h.code === 0 && h.out.trim() === sha) await stepBack(d.git, sha);
        sha = undefined;
      }
    }
    const branch = same?.branch ?? pinBranch(version);
    if (!sha) {
      const files = PIN_FILES.filter((f) =>
        fs.existsSync(path.join(d.root, f)),
      );
      const st = await d.git(["status", "--porcelain", "--", ...files]);
      if (st.code !== 0) throw new Error(`git status: ${tail(st.out)}`);
      if (!st.out.trim()) {
        writePinRecord(d.stateDir, { version, state: "clean", at: at() });
        return { did: "clean", version };
      }
      const failCommit = (why: string): PinStep => {
        const first = !(same?.state === "commit_failed" && same.noted);
        writePinRecord(d.stateDir, {
          version,
          state: "commit_failed",
          why,
          noted: true,
          at: at(),
        });
        return { did: "commit_failed", version, why, first };
      };
      if (d.allow?.() === "ask") {
        if (same?.state === "held")
          return { did: "held", version, first: false };
        await d.ask?.(version);
        writePinRecord(d.stateDir, {
          version,
          state: "held",
          noted: true,
          at: at(),
        });
        return { did: "held", version, first: true };
      }
      if (
        mode === "push" &&
        (await branchNeedsPr(await remoteUrl(d.git, up.remote), up.branch, d))
      ) {
        mode = "pr";
        via = "rules";
      }
      const t = await tipOf();
      if (!t)
        return failCommit(
          `can't reach ${up.remote} to find the tip of ${up.branch}, and it was never fetched`,
        );
      const tip = t.sha;
      if (mode === "push") {
        const a = await d.git(["merge-base", "--is-ancestor", "HEAD", tip]);
        if (a.code !== 0) {
          mode = "pr";
          via = "ahead";
        }
      }
      const subject = `Den ${version}: pin the distribution to Den ${version}`;
      const body =
        "Den committed this pin itself after its update to this version was verified.";
      const idx = path.join(
        path.dirname(pinRecordFile(d.stateDir)),
        "pin-index",
      );
      fs.mkdirSync(path.dirname(idx), { recursive: true, mode: 0o700 });
      fs.rmSync(idx, { force: true });
      const ienv = { GIT_INDEX_FILE: idx };
      try {
        const rt = await d.git(["read-tree", tip], ienv);
        if (rt.code !== 0) return failCommit(`git read-tree: ${tail(rt.out)}`);
        const add = await d.git(["add", "--", ...files], ienv);
        if (add.code !== 0) return failCommit(`git add: ${tail(add.out)}`);
        const wt = await d.git(["write-tree"], ienv);
        if (wt.code !== 0) return failCommit(`git write-tree: ${tail(wt.out)}`);
        const ct = await d.git([
          "commit-tree",
          wt.out.trim(),
          "-p",
          tip,
          "-m",
          subject,
          "-m",
          body,
        ]);
        if (ct.code !== 0)
          return failCommit(`git commit-tree: ${tail(ct.out)}`);
        sha = ct.out.trim();
      } finally {
        fs.rmSync(idx, { force: true });
      }
      if (mode === "push") await takePin(d.git, tip, sha);
    }

    if (mode === "pr") {
      const step = await openPr(version, sha, branch, up, same, d, at, via);
      return unsignedRequired &&
        (step.did === "pr" || step.did === "branch_pushed")
        ? { ...step, unsignedRequired: true }
        : step;
    }

    const p = await d.git([
      "push",
      "--quiet",
      up.remote,
      `${sha}:refs/heads/${up.branch}`,
    ]);
    if (p.code === 0) {
      const why = await catchUp(d.git, sha, up);
      writePinRecord(d.stateDir, {
        version,
        state: "pushed",
        sha,
        at: at(),
        ...(why ? { why } : {}),
      });
      return { did: "pushed", version, sha, ...(why ? { why } : {}) };
    }
    if (ruleRejected(p.out)) {
      const h = await d.git(["rev-parse", "HEAD"]);
      const onPin = h.code === 0 && h.out.trim() === sha;
      const back = onPin ? await stepBack(d.git, sha) : true;
      return await openPr(
        version,
        sha,
        branch,
        up,
        same,
        d,
        at,
        "rejected",
        back ? undefined : "the local branch still has the pin commit",
      );
    }
    return pushFailed(
      version,
      sha,
      `git push to ${up.remote} ${up.branch}: ${tail(p.out)}`,
      same,
      d,
      at,
    );
  } catch (e) {
    const why = safeLine(e instanceof Error ? e.message : String(e))
      .trim()
      .slice(0, 300);
    const first = !(same?.state === "commit_failed" && same.noted);
    writePinRecord(d.stateDir, {
      version,
      state: "commit_failed",
      why,
      noted: true,
      at: at(),
    });
    return { did: "commit_failed", version, why, first };
  }
}

interface RemoteTip {
  sha: string;
  fresh: boolean;
}

const PIN_TIP_REF = "refs/den/pin-tip";

async function remoteTip(
  git: GitRun,
  up: { remote: string; branch: string },
): Promise<RemoteTip | null> {
  const f = await git([
    "fetch",
    "--quiet",
    "--no-tags",
    up.remote,
    `+refs/heads/${up.branch}:${PIN_TIP_REF}`,
  ]);
  const fresh = f.code === 0;
  const ref = fresh ? PIN_TIP_REF : `refs/remotes/${up.remote}/${up.branch}`;
  const r = await git(["rev-parse", "--verify", "-q", `${ref}^{commit}`]);
  return r.code === 0 && r.out.trim() ? { sha: r.out.trim(), fresh } : null;
}

async function takePin(git: GitRun, tip: string, sha: string): Promise<void> {
  const b = await git(["symbolic-ref", "-q", "HEAD"]);
  const ref = b.code === 0 ? b.out.trim() : "";
  if (!ref) return;
  const moved = await git(["update-ref", ref, sha, tip]);
  if (moved.code !== 0) return;
  await git(["reset", "-q", "--", ...PIN_FILES]);
}

async function catchUp(
  git: GitRun,
  sha: string,
  pushed: { remote: string; branch: string },
): Promise<string | undefined> {
  const h = await git(["rev-parse", "HEAD"]);
  if (h.code !== 0 || h.out.trim() === sha) return undefined;
  const now = await upstream(git);
  if (!now || now.remote !== pushed.remote || now.branch !== pushed.branch)
    return undefined;
  const behind = await git(["merge-base", "--is-ancestor", "HEAD", sha]);
  if (behind.code !== 0) return undefined;
  const later =
    "the checkout is behind and has local changes, so pull to get the pin";
  const same = await git(["diff", "--quiet", sha, "--", ...PIN_FILES]);
  if (same.code !== 0) return later;
  const staged = await git([
    "diff",
    "--cached",
    "--quiet",
    "HEAD",
    "--",
    ...PIN_FILES,
  ]);
  if (staged.code !== 0) {
    const asPin = await git([
      "diff",
      "--cached",
      "--quiet",
      sha,
      "--",
      ...PIN_FILES,
    ]);
    if (asPin.code !== 0) return later;
  }
  const reset = await git(["checkout", "-q", "HEAD", "--", ...PIN_FILES]);
  if (reset.code === 0) {
    const ff = await git(["merge", "--ff-only", "--quiet", sha]);
    if (ff.code === 0) return undefined;
  }
  await git(["checkout", "-q", sha, "--", ...PIN_FILES]);
  await git(["reset", "-q", "--", ...PIN_FILES]);
  return later;
}

async function stepBack(git: GitRun, sha: string): Promise<boolean> {
  const b = await git(["symbolic-ref", "-q", "HEAD"]);
  const ref = b.code === 0 ? b.out.trim() : "";
  if (!ref) return false;
  const parent = await git(["rev-parse", "--verify", "-q", `${sha}^`]);
  if (parent.code !== 0) return false;
  const moved = await git(["update-ref", ref, parent.out.trim(), sha]);
  if (moved.code !== 0) return false;
  await git(["reset", "-q", "--", ...PIN_FILES]);
  return true;
}

function pushFailed(
  version: string,
  sha: string,
  why: string,
  same: PinRecord | null,
  d: PinCommitDeps,
  at: () => string,
  branch?: string,
  branchWhy?: string,
): PinStep {
  const first = !(same?.state === "push_failed" && same.noted);
  writePinRecord(d.stateDir, {
    version,
    state: "push_failed",
    sha,
    why,
    noted: true,
    at: at(),
    ...(branch ? { branch } : {}),
    ...(branchWhy ? { branchWhy } : {}),
  });
  return {
    did: "push_failed",
    version,
    sha,
    why,
    first,
    ...(branchWhy ? { branchWhy } : {}),
  };
}

async function openPr(
  version: string,
  sha: string,
  branch: string,
  up: { remote: string; branch: string },
  same: PinRecord | null,
  d: PinCommitDeps,
  at: () => string,
  via?: PinVia,
  note?: string,
): Promise<PinStep> {
  let branchWhy = same?.state === "branch_pushed" ? same.branchWhy : undefined;
  if (same?.state !== "branch_pushed") {
    const push = (name: string) =>
      d.git(["push", "--quiet", up.remote, `${sha}:refs/heads/${name}`]);
    const chosen = await choosePinBranch(d.git, up.remote, version, sha);
    branch = chosen.branch;
    branchWhy = chosen.why;
    let p = await push(branch);
    if (p.code !== 0 && branch === pinBranch(version) && refClash(p.out)) {
      branchWhy = `the remote refused ${branch} (${tail(p.out)})`;
      branch = pinBranchFree(version);
      p = await push(branch);
    }
    if (p.code !== 0)
      return pushFailed(
        version,
        sha,
        `git push to ${up.remote} ${branch}: ${tail(p.out)}`,
        same,
        d,
        at,
        branch,
        branchWhy,
      );
  }
  const run = d.run ?? runArgv;
  const gh = await run(
    [
      ...(d.gh ?? ["gh"]),
      "pr",
      "create",
      "--head",
      branch,
      "--base",
      up.branch,
      "--title",
      `Den ${version}: pin the distribution to Den ${version}`,
      "--body",
      `Den updated itself to ${version} and verified it. This pull request commits the new pin (package.json, package-lock.json), nothing else.`,
    ],
    d.root,
  ).catch((e: unknown) => ({ code: null, out: String(e) }) as Ran);
  const url = gh.out.match(/https?:\/\/\S+/)?.[0];
  if (gh.code === 0 && url) {
    writePinRecord(d.stateDir, {
      version,
      state: "pr_opened",
      sha,
      branch,
      url,
      ...(via ? { via } : {}),
      ...(note ? { why: note } : {}),
      ...(branchWhy ? { branchWhy } : {}),
      at: at(),
    });
    return {
      did: "pr",
      version,
      sha,
      branch,
      url,
      ...(via ? { via } : {}),
      ...(branchWhy ? { branchWhy } : {}),
    };
  }
  const why = `gh pr create: ${tail(gh.out)}`;
  const r = await d.git(["remote", "get-url", up.remote]);
  const link = r.code === 0 ? compareLink(r.out, up.branch, branch) : null;
  const first = !(same?.state === "branch_pushed" && same.noted);
  writePinRecord(d.stateDir, {
    version,
    state: "branch_pushed",
    sha,
    branch,
    why,
    noted: true,
    ...(via ? { via } : {}),
    ...(branchWhy ? { branchWhy } : {}),
    at: at(),
  });
  return {
    did: "branch_pushed",
    version,
    sha,
    branch,
    why,
    link,
    first,
    ...(via ? { via } : {}),
    ...(branchWhy ? { branchWhy } : {}),
  };
}

export interface AgentsCommitter extends AgentGitIdentity {
  signingKey?: string;
}

export function agentsCommitter(
  read = () => readAgentsConfig().git,
  stateDir?: string,
): AgentsCommitter {
  try {
    const git = read();
    const key = agentKeyInForce(git, stateDir ?? getStateDir())?.signingKey;
    return { ...agentGitIdentity(git), ...(key ? { signingKey: key } : {}) };
  } catch {
    return agentGitIdentity(undefined);
  }
}

export function pinGit(
  root: string,
  o: {
    env?: NodeJS.ProcessEnv;
    who?: AgentsCommitter;
    signingKey?: string;
    timeoutMs?: number;
  } = {},
): GitRun {
  const who = o.who ?? agentGitIdentity(undefined);
  const signingKey = o.signingKey ?? o.who?.signingKey;
  const env: NodeJS.ProcessEnv = {
    ...(o.env ?? process.env),
    GIT_TERMINAL_PROMPT: "0",
    GIT_AUTHOR_NAME: who.name,
    GIT_AUTHOR_EMAIL: who.email,
    GIT_COMMITTER_NAME: who.name,
    GIT_COMMITTER_EMAIL: who.email,
    ...agentGitEnv(signingKey ? { signingKey } : undefined),
  };
  const pre = signingKey
    ? ["-c", "gpg.ssh.program=ssh-keygen"]
    : ["-c", "commit.gpgsign=false"];
  const raw = (args: string[], extra?: Record<string, string>) =>
    new Promise<Ran>((resolve) =>
      execFile(
        "git",
        ["-C", root, ...pre, ...args],
        {
          env: extra ? { ...env, ...extra } : env,
          timeout: o.timeoutMs ?? 60_000,
          maxBuffer: 4 * 1024 * 1024,
        },
        (err, stdout, stderr) => {
          const code =
            err && typeof (err as { code?: unknown }).code === "number"
              ? (err as { code: number }).code
              : err
                ? null
                : 0;
          resolve({
            code,
            out: `${stdout ?? ""}${stderr ?? ""}${err && code === null ? String(err) : ""}`,
          });
        },
      ),
    );
  return (args, extra) =>
    raw(
      args[0] === "commit-tree" && signingKey
        ? ["commit-tree", "-S", ...args.slice(1)]
        : args,
      extra,
    );
}

export function ghRepoOf(remoteUrl: string): string | null {
  const m = remoteUrl
    .trim()
    .match(
      /github\.com[:/]([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/,
    );
  if (!m || [m[1], m[2]].some(dotSegment)) return null;
  return `${m[1]}/${m[2]}`;
}

const dotSegment = (seg: string) => seg === "." || seg === "..";

export function ghSignaturesRequired(
  run: (argv: string[], cwd: string) => Promise<Ran>,
  gh: string[] = ["gh"],
  cwd: string = process.cwd(),
): (remoteUrl: string, branch: string) => Promise<boolean | null> {
  return async (remoteUrl, branch) => {
    const repo = ghRepoOf(remoteUrl);
    if (
      !repo ||
      !/^[A-Za-z0-9._/-]+$/.test(branch) ||
      branch.split("/").some(dotSegment)
    )
      return null;
    const b = encodeURIComponent(branch);
    const rules = await run(
      [...gh, "api", `repos/${repo}/rules/branches/${b}`],
      cwd,
    ).catch(() => ({ code: null, out: "" }) as Ran);
    if (rules.code !== 0) return null;
    try {
      const list = JSON.parse(rules.out) as { type?: unknown }[];
      if (
        Array.isArray(list) &&
        list.some((r) => r?.type === "required_signatures")
      )
        return true;
    } catch {
      return null;
    }
    const classic = await run(
      [
        ...gh,
        "api",
        `repos/${repo}/branches/${b}/protection/required_signatures`,
      ],
      cwd,
    ).catch(() => ({ code: null, out: "" }) as Ran);
    if (classic.code !== 0)
      return /\b404\b|Not Found/.test(classic.out) ? false : null;
    try {
      return (
        (JSON.parse(classic.out) as { enabled?: unknown }).enabled === true
      );
    } catch {
      return null;
    }
  };
}

export interface PinBell {
  text: string;
  key: string;
  vars: Record<string, string>;
  link: string;
}

export function pinBellMessage(step: PinStep, t: string): PinBell | null {
  const v = step.version;
  const item = (
    text: string,
    key: string,
    vars: Record<string, string>,
    link = "/server-agent",
  ): PinBell => ({ text, key, vars: { v, ...vars }, link });
  switch (step.did) {
    case "pushed": {
      const sha = step.sha.slice(0, 12);
      if (step.why)
        return item(
          `${t} updated to ${v}: its pin is pushed (${sha}), but the checkout is behind and has local changes, so pull to get the pin`,
          "bell.m.pinPushedBehind",
          { sha },
        );
      return item(
        `${t} updated to ${v}: its pin is committed (${sha}) and pushed`,
        "bell.m.pinPushed",
        { sha },
      );
    }
    case "push_failed": {
      const sha = step.sha.slice(0, 12);
      return item(
        `${t} ${v}: its pin is committed (${sha}) but the push failed: ${step.why}. ${t} tries again at the next update check`,
        "bell.m.pinPushFailed",
        { sha, why: step.why },
      );
    }
    case "commit_failed":
      return item(
        `${t} ${v}: ${t} couldn't commit its pin: ${step.why}. It tries again at the next update check`,
        "bell.m.pinCommitFailed",
        { why: step.why },
      );
    case "pr": {
      if (step.unsignedRequired)
        return item(
          `${t} updated to ${v}: its pin is in a pull request (${step.branch}), not pushed: the branch requires signed commits and no agents' signing key is set (doctor says how)`,
          "bell.m.pinPrUnsigned",
          { branch: step.branch },
          step.url,
        );
      if (step.via === "ahead") {
        const n = pullNumber(step.url) ?? "";
        return item(
          `${t} updated to ${v}: the checkout has commits not pushed, so its pin went to a pull request; opened #${n} (${step.branch})`,
          "bell.m.pinPrAhead",
          { branch: step.branch, n },
          step.url,
        );
      }
      if (step.via) {
        const n = pullNumber(step.url) ?? "";
        return item(
          `${t} updated to ${v}: the branch needs a pull request; opened #${n} for its pin (${step.branch})`,
          "bell.m.pinPrFallback",
          { branch: step.branch, n },
          step.url,
        );
      }
      if (step.branchWhy)
        return item(
          `${t} updated to ${v}: its pin is in a pull request on ${step.branch}, since ${step.branchWhy}`,
          "bell.m.pinPrRenamed",
          { branch: step.branch, why: step.branchWhy },
          step.url,
        );
      return item(
        `${t} updated to ${v}: its pin is in a pull request (${step.branch})`,
        "bell.m.pinPrOpened",
        { branch: step.branch },
        step.url,
      );
    }
    case "branch_pushed":
      return item(
        `${t} ${v}: the pin branch ${step.branch} is pushed; open a pull request for it (${step.why})`,
        "bell.m.pinBranchPushed",
        { branch: step.branch, why: step.why },
        step.link ?? "/server-agent",
      );
    case "held":
      return item(
        `${t} ${v}: committing its pin waits for your Allow`,
        "bell.m.pinHeld",
        {},
      );
    default:
      return null;
  }
}

export function pinAgentLine(step: PinStep, t: string): string | null {
  if (step.did !== "push_failed" || !step.first) return null;
  const why = safeLine(step.why).trim();
  return `${t} ${step.version}'s pin couldn't be pushed: ${why}. ${t} tries again at its next update check; the person has it in the bell.`;
}
