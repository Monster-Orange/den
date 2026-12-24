import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { withReadHooks } from "../../../src/shared/agents/guardrails.js";

let dir = "";
const env = {
  PATH: process.env.PATH,
  HOME: "",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
};
const at = (p: string) => path.join(dir, p);
const run = (args: string[]) =>
  execFileSync("git", args, { env, stdio: "pipe", timeout: 20_000 });

function made(name: string, extra: string[] = []): string {
  const repo = at(name);
  run(["init", "-q", "-b", "main", ...extra, repo]);
  fs.mkdirSync(repo, { recursive: true });
  fs.writeFileSync(path.join(repo, "a.txt"), "x\n");
  run(["-C", repo, "add", "a.txt"]);
  run([
    "-C",
    repo,
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@t",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    "a",
  ]);
  return repo;
}

function sideOf(repo: string, name: string): string {
  run(["-C", repo, "worktree", "add", "-q", at(name), "-b", name]);
  return path.join(at(name), "a.txt");
}

function launched(repo: string) {
  const hooks = withReadHooks(null, [repo]) as {
    PreToolUse: { hooks: { command: string }[] }[];
  };
  const command = hooks.PreToolUse[0]!.hooks[0]!.command;
  return (file: string) => {
    const out = execFileSync("/bin/sh", ["-c", command], {
      env,
      input: JSON.stringify({
        tool_name: "Read",
        tool_input: { file_path: file },
        cwd: dir,
      }),
      encoding: "utf8",
      timeout: 20_000,
    });
    return out
      ? (JSON.parse(out).hookSpecificOutput.permissionDecision as string)
      : null;
  };
}

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-pin-")));
  env.HOME = at("home");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("what was there at launch is all that opens (issue 3424 gaps 8-10)", () => {
  it("still reads the project's own worktrees", () => {
    const repo = made("app");
    const own = sideOf(repo, "app-side");
    expect(launched(repo)(own)).toBe("allow");
  });

  it("opens nothing of an outer repo once the project's .git is deleted", () => {
    const outer = made("outer");
    const theirs = sideOf(outer, "outer-side");
    const repo = made(path.join("outer", "app"));
    const read = launched(repo);
    fs.rmSync(path.join(repo, ".git"), { recursive: true });
    expect(read(theirs)).toBeNull();
  });

  it("opens nothing once a subfolder project's parent is a link elsewhere", () => {
    const mine = made("mine");
    const other = made("other");
    const theirs = sideOf(other, "other-side");
    fs.mkdirSync(path.join(mine, "pkg", "app"), { recursive: true });
    fs.mkdirSync(path.join(other, "app"), { recursive: true });
    const read = launched(path.join(mine, "pkg", "app"));
    fs.rmSync(path.join(mine, "pkg"), { recursive: true });
    fs.symlinkSync(other, path.join(mine, "pkg"));
    expect(read(theirs)).toBeNull();
  });

  it("opens nothing once .git names a separate git folder kept inside", () => {
    const repo = made("app");
    const kept = path.join(repo, "theirs.git");
    const other = made("other", [`--separate-git-dir=${kept}`]);
    const theirs = sideOf(other, "other-side");
    const read = launched(repo);
    fs.rmSync(path.join(repo, ".git"), { recursive: true });
    fs.writeFileSync(path.join(repo, ".git"), "gitdir: ./theirs.git\n");
    expect(read(theirs)).toBeNull();
  });
});
