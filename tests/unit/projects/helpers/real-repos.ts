import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export type Kind =
  | "pushed"
  | "otherBranch"
  | "noUpstream"
  | "uncommitted"
  | "stash"
  | "unreadable"
  | "noRemote"
  | "ahead"
  | "detached"
  | "worktree"
  | "staleRemote";

let remotes = "";
const remotesRoot = (): string =>
  (remotes ||= fs.mkdtempSync(path.join(os.tmpdir(), "den-2871-remotes-")));

export function removeRemotes(): void {
  if (remotes) fs.rmSync(remotes, { recursive: true, force: true });
  remotes = "";
}

const cleanEnv = (): NodeJS.ProcessEnv => {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith("GIT_")) delete env[k];
  env.GIT_CONFIG_GLOBAL = "/dev/null";
  env.GIT_CONFIG_NOSYSTEM = "1";
  return env;
};

export function git(cwd: string, ...args: string[]): string {
  const r = spawnSync(
    "git",
    [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "init.defaultBranch=main",
      ...args,
    ],
    {
      timeout: 90_000,
      killSignal: "SIGKILL",
      cwd,
      env: cleanEnv(),
      encoding: "utf-8",
    },
  );
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

const commit = (dir: string, file: string, text: string, msg: string) => {
  fs.writeFileSync(path.join(dir, file), text);
  git(dir, "add", file);
  git(dir, "commit", "-m", msg);
};

export function makeRepo(parent: string, name: string, kind: Kind): string {
  const dir = path.join(parent, name);
  fs.mkdirSync(parent, { recursive: true });
  if (kind === "noRemote") {
    fs.mkdirSync(dir);
    git(dir, "init");
    commit(dir, "a.txt", "one\n", "first");
    return dir;
  }
  const unique = fs.mkdtempSync(path.join(remotesRoot(), "r-"));
  const bare = path.join(unique, `${name}.git`);
  fs.mkdirSync(bare);
  git(bare, "init", "--bare");
  const seed = path.join(unique, "seed");
  fs.mkdirSync(seed);
  git(seed, "init");
  commit(seed, "a.txt", "one\n", "first");
  git(seed, "remote", "add", "origin", bare);
  git(seed, "push", "origin", "HEAD:main");
  fs.rmSync(seed, { recursive: true, force: true });
  git(parent, "clone", "--branch", "main", bare, name);
  if (kind === "otherBranch") {
    git(dir, "checkout", "-b", "side");
    commit(dir, "b.txt", "two\n", "side one");
    commit(dir, "c.txt", "three\n", "side two");
    git(dir, "checkout", "main");
  } else if (kind === "ahead") {
    commit(dir, "b.txt", "two\n", "ahead one");
  } else if (kind === "detached") {
    git(dir, "checkout", "--detach");
    commit(dir, "b.txt", "two\n", "detached one");
  } else if (kind === "worktree") {
    const wt = `${dir}-wt`;
    git(dir, "worktree", "add", wt, "-b", "wt-branch");
    fs.writeFileSync(path.join(wt, "loose.txt"), "loose\n");
  } else if (kind === "staleRemote") {
    git(dir, "checkout", "-b", "gone");
    commit(dir, "b.txt", "two\n", "gone one");
    git(dir, "push", "origin", "gone");
    const url = git(dir, "config", "remote.origin.url");
    git(url, "branch", "-D", "gone");
    git(dir, "checkout", "main");
  } else if (kind === "noUpstream") {
    git(dir, "checkout", "-b", "feature");
    commit(dir, "b.txt", "two\n", "feature one");
  } else if (kind === "uncommitted") {
    fs.writeFileSync(path.join(dir, "a.txt"), "changed\n");
    fs.writeFileSync(path.join(dir, "new.txt"), "new\n");
  } else if (kind === "stash") {
    fs.writeFileSync(path.join(dir, "a.txt"), "stashed\n");
    git(dir, "stash");
  } else if (kind === "unreadable") {
    fs.rmSync(path.join(dir, ".git"), { recursive: true, force: true });
    fs.writeFileSync(path.join(dir, ".git"), "gitdir: /nonexistent/den-2871\n");
  }
  return dir;
}

export function addIgnored(
  dir: string,
  patterns: string[],
  files: Record<string, string>,
): void {
  fs.writeFileSync(path.join(dir, ".gitignore"), `${patterns.join("\n")}\n`);
  git(dir, "add", ".gitignore");
  git(dir, "commit", "-m", "ignore");
  git(dir, "push", "origin", "main");
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
}
