import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { product } from "../../../src/shared/product.js";
import { findWorktree } from "../../../src/projects/worktree-run/checkout.js";

let root: string;
let repo: string;
let tree: string;

const git = (dir: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.email=a@b.c", "-c", "user.name=a", "-C", dir, ...args],
    { stdio: ["ignore", "pipe", "ignore"], timeout: 30_000 },
  )
    .toString()
    .trim();

const manifest = (up: string) =>
  [
    "services:",
    "  web:",
    "    commands:",
    "      local:",
    `        up: ${JSON.stringify(up)}`,
    "",
  ].join("\n");

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "wt-")));
  repo = path.join(root, "shop");
  tree = path.join(root, "shop-feature");
  fs.mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  fs.writeFileSync(
    path.join(repo, product().manifestYml),
    manifest("run main"),
  );
  git(repo, "add", product().manifestYml);
  git(repo, "commit", "-q", "-m", "one");
  git(repo, "worktree", "add", "-q", "-b", "w/feature", tree);
});

afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const code = (asked: string) => {
  const r = findWorktree(repo, asked);
  return r.ok ? "ok" : r.code;
};

describe("issue 3420: which folder a worktree run may use", () => {
  it("takes a listed worktree by folder or by branch", () => {
    const by = { ok: true, dir: tree, branch: "w/feature" };
    expect(findWorktree(repo, tree)).toEqual(by);
    expect(findWorktree(repo, "w/feature")).toEqual(by);
  });

  it("refuses the main checkout, by folder or by branch", () => {
    expect(code(repo)).toBe("main-checkout");
    expect(code("main")).toBe("main-checkout");
  });

  it("refuses a folder git doesn't list, and a path leading out of one", () => {
    const other = path.join(root, "elsewhere");
    fs.mkdirSync(other);
    expect(code(other)).toBe("not-a-worktree");
    expect(code(`${tree}/../elsewhere`)).toBe("not-a-worktree");
    fs.symlinkSync(other, path.join(tree, "out"));
    expect(code(path.join(tree, "out"))).toBe("not-a-worktree");
    expect(code("no-such-branch")).toBe("not-a-worktree");
  });

  it("refuses a listed folder whose git is another repo's", () => {
    const forged = path.join(root, "forged");
    git(repo, "worktree", "add", "-q", "-b", "w/forged", forged);
    fs.rmSync(forged, { recursive: true, force: true });
    fs.mkdirSync(forged);
    git(forged, "init", "-q", "-b", "w/forged");
    git(forged, "commit", "-q", "--allow-empty", "-m", "x");
    expect(code(forged)).toBe("not-a-worktree");
  });

  it("refuses a detached head, and a branch with a text-direction character", () => {
    const loose = path.join(root, "loose");
    git(repo, "worktree", "add", "-q", "--detach", loose);
    expect(code(loose)).toBe("no-branch");
    const sly = path.join(root, "sly");
    git(repo, "worktree", "add", "-q", "-b", "w/\u202Eniam", sly);
    expect(code(sly)).toBe("bad-characters");
  });

  it("runs no program the repo's config names", () => {
    const hook = path.join(root, "fsmonitor.sh");
    const mark = path.join(root, "ran");
    fs.writeFileSync(hook, `#!/bin/sh\ntouch ${mark}\n`, { mode: 0o755 });
    git(repo, "config", "core.fsmonitor", hook);
    findWorktree(repo, tree);
    expect(fs.existsSync(mark)).toBe(false);
    git(repo, "config", "--unset", "core.fsmonitor");
  });
});
