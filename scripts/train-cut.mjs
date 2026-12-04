#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const QUEUE = "origin/next/queue";
const MAIN = "origin/main";
const SCAN = 50;
export const LABEL = "local.den.train";

class Step extends Error {
  constructor(step, code, cause) {
    super(`${step}: ${code}`);
    this.step = step;
    this.code = code;
    this.cause = cause;
  }
}

const tryStep = async (step, fn) => {
  try {
    return await fn();
  } catch (e) {
    throw new Step(step, `${step}-failed`, e);
  }
};

const isAncestor = (git, a, b) => {
  try {
    git(["merge-base", "--is-ancestor", a, b]);
    return true;
  } catch (e) {
    if (e.status === 1) return false;
    throw e;
  }
};

function takeLock(dir) {
  for (let i = 0; i < 2; i++) {
    try {
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, "pid"), String(process.pid));
      return true;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      const pid = Number(
        fs.readFileSync(path.join(dir, "pid"), "utf8").trim() || 0,
      );
      let alive = false;
      try {
        process.kill(pid, 0);
        alive = pid > 0;
      } catch (k) {
        alive = k.code === "EPERM";
      }
      if (alive) return false;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  return false;
}

export const itemsFrom = (text) =>
  [
    ...new Set(
      [...text.matchAll(/\b(?:fixes|closes|resolves)\s+#(\d+)/gi)].map((m) =>
        Number(m[1]),
      ),
    ),
  ].sort((a, b) => a - b);

export async function runTrain(deps) {
  const { git, checkRuns, alert, out, lockDir, signingKey, dryRun } = deps;
  if (!takeLock(lockDir)) {
    out("train: already-running");
    return { code: "already-running" };
  }
  try {
    if (!dryRun)
      await tryStep("fetch", () =>
        git(["fetch", "origin", "next/queue", "main", "--tags"]),
      );
    const commits = await tryStep("list", () =>
      git(["rev-list", "--first-parent", "-n", String(SCAN), QUEUE])
        .split("\n")
        .filter(Boolean),
    );
    let sha = null;
    for (const c of commits) {
      const withMain = await tryStep("main", () => isAncestor(git, MAIN, c));
      if (!withMain) continue;
      if ((await tryStep("ci-ok", () => checkRuns(c))) === "success") {
        sha = c;
        break;
      }
    }
    if (!sha) {
      out("train: no-green-tip");
      return { code: "no-green-tip" };
    }
    const version = await tryStep("version", () =>
      JSON.parse(git(["show", `${sha}:package.json`])).version.replace(
        /-.*$/,
        "",
      ),
    );
    const prefix = `v${version}-dev.`;
    const tags = (await tryStep("tags", () => git(["tag", "-l", `${prefix}*`])))
      .split("\n")
      .filter((t) => /^v\d+\.\d+\.\d+-dev\.\d+$/.test(t));
    const last = tags.sort(
      (a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)),
    )[0];
    if (last) {
      const at = await tryStep("tags", () =>
        git(["rev-parse", `${last}^{commit}`]),
      );
      if (await tryStep("tags", () => isAncestor(git, sha, at))) {
        out(`train: nothing-new (${last} already holds ${sha})`);
        return { code: "nothing-new", sha, last };
      }
    }
    const tag = `${prefix}${last ? Number(last.slice(prefix.length)) + 1 : 1}`;
    const items = itemsFrom(
      await tryStep("items", () =>
        git([
          "log",
          "--first-parent",
          "--format=%B",
          `${last ?? MAIN}..${sha}`,
        ]),
      ),
    );
    if (!items.length) {
      out(`train: no-items (${sha} names no issue since ${last ?? "main"})`);
      return { code: "no-items", sha };
    }
    if (dryRun) {
      out(`train: would-cut ${tag} at ${sha} items: ${items.join(", ")}`);
      return { code: "would-cut", sha, tag, items };
    }
    const message = `${tag}\n\nitems: ${items.join(", ")}\n\nThe daily train: the newest next/queue commit with ci-ok green that contains main.`;
    await tryStep("sign", () =>
      git([
        "-c",
        "gpg.format=ssh",
        "-c",
        `user.signingkey=${signingKey}`,
        "tag",
        "-s",
        "-m",
        message,
        tag,
        sha,
      ]),
    );
    await tryStep("push", () => git(["push", "origin", tag]));
    out(`train: cut ${tag} at ${sha} items: ${items.join(", ")}`);
    return { code: "cut", sha, tag, items };
  } catch (e) {
    if (!(e instanceof Step)) throw e;
    out(`train: ${e.code} (step ${e.step})`);
    await alert({
      step: e.step,
      code: e.code,
      detail: String(e.cause?.message ?? ""),
    });
    return { code: "failed", step: e.step };
  } finally {
    fs.rmSync(lockDir, { recursive: true, force: true });
  }
}

export function plist({ node, script, repo, log }) {
  const arg = (s) => `<string>${s}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key>${arg(LABEL)}
<key>ProgramArguments</key><array>${arg(node)}${arg(script)}</array>
<key>WorkingDirectory</key>${arg(repo)}
<key>StartCalendarInterval</key><dict><key>Hour</key><integer>10</integer><key>Minute</key><integer>0</integer></dict>
<key>StandardOutPath</key>${arg(log)}
<key>StandardErrorPath</key>${arg(log)}
</dict></plist>
`;
}

const plistPath = () =>
  path.join(os.homedir(), "Library/LaunchAgents", `${LABEL}.plist`);
const domain = () => `gui/${os.userInfo().uid}`;

function realDeps(env, dryRun) {
  const cwd = env.DEN_TRAIN_REPO_DIR || process.cwd();
  const repo =
    env.DEN_TRAIN_REPO ||
    execFileSync(
      "gh",
      ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"],
      { cwd, encoding: "utf8" },
    ).trim();
  return {
    dryRun,
    git: (args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim(),
    checkRuns: async (sha) => {
      const r = JSON.parse(
        execFileSync(
          "gh",
          ["api", `repos/${repo}/commits/${sha}/check-runs?check_name=ci-ok`],
          { cwd, encoding: "utf8" },
        ),
      );
      return r.check_runs.find((c) => c.name === "ci-ok")?.conclusion ?? "none";
    },
    alert: async (a) => {
      process.stderr.write(`::error::train step ${a.step}: ${a.code}\n`);
      const cmd = env.DEN_TRAIN_ALERT_CMD;
      if (cmd)
        spawnSync(cmd, [], {
          shell: true,
          env: { ...env, TRAIN_STEP: a.step, TRAIN_CODE: a.code },
        });
    },
    out: (l) => process.stdout.write(`${l}\n`),
    lockDir: env.DEN_TRAIN_LOCK || path.join(os.tmpdir(), "den-train-cut.lock"),
    signingKey:
      env.DEN_TRAIN_SIGNING_KEY ||
      path.join(os.homedir(), ".ssh/den_agents_signing"),
  };
}

export async function main(argv, env = process.env) {
  const [cmd] = argv.filter((a) => !a.startsWith("--"));
  const script = fileURLToPath(import.meta.url);
  const repo = env.DEN_TRAIN_REPO_DIR || process.cwd();
  const log = path.join(os.homedir(), "Library/Logs/den-train.log");
  if (cmd === "plist") {
    process.stdout.write(plist({ node: process.execPath, script, repo, log }));
    return 0;
  }
  if (cmd === "install") {
    fs.mkdirSync(path.dirname(plistPath()), { recursive: true });
    fs.writeFileSync(
      plistPath(),
      plist({ node: process.execPath, script, repo, log }),
    );
    spawnSync("launchctl", ["bootout", `${domain()}/${LABEL}`]);
    const r = spawnSync("launchctl", ["bootstrap", domain(), plistPath()], {
      stdio: "inherit",
    });
    process.stdout.write(
      `train: ${r.status === 0 ? "installed" : "install-failed"}\n`,
    );
    return r.status === 0 ? 0 : 1;
  }
  if (cmd === "status") {
    const r = spawnSync("launchctl", ["print", `${domain()}/${LABEL}`], {
      encoding: "utf8",
    });
    process.stdout.write(
      `train: ${r.status === 0 ? "installed" : "not-installed"}\n`,
    );
    return r.status === 0 ? 0 : 1;
  }
  const r = await runTrain(realDeps(env, argv.includes("--dry-run")));
  return r.code === "failed" ? 1 : 0;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  main(process.argv.slice(2)).then((c) => process.exit(c));
}
