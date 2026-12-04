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

const ISSUE = /\bissues?\s+#?(\d+)/gi;

export const itemsFrom = (text) => [
  ...new Set([...text.matchAll(ISSUE)].map((m) => Number(m[1]))),
];

export function itemsOfTag(annotation) {
  const line = annotation.split("\n").find((l) => /^\s*items\s*:/i.test(l));
  return line ? [...new Set((line.match(/\d+/g) ?? []).map(Number))] : [];
}

const prNumbers = (subjects) =>
  subjects
    .map(
      (s) => /^Merge PR (\d+):/.exec(s) ?? /^Merge pull request #(\d+)/.exec(s),
    )
    .filter(Boolean)
    .map((m) => Number(m[1]));

const bumpText = (text, edit) => {
  const j = JSON.parse(text);
  edit(j);
  return `${JSON.stringify(j, null, 2)}\n`;
};

export function bumpVersions(files, den, version) {
  return {
    "package.json": bumpText(files["package.json"], (j) => {
      j.version = version;
    }),
    "package-lock.json": bumpText(files["package-lock.json"], (j) => {
      j.version = version;
      j.packages[""].version = version;
    }),
    "examples/distribution/package.json": bumpText(
      files["examples/distribution/package.json"],
      (j) => {
        j.dependencies[den] = version;
      },
    ),
  };
}

export const VERSION_FILES = [
  "package.json",
  "package-lock.json",
  "examples/distribution/package.json",
];

export function makeVersionCommit(git, { sha, version, message, key }) {
  const files = Object.fromEntries(
    VERSION_FILES.map((f) => [f, git(["show", `${sha}:${f}`])]),
  );
  const den = JSON.parse(files["package.json"]).name;
  const next = bumpVersions(files, den, version);
  const idx = path.join(os.tmpdir(), `den-train-index-${process.pid}`);
  const env = { ...process.env, GIT_INDEX_FILE: idx };
  try {
    git(["read-tree", sha], { env });
    for (const f of VERSION_FILES) {
      const blob = git(["hash-object", "-w", "--stdin"], { input: next[f] });
      git(["update-index", "--cacheinfo", `100644,${blob},${f}`], { env });
    }
    const tree = git(["write-tree"], { env });
    return git([
      "-c",
      "gpg.format=ssh",
      "-c",
      `user.signingkey=${key}`,
      "commit-tree",
      "-S",
      tree,
      "-p",
      sha,
      "-m",
      message,
    ]);
  } finally {
    fs.rmSync(idx, { force: true });
  }
}

async function runTrainInner(deps) {
  const { git, checkRuns, alert, out, lockDir, signingKey, dryRun, pr } = deps;
  if (!takeLock(lockDir)) {
    out("train: already-running");
    return { code: "already-running" };
  }
  const sign = (args) =>
    git([
      "-c",
      "gpg.format=ssh",
      "-c",
      `user.signingkey=${signingKey}`,
      ...args,
    ]);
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
    const own = await tryStep(
      "version",
      () => JSON.parse(git(["show", `${sha}:package.json`])).version,
    );
    const version = own.replace(/-.*$/, "");
    const prefix = `v${version}-dev.`;
    const tags = (await tryStep("tags", () => git(["tag", "-l", `${prefix}*`])))
      .split("\n")
      .filter((t) => /^v\d+\.\d+\.\d+-dev\.\d+$/.test(t));
    const num = (t) => Number(t.slice(prefix.length));
    const last = tags.sort((a, b) => num(b) - num(a))[0];
    if (last) {
      const at = await tryStep("tags", () =>
        git(["rev-parse", `${last}^{commit}`]),
      );
      if (await tryStep("tags", () => isAncestor(git, sha, at))) {
        out(`train: nothing-new (${last} already holds ${sha})`);
        return { code: "nothing-new", sha, last };
      }
    }
    const ownN = Number(/-dev\.(\d+)$/.exec(own)?.[1] ?? 0);
    const resume = ownN >= 1 && ownN > (last ? num(last) : 0);
    const tag = resume ? `v${own}` : `${prefix}${last ? num(last) + 1 : 1}`;
    const old = last
      ? itemsOfTag(
          await tryStep("items", () =>
            git(["tag", "-l", "--format=%(contents)", last]),
          ),
        )
      : [];
    const merged = await tryStep("items", async () => {
      const subjects = git([
        "log",
        "--first-parent",
        "--format=%s",
        `${last ?? MAIN}..${sha}`,
      ])
        .split("\n")
        .filter(Boolean)
        .reverse();
      const found = [];
      for (const s of subjects) {
        found.push(...itemsFrom(s));
        for (const n of prNumbers([s])) {
          const p = await pr.get(n);
          found.push(...itemsFrom(`${p.title}\n${p.body ?? ""}`));
        }
      }
      return found;
    });
    const items = [...new Set([...old, ...merged])];
    if (!items.length) {
      out(`train: no-items (${sha} names no issue since ${last ?? "main"})`);
      return { code: "no-items", sha };
    }
    if (dryRun) {
      out(`train: would-cut ${tag} at ${sha} items: ${items.join(", ")}`);
      return { code: "would-cut", sha, tag, items };
    }
    let target = sha;
    if (!resume) {
      const dev = tag.slice(1);
      const vc = await tryStep("version-commit", () =>
        deps.versionCommit({
          sha,
          version: dev,
          message: `Version: ${dev}`,
          key: signingKey,
        }),
      );
      const branch = `train/${tag}`;
      await tryStep("push-branch", () =>
        git(["push", "origin", `${vc}:refs/heads/${branch}`]),
      );
      const n = await tryStep("open-pr", () =>
        pr.open({
          branch,
          title: `Version: ${dev}`,
          body: `The daily train's version commit for ${tag} (issue 2266). It changes only the version fields.`,
        }),
      );
      await tryStep("merge-pr", () => pr.merge(n));
      const end = Date.now() + (deps.mergeWaitMs ?? 7_200_000);
      for (;;) {
        const v = await tryStep("wait-merge", () => pr.view(n));
        if (v.state === "MERGED") {
          target = v.mergeCommit;
          break;
        }
        if (v.state === "CLOSED")
          throw new Step("wait-merge", "version-pr-closed");
        if (Date.now() > end)
          throw new Step("wait-merge", "wait-merge-timeout");
        await deps.sleep(60_000);
      }
      await tryStep("fetch", () =>
        git(["fetch", "origin", "next/queue", "--tags"]),
      );
    }
    const message = `${tag}\n\nitems: ${items.join(", ")}\n\nThe daily train: the newest next/queue commit with ci-ok green that contains main.`;
    await tryStep("sign", () =>
      sign(["tag", "-s", "-m", message, tag, target]),
    );
    await tryStep("push", () => git(["push", "origin", tag]));
    out(`train: cut ${tag} at ${target} items: ${items.join(", ")}`);
    return { code: "cut", sha: target, tag, items };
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

export async function runTrain(deps) {
  const r = await runTrainInner(deps);
  if (r.code !== "already-running" && !deps.dryRun)
    (deps.record ?? (() => {}))({
      at: new Date().toISOString(),
      code: r.code,
      step: r.step ?? null,
      tag: r.tag ?? null,
    });
  return r;
}

export function lastRunLine(file) {
  try {
    const r = JSON.parse(fs.readFileSync(file, "utf8"));
    return `train: last ${r.code}${r.step ? ` step=${r.step}` : ""}${r.tag ? ` tag=${r.tag}` : ""} at ${r.at}`;
  } catch {
    return "train: last none";
  }
}

const launchPath = () =>
  [
    path.dirname(process.execPath),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
  ].join(":");

export function plist({ node, script, repo, log }) {
  const arg = (s) => `<string>${s}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key>${arg(LABEL)}
<key>ProgramArguments</key><array>${arg(node)}${arg(script)}</array>
<key>EnvironmentVariables</key><dict><key>PATH</key>${arg(launchPath())}</dict>
<key>WorkingDirectory</key>${arg(repo)}
<key>StartCalendarInterval</key><dict><key>Hour</key><integer>10</integer><key>Minute</key><integer>0</integer></dict>
<key>StandardOutPath</key>${arg(log)}
<key>StandardErrorPath</key>${arg(log)}
</dict></plist>
`;
}

const plistPath = () =>
  path.join(os.homedir(), "Library/LaunchAgents", `${LABEL}.plist`);
const stateFile = (env) =>
  env.DEN_TRAIN_STATE ||
  path.join(os.homedir(), "Library/Logs/den-train-last.json");
const domain = () => `gui/${os.userInfo().uid}`;

const realGit =
  (cwd) =>
  (args, o = {}) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      env: o.env ?? process.env,
      input: o.input,
    }).trim();

const gh = (cwd, args) =>
  execFileSync("gh", args, { cwd, encoding: "utf8" }).trim();

const ghPr = (cwd, repo) => ({
  get: async (n) => JSON.parse(gh(cwd, ["api", `repos/${repo}/pulls/${n}`])),
  open: async ({ branch, title, body }) =>
    Number(
      gh(cwd, [
        "pr",
        "create",
        "--repo",
        repo,
        "--base",
        "next/queue",
        "--head",
        branch,
        "--title",
        title,
        "--body",
        body,
      ]).match(/(\d+)\s*$/)[1],
    ),
  merge: async (n) =>
    gh(cwd, ["pr", "merge", String(n), "--repo", repo, "--auto", "--merge"]),
  view: async (n) => {
    const v = JSON.parse(
      gh(cwd, [
        "pr",
        "view",
        String(n),
        "--repo",
        repo,
        "--json",
        "state,mergeCommit",
      ]),
    );
    return { state: v.state, mergeCommit: v.mergeCommit?.oid };
  },
});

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
    git: realGit(cwd),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    versionCommit: (a) => makeVersionCommit(realGit(cwd), a),
    pr: ghPr(cwd, repo),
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
    record: (r) => {
      fs.mkdirSync(path.dirname(stateFile(env)), { recursive: true });
      fs.writeFileSync(stateFile(env), JSON.stringify(r));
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
    const line = lastRunLine(stateFile(env));
    process.stdout.write(`${line}\n`);
    return r.status === 0 && !/last (failed|none)/.test(line) ? 0 : 1;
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
