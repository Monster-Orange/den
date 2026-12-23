#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PATH_OF = { Read: "file_path", Grep: "path", Glob: "path" };

const real = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
};

const under = (p, dir) => p === dir || p.startsWith(dir + path.sep);

const git = (repo, args) =>
  execFileSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 5000,
    env: Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_DIR")),
    ),
  });

function pointsBack(tree, registry) {
  try {
    const text = fs.readFileSync(path.join(tree, ".git"), "utf8").trim();
    if (!text.startsWith("gitdir:")) return false;
    const entry = real(path.resolve(tree, text.slice(7).trim()));
    return !!entry && path.dirname(entry) === registry;
  } catch {
    return false;
  }
}

export function worktreesOf(repo, home = process.env.HOME) {
  try {
    const common = git(repo, ["rev-parse", "--git-common-dir"]).trim();
    const registry = real(path.join(path.resolve(repo, common), "worktrees"));
    if (!registry) return [];
    const mine = home && real(home);
    return git(repo, ["worktree", "list", "--porcelain"])
      .split("\n")
      .filter((l) => l.startsWith("worktree "))
      .map((l) => real(l.slice("worktree ".length)))
      .filter((t) => t && !(mine && under(mine, t)) && pointsBack(t, registry));
  } catch {
    return [];
  }
}

function askedPath(input) {
  const key = PATH_OF[input?.tool_name];
  const asked = key && input.tool_input?.[key];
  if (typeof asked !== "string" || !asked) return null;
  if (input.tool_name === "Glob") {
    const pattern = String(input.tool_input.pattern ?? "");
    if (path.isAbsolute(pattern) || pattern.includes("..")) return null;
  }
  return real(path.resolve(input.cwd ?? process.cwd(), asked));
}

export function readsWorktree(input, repos) {
  const at = askedPath(input);
  return !!at && repos.some((r) => worktreesOf(r).some((t) => under(at, t)));
}

const SECRET_NAME =
  /^(\.env(\..*)?|\.netrc|\.npmrc|id_(rsa|ed25519|ecdsa)|.*\.(pem|key|p12|keychain-db))$/i;

export function readsAllowed(input, allowed) {
  const at = askedPath(input);
  if (!at || at.split(path.sep).some((part) => SECRET_NAME.test(part)))
    return false;
  return allowed.some((a) => {
    const to = real(a);
    return !!to && under(at, to);
  });
}

function main() {
  const valuesOf = (flag) =>
    process.argv.flatMap((a, i, all) =>
      a === flag && all[i + 1] ? [all[i + 1]] : [],
    );
  const input = JSON.parse(fs.readFileSync(0, "utf8"));
  if (
    !readsAllowed(input, valuesOf("--allow")) &&
    !readsWorktree(input, valuesOf("--repo"))
  )
    return;
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "allow",
      },
    }),
  );
}

function isMain() {
  try {
    return (
      !!process.argv[1] &&
      fs.realpathSync(process.argv[1]) ===
        fs.realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
}
if (isMain())
  try {
    main();
  } catch {
    process.exit(0);
  }
