#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PATH_OF = { Read: "file_path", Grep: "path", Glob: "path" };

const real = (p) => {
  try {
    return fs.realpathSync.native(p);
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

const readGitFile = (tree) =>
  fs.readFileSync(path.join(tree, ".git"), "utf8").trim();

function pointsBack(tree, registry) {
  try {
    const text = readGitFile(tree);
    if (!text.startsWith("gitdir:")) return false;
    const entry = real(path.resolve(tree, text.slice(7).trim()));
    return !!entry && path.dirname(entry) === registry;
  } catch {
    return false;
  }
}

function checkoutOf(repo) {
  let at = real(repo);
  while (at && !fs.lstatSync(path.join(at, ".git"), { throwIfNoEntry: false }))
    at = path.dirname(at) === at ? null : path.dirname(at);
  return at;
}

const gitDirNamedBy = (top) =>
  real(path.resolve(top, readGitFile(top).slice("gitdir:".length).trim()));

const keptInside = (top, common) =>
  path.dirname(common) === top && path.basename(common) !== ".git";

function setToWorkIn(common, top) {
  const tree = git(common, ["config", "-f", "config", "core.worktree"]).trim();
  return real(path.resolve(common, tree)) === top;
}

function namedBack(top) {
  const dot = path.join(top, ".git");
  const entry = path.resolve(top, readGitFile(top).slice(7).trim());
  const back = fs.readFileSync(path.join(entry, "gitdir"), "utf8").trim();
  return real(path.resolve(entry, back)) === real(dot);
}

function ownRegistry(common) {
  const at = path.join(common, "worktrees");
  return real(at) === at ? at : null;
}

function ownsCommon(repo, common) {
  const top = checkoutOf(repo);
  if (!top) return false;
  const dot = path.join(top, ".git");
  const st = fs.lstatSync(dot);
  if (st.isDirectory()) return common === real(dot);
  if (!st.isFile()) return false;
  if (gitDirNamedBy(top) === common)
    return keptInside(top, common) || setToWorkIn(common, top);
  return pointsBack(top, ownRegistry(common)) && namedBack(top);
}

const isLink = (p) => fs.lstatSync(path.resolve(p)).isSymbolicLink();

function asAtLaunch(pins, repo, common) {
  if (!pins) return true;
  const [top, git_] = pins[repo] ?? [];
  return !!top && checkoutOf(repo) === top && common === git_;
}

export function worktreesOf(repo, home = process.env.HOME, pins = null) {
  try {
    if (isLink(repo)) return [];
    const common = git(repo, ["rev-parse", "--git-common-dir"]).trim();
    const shared = real(path.resolve(repo, common));
    if (!shared || !asAtLaunch(pins, repo, shared)) return [];
    if (!ownsCommon(repo, shared)) return [];
    const registry = ownRegistry(shared);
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

export function readsWorktree(input, repos, pins = null) {
  const at = askedPath(input);
  return (
    !!at &&
    repos.some((r) =>
      worktreesOf(r, process.env.HOME, pins).some((t) => under(at, t)),
    )
  );
}

const SECRET_NAME =
  /^(\.env(\..*)?|\.netrc|\.npmrc|id_(rsa|ed25519|ecdsa)|.*\.(pem|key|p12|keychain-db))$/i;

export function readsAllowed(input, allowed) {
  const at = askedPath(input);
  if (!at || at.split(path.sep).some((part) => SECRET_NAME.test(part)))
    return false;
  return allowed.some((a) => {
    const to = real(a);
    return !!to && unmoved(a, to) && under(at, to);
  });
}

const unmoved = (given, to) =>
  path.resolve(given).toLowerCase() === to.toLowerCase();

const MOST_ENTRIES = 50_000;

function holdsSecret(dir) {
  const waiting = [dir];
  let seen = 0;
  while (waiting.length) {
    const at = waiting.pop();
    let entries;
    try {
      entries = fs.readdirSync(at, { withFileTypes: true });
    } catch (e) {
      if (e.code === "ENOTDIR") continue;
      return true;
    }
    for (const e of entries) {
      if (SECRET_NAME.test(e.name) || ++seen > MOST_ENTRIES) return true;
      if (e.isDirectory()) waiting.push(path.join(at, e.name));
    }
  }
  return false;
}

const inCheckout = (at, repos) =>
  repos.some((r) => {
    const to = real(r);
    return !!to && under(at, to);
  });

function decision(input, allowed, repos, pins) {
  if (readsWorktree(input, repos, pins)) return { permissionDecision: "allow" };
  if (!readsAllowed(input, allowed)) return null;
  if (input.tool_name !== "Grep" || !holdsSecret(askedPath(input)))
    return { permissionDecision: "allow" };
  if (inCheckout(askedPath(input), repos)) return null;
  return {
    permissionDecision: "deny",
    permissionDecisionReason:
      "This folder holds a key or secret file, or is too large to check. Grep one file, or a subfolder without secrets.",
  };
}

function main() {
  const valuesOf = (flag) =>
    process.argv.flatMap((a, i, all) =>
      a === flag && all[i + 1] ? [all[i + 1]] : [],
    );
  const input = JSON.parse(fs.readFileSync(0, "utf8"));
  const [pin] = valuesOf("--pin");
  const made = decision(
    input,
    valuesOf("--allow"),
    valuesOf("--repo"),
    pin ? JSON.parse(pin) : null,
  );
  if (!made) return;
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: "PreToolUse", ...made },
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
