import { execFileSync } from "node:child_process";
import fs from "node:fs";

export type CheckoutRefusal =
  | "not-a-worktree"
  | "main-checkout"
  | "no-branch"
  | "bad-characters";

export type Checkout =
  | { ok: true; dir: string; branch: string }
  | { ok: false; code: CheckoutRefusal };

export const HIDDEN_CHARS =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;

function git(dir: string, args: string[]): string {
  return execFileSync(
    "git",
    [
      "--no-replace-objects",
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=/dev/null",
      "-C",
      dir,
      ...args,
    ],
    {
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 10_000,
      encoding: "utf-8",
    },
  );
}

const real = (p: string): string | null => {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
};

const commonDir = (dir: string): string | null => {
  try {
    const out = git(dir, [
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    ]);
    return real(out.replace(/\n$/, ""));
  } catch {
    return null;
  }
};

function listed(repoDir: string): { dir: string; branch: string | null }[] {
  return git(repoDir, ["worktree", "list", "--porcelain", "-z"])
    .split("\0\0")
    .map((block) => block.split("\0"))
    .flatMap((lines) => {
      const value = (key: string) =>
        lines.find((l) => l.startsWith(`${key} `))?.slice(key.length + 1);
      const dir = value("worktree");
      const ref = value("branch");
      return dir
        ? [{ dir, branch: ref?.replace(/^refs\/heads\//, "") ?? null }]
        : [];
    });
}

export function findWorktree(repoDir: string, asked: string): Checkout {
  const no = (code: CheckoutRefusal): Checkout => ({ ok: false, code });
  let trees: ReturnType<typeof listed>;
  try {
    trees = listed(repoDir);
  } catch {
    return no("not-a-worktree");
  }
  const at = asked.startsWith("/") ? real(asked) : null;
  const hit = asked.startsWith("/")
    ? trees.find((t) => t.dir === at)
    : trees.find((t) => t.branch === asked);
  if (!hit) return no("not-a-worktree");
  if (hit === trees[0] || real(hit.dir) === real(repoDir))
    return no("main-checkout");
  const own = commonDir(repoDir);
  if (!own || real(hit.dir) !== hit.dir || commonDir(hit.dir) !== own)
    return no("not-a-worktree");
  if (!hit.branch) return no("no-branch");
  if (HIDDEN_CHARS.test(hit.branch) || HIDDEN_CHARS.test(hit.dir))
    return no("bad-characters");
  return { ok: true, dir: hit.dir, branch: hit.branch };
}
