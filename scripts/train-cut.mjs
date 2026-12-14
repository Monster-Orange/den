#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { holdingCut, warnExpiring } from "./quarantine-expiry.mjs";
import { testedOf } from "./release-tree-check.mjs";
import { alertPath, raise } from "./train-alert.mjs";
import {
  isAncestor,
  openOrResume,
  QUEUE,
  redact,
  retrier,
  Step,
  testedLookup,
  treeIsTested,
  tryStep,
  waitMerge,
} from "./train-pr.mjs";

export { testedLookup };

const MAIN = "origin/main";
const SCAN = 50;
export const LABEL = "local.den.train";

export function takeLock(dir) {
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

const SUBJECT = /\(issues?\s+(#?\d+(?:\s*(?:,|and)\s*#?\d+)*)\s*(?=[,)])/gi;
const CLOSES =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+(?:https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/|([\w.-]+\/[\w.-]+)?#)(\d+)/gi;
const QUOTED = /<!--[\s\S]*?-->|```[\s\S]*?```|`[^`\n]*`/g;

export const itemsOfSubject = (subject) =>
  [...subject.matchAll(SUBJECT)].flatMap((m) => m[1].match(/\d+/g).map(Number));

export const closedBy = (body, repo) =>
  [
    ...String(body ?? "")
      .replace(QUOTED, " ")
      .matchAll(CLOSES),
  ]
    .filter((m) => {
      const named = m[1] ?? m[2];
      return !named || named.toLowerCase() === String(repo).toLowerCase();
    })
    .map((m) => Number(m[3]));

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

export function makeMainMerge(git, { sha, main, tree, key }) {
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
    "-p",
    main,
    "-m",
    "Merge main into next/queue",
  ]);
}

function mainToBring(git, sha) {
  if (isAncestor(git, MAIN, sha)) return null;
  const kept = git(["rev-parse", `${sha}^{tree}`]);
  let tree = null;
  try {
    tree = git(["merge-tree", "--write-tree", sha, MAIN]);
  } catch (e) {
    if (e.status !== 1) throw e;
  }
  if (tree !== kept) {
    const stop = new Step("main", "main-differs");
    stop.paths = git(["diff", "--name-only", sha, tree ?? MAIN])
      .split("\n")
      .filter(Boolean);
    throw stop;
  }
  return { sha, tree, main: git(["rev-parse", MAIN]) };
}

async function bringMain(deps, { sha, main, tree }) {
  const { git, signingKey: key } = deps;
  const branch = `b/main-into-queue-${main.slice(0, 12)}`;
  const n = await openOrResume(deps, {
    branch,
    title: "Merge main into next/queue",
    body: "The daily train brings main into next/queue before it cuts. It changes no files.",
    holds: (head) =>
      isAncestor(git, sha, head) &&
      isAncestor(git, MAIN, head) &&
      git(["rev-parse", `${head}^{tree}`]) === tree,
    build: () =>
      tryStep("main", () => deps.mainMerge({ sha, main, tree, key })),
  });
  await waitMerge(deps, {
    n,
    branch,
    fits: (would) =>
      would === git(["rev-parse", `${QUEUE}^{tree}`]) ? [] : null,
  });
  await retrier(deps)("fetch", () =>
    git(["fetch", "origin", "next/queue", "main", "--tags"]),
  );
  const tip = git(["rev-parse", QUEUE]);
  if (!isAncestor(git, MAIN, tip)) throw new Step("main", "tip-lacks-main");
  return tip;
}

const quarantineAt = (git, sha) =>
  tryStep("quarantine", () =>
    JSON.parse(git(["show", `${sha}:tests/quarantine.json`])),
  );

async function warnOfExpiry(deps, sha) {
  try {
    await warnExpiring(await quarantineAt(deps.git, sha), {
      now: deps.now?.() ?? new Date(),
      issue: deps.issue,
      warn: deps.warn,
    });
  } catch (e) {
    const detail = redact((e.cause ?? e).message);
    deps.out("train: quarantine-warning-failed");
    await deps.alert({
      step: "quarantine-warning",
      code: "quarantine-warning-failed",
      detail,
    });
  }
}

async function runTrainInner(deps) {
  const { git, alert, out, lockDir, signingKey, dryRun, pr } = deps;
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
    let sha = commits[0];
    if (!sha) throw new Step("list", "list-failed");
    if (!dryRun) await warnOfExpiry(deps, sha);
    const held = holdingCut(
      await quarantineAt(git, sha),
      deps.now?.() ?? new Date(),
    );
    if (held.length) {
      const stop = new Step("quarantine", "quarantine-expiring");
      stop.entries = held;
      throw stop;
    }
    const behind = await tryStep("main", () => mainToBring(git, sha));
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
        out(`train: no-new-commits (${last} already holds ${sha})`);
        return { code: "no-new-commits", sha, last };
      }
    }
    const ownN = Number(/-dev\.(\d+)$/.exec(own)?.[1] ?? 0);
    const tag = `${prefix}${Math.max(ownN, last ? num(last) : 0) + 1}`;
    const old = last
      ? itemsOfTag(
          await tryStep("items", () =>
            git(["tag", "-l", "--format=%(contents)", last]),
          ),
        )
      : [];
    const itemsUpTo = (end) =>
      tryStep("items", async () => {
        const merges = git([
          "log",
          "--first-parent",
          "--format=%H%x09%P%x09%s",
          `${last ?? MAIN}..${end}`,
        ])
          .split("\n")
          .filter(Boolean)
          .reverse();
        const found = [];
        for (const line of merges) {
          const [, parents, subject] = line.split("\t");
          found.push(...itemsOfSubject(subject));
          const [n] = prNumbers([subject]);
          if (!n) continue;
          const p = await pr.get(n);
          found.push(...closedBy(p.body, p.base?.repo?.full_name));
          const [mainline, branch] = parents.split(" ");
          if (branch)
            found.push(
              ...git(["log", "--format=%s", `${mainline}..${branch}`])
                .split("\n")
                .flatMap(itemsOfSubject),
            );
        }
        return [...new Set([...old, ...found])];
      });
    let items = await itemsUpTo(sha);
    if (!items.length) {
      out(`train: no-items (${sha} names no issue since ${last ?? "main"})`);
      return { code: "no-items", sha };
    }
    if (dryRun) {
      out(`train: would-cut ${tag} at ${sha} items: ${items.join(", ")}`);
      return { code: "would-cut", sha, tag, items };
    }
    if (behind) sha = await tryStep("main", () => bringMain(deps, behind));
    const dev = tag.slice(1);
    const branch = `train/${tag}`;
    const n = await openOrResume(deps, {
      branch,
      title: `Version: ${dev}`,
      body: `The daily train's version commit for ${tag}. It changes only the version fields.`,
      holds: (head) =>
        isAncestor(git, sha, head) &&
        git(["diff", "--name-only", sha, head])
          .split("\n")
          .filter(Boolean)
          .every((f) => VERSION_FILES.includes(f)) &&
        JSON.parse(git(["show", `${head}:package.json`])).version === dev,
      build: () =>
        tryStep("version-commit", () =>
          deps.versionCommit({
            sha,
            version: dev,
            message: `Version: ${dev}`,
            key: signingKey,
          }),
        ),
    });
    const merged = await waitMerge(deps, {
      n,
      branch,
      fits: async (would, head) => {
        const green = await deps.tested(head);
        return treeIsTested(would, green) ? green : null;
      },
    });
    const target = merged.commit;
    const retry = retrier(deps);
    const refetch = () =>
      retry("fetch", () => git(["fetch", "origin", "next/queue", "--tags"]));
    await refetch();
    const tree = await tryStep("tested-tree", () =>
      git(["rev-parse", `${target}^{tree}`]),
    );
    let green = merged.proof;
    for (let miss = 0; !treeIsTested(tree, green); miss++) {
      if (miss >= 2) throw new Step("tested-tree", "tree-untested");
      if (miss) {
        await deps.sleep(60_000);
        await refetch();
      }
      green = await retry("tested-tree", () => deps.tested(target));
    }
    items = await itemsUpTo(target);
    const message = `${tag}\n\nitems: ${items.join(", ")}\n\nThe daily train: the next/queue tip, as a version commit whose merge the full test run passed.`;
    await tryStep("sign", () =>
      sign(["tag", "-s", "-m", message, tag, target]),
    );
    await tryStep("push", () => git(["push", "origin", tag]));
    out(`train: cut ${tag} at ${target} items: ${items.join(", ")}`);
    return { code: "cut", sha: target, tag, items };
  } catch (e) {
    if (!(e instanceof Step)) throw e;
    out(`train: ${e.code} (step ${e.step})`);
    const detail = redact(e.cause?.message);
    if (detail) out(`train: detail ${detail}`);
    if (e.paths) out(`train: paths ${e.paths.join(", ")}`);
    for (const x of e.entries ?? [])
      out(`train: expiring ${x.expires} #${x.issue} ${x.file} › ${x.test}`);
    await alert({
      step: e.step,
      code: e.code,
      detail,
      ...(e.paths ? { paths: e.paths } : {}),
      ...(e.entries ? { entries: e.entries } : {}),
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

export function checkInstallPath(dir) {
  const git = (...a) =>
    execFileSync("git", ["-C", dir, ...a], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  try {
    if (!fs.existsSync(path.join(dir, "scripts/train-cut.mjs")))
      return "not-a-checkout";
    if (
      path.resolve(git("rev-parse", "--show-toplevel")) !== fs.realpathSync(dir)
    )
      return "not-a-checkout";
    const gitDir = path.resolve(dir, git("rev-parse", "--git-dir"));
    if (gitDir.split(path.sep).includes("worktrees")) return "is-a-worktree";
    if (git("status", "--porcelain")) return "not-clean";
    return "ok";
  } catch {
    return "not-a-checkout";
  }
}

const JOB_ENV = ["DEN_TRAIN_DEN_BIN", "DEN_TRAIN_ALERT_CMD"];

export function plist({ node, script, repo, log, env = {} }) {
  const xml = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
  const arg = (s) =>
    `<string>${String(s).replace(/[&<>"]/g, (c) => xml[c])}</string>`;
  const carried = JOB_ENV.filter((k) => env[k])
    .map((k) => `<key>${k}</key>${arg(env[k])}`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key>${arg(LABEL)}
<key>ProgramArguments</key><array>${arg(node)}${arg(script)}</array>
<key>EnvironmentVariables</key><dict><key>PATH</key>${arg(launchPath())}${carried}</dict>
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

export const ghText = (cwd, args) =>
  execFileSync("gh", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 << 20,
  }).trim();
const gh = ghText;

export function checksOf(rollup) {
  const state = (c) => String(c.conclusion || c.state || "").toUpperCase();
  if (!rollup.length) return "pending";
  if (
    rollup.some((c) =>
      [
        "FAILURE",
        "CANCELLED",
        "TIMED_OUT",
        "ERROR",
        "ACTION_REQUIRED",
      ].includes(state(c)),
    )
  )
    return "red";
  return rollup.every((c) =>
    ["SUCCESS", "SKIPPED", "NEUTRAL"].includes(state(c)),
  )
    ? "green"
    : "pending";
}

const ghPr = (cwd, repo) => ({
  get: async (n) => JSON.parse(gh(cwd, ["api", `repos/${repo}/pulls/${n}`])),
  find: async (branch) =>
    JSON.parse(
      gh(cwd, [
        "pr",
        "list",
        "--repo",
        repo,
        "--head",
        branch,
        "--base",
        "next/queue",
        "--state",
        "open",
        "--json",
        "number",
      ]),
    )[0]?.number ?? null,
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
  merge: async (n, head) =>
    gh(cwd, [
      "pr",
      "merge",
      String(n),
      "--repo",
      repo,
      "--merge",
      "--match-head-commit",
      head,
    ]),
  required: async () =>
    JSON.parse(gh(cwd, ["api", `repos/${repo}/rules/branches/next/queue`]))
      .filter((r) => r.type === "required_status_checks")
      .flatMap((r) =>
        (r.parameters?.required_status_checks ?? []).map((c) => c.context),
      ),
  close: async (n) => gh(cwd, ["pr", "close", String(n), "--repo", repo]),
  update: async (n) =>
    gh(cwd, ["api", "-X", "PUT", `repos/${repo}/pulls/${n}/update-branch`]),
  view: async (n) => {
    const v = JSON.parse(
      gh(cwd, [
        "pr",
        "view",
        String(n),
        "--repo",
        repo,
        "--json",
        "state,mergeCommit,headRefOid,statusCheckRollup",
      ]),
    );
    const rollup = v.statusCheckRollup ?? [];
    const checks = checksOf(rollup);
    const contexts = Object.fromEntries(
      rollup.map((c) => [c.name || c.context, c.conclusion || c.state]),
    );
    const out = {
      state: v.state,
      mergeCommit: v.mergeCommit?.oid,
      head: v.headRefOid,
      checks,
      contexts,
    };
    return out;
  },
});

const ghIssue = (cwd, repo) => ({
  comments: async (n) =>
    JSON.parse(
      gh(cwd, [
        "api",
        "--paginate",
        "--slurp",
        `repos/${repo}/issues/${n}/comments`,
      ]),
    )
      .flat()
      .map((c) => c.body ?? ""),
  comment: async (n, body) =>
    gh(cwd, ["issue", "comment", String(n), "--repo", repo, "--body", body]),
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
    mainMerge: (a) => makeMainMerge(realGit(cwd), a),
    tested: testedLookup({
      repo,
      get: (p) => JSON.parse(gh(cwd, ["api", p])),
      testedOf,
    }),
    record: (r) => {
      fs.mkdirSync(path.dirname(stateFile(env)), { recursive: true });
      fs.writeFileSync(stateFile(env), JSON.stringify(r));
    },
    issue: ghIssue(cwd, repo),
    alert: async (a) => {
      const paths = (a.paths ?? a.entries?.map((e) => e.file) ?? []).join(" ");
      process.stderr.write(
        `::error::train step ${a.step}: ${a.code}${paths && ` ${paths}`}\n`,
      );
      raise({ step: a.step, code: a.code, paths }, env, { dryRun });
    },
    warn: async (e) => {
      process.stdout.write(
        `::warning::quarantine-expiring ${e.expires} #${e.issue} ${e.file}\n`,
      );
      raise(
        { step: "quarantine-warning", code: "quarantine-expiring", entry: e },
        env,
        { dryRun },
      );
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
    const dir = argv.filter((a) => !a.startsWith("--"))[1];
    const check = dir ? checkInstallPath(path.resolve(dir)) : "no-path";
    if (check !== "ok") {
      process.stdout.write(`train: install-refused ${check}\n`);
      return 1;
    }
    const root = fs.realpathSync(dir);
    fs.mkdirSync(path.dirname(plistPath()), { recursive: true });
    fs.writeFileSync(
      plistPath(),
      plist({
        node: process.execPath,
        script: path.join(root, "scripts/train-cut.mjs"),
        repo: root,
        log,
        env,
      }),
    );
    const missing = alertPath(env, launchPath());
    if (missing !== "ok") process.stdout.write(`train: ${missing}\n`);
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
