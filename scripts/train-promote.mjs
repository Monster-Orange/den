#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkInstallPath,
  ghText,
  makeVersionCommit,
  takeLock,
  VERSION_FILES,
} from "./train-cut.mjs";
import { isAncestor, redact, Step, tryStep } from "./train-pr.mjs";

export const LABEL = "local.den.promote";
export const BED_CONTEXT = "release/bed";
export const PROMOTE_CONTEXT = "release/promote";
const NO_RUN_MS = 15 * 60_000;
const DEV_TAG = /^v(\d+)\.(\d+)\.(\d+)-dev\.(\d+)$/;
const HERE = path.dirname(fileURLToPath(import.meta.url));

const devTags = (tags) => {
  const parts = (t) => DEV_TAG.exec(t).slice(1).map(Number);
  return tags
    .filter((t) => DEV_TAG.test(t))
    .sort((a, b) => {
      const [x, y] = [parts(a), parts(b)];
      const i = x.findIndex((n, j) => n !== y[j]);
      return i < 0 ? 0 : y[i] - x[i];
    });
};

const versionOf = (tag) => tag.slice(1).replace(/-dev\.\d+$/, "");

const namesTag = (description, tag) =>
  new RegExp(`(^|\\s)${tag.replace(/\./g, "\\.")}(?![\\w.-])`).test(
    String(description ?? ""),
  );

const counted = (text, toRun) =>
  toRun ? `${text} fail_to_run=${toRun}` : text;

export function allStatuses(gh, repo, sha) {
  return JSON.parse(
    gh(
      "api",
      `repos/${repo}/commits/${sha}/statuses?per_page=100`,
      "--paginate",
      "--slurp",
    ),
  ).flat();
}

function requiredItems(git) {
  const file = ".github/release-required-items";
  if (!git(["ls-tree", "origin/main", "--", file])) return [];
  const lines = git(["show", `origin/main:${file}`])
    .split(/\s+/)
    .filter(Boolean);
  if (lines.some((n) => !/^\d+$/.test(n)))
    throw new Step("required-item", "bad-required-list");
  return lines;
}

export const testerList = (text) =>
  String(text ?? "")
    .split(/[\s,]+/)
    .filter(Boolean);

function checkCreator(creators, status) {
  if (!creators?.length) throw new Step("bed-creator", "no-bed-testers");
  if (!creators.includes(status.creator?.login))
    throw new Step("bed-creator", "bed-wrong-creator");
}

function checkItems(git, statuses, tag, creators) {
  for (const n of requiredItems(git)) {
    const s = statuses.find((x) => x.context === `release/bed-item/${n}`);
    let code;
    if (!s) code = "bed-item-missing";
    else if (s.state !== "success") code = "bed-item-not-passed";
    else if (!namesTag(s.description, tag)) code = "bed-item-other-tag";
    else if (!creators.includes(s.creator?.login))
      code = "bed-item-wrong-creator";
    if (code) throw new Step(`bed-item-${n}`, code);
  }
}

function checkCommit(deps, { dev, sha, version }) {
  const { git, root } = deps;
  const signers = path.join(root, ".github/release-signers");
  try {
    git(["-c", `gpg.ssh.allowedSignersFile=${signers}`, "verify-commit", sha]);
  } catch (e) {
    throw new Step("version-commit", "unsigned-commit", e);
  }
  try {
    execFileSync(
      process.execPath,
      [path.join(HERE, "release-version-diff.mjs"), dev, sha, version],
      { cwd: root, stdio: "pipe" },
    );
  } catch (e) {
    throw new Step("version-diff", "not-version-only", e);
  }
}

const relHead = (git, tag) =>
  git(["ls-remote", "origin", `refs/heads/rel/${tag.slice(1)}`]).split(/\s/)[0];

async function versionCommit(deps, { dev, tag, version }) {
  const { git, signingKey: key } = deps;
  const branch = `rel/${tag.slice(1)}`;
  const head = await tryStep("rel-branch", () => {
    const at = relHead(git, tag);
    if (at) git(["fetch", "origin", `refs/heads/${branch}`]);
    return at;
  });
  if (head && !isAncestor(git, head, dev)) {
    const fits =
      git(["log", "-1", "--format=%P", head]) === dev &&
      git(["diff", "--name-only", dev, head])
        .split("\n")
        .every((f) => VERSION_FILES.includes(f) || f === "CHANGELOG.md");
    if (!fits) throw new Step("rel-branch", "rel-branch-differs");
    checkCommit(deps, { dev, sha: head, version });
    return head;
  }
  const sha = await tryStep("version-commit", () =>
    makeVersionCommit(git, { sha: dev, version, message: version, key }),
  );
  checkCommit(deps, { dev, sha, version });
  await tryStep("push", () =>
    git(["push", "origin", `${sha}:refs/heads/${branch}`]),
  );
  return sha;
}

async function follow(deps, { dev, tag, pending }, at) {
  const note = String(pending.description ?? "");
  const sha =
    /\bsha=([0-9a-f]{40})\b/.exec(note)?.[1] ?? relHead(deps.git, tag);
  at.dev = dev;
  at.toRun = /\bfail_to_run=(\d+)/.exec(note)?.[1];
  const since = Date.parse(pending.created_at ?? "") || deps.now();
  const run = (await deps.runs()).find(
    (r) =>
      r.displayTitle === `release ${sha}` &&
      !(Date.parse(r.createdAt) < since - 60_000),
  );
  if (!run) {
    if (deps.now() - since < NO_RUN_MS) return { code: "running", tag, sha };
    throw new Step("dispatch", "run-missing");
  }
  if (run.status !== "completed") return { code: "running", tag, sha };
  if (run.conclusion === "success") {
    await deps.post(dev, {
      context: PROMOTE_CONTEXT,
      state: "success",
      description: counted("promoted", at.toRun),
      target_url: run.url,
    });
    return { code: "promoted", tag, sha };
  }
  const jobs = await deps.jobs(run.databaseId);
  const job = jobs.find((j) => j.conclusion === "failure");
  const stop = new Step(job?.name ?? "release-run", `run-${run.conclusion}`);
  stop.link = run.url;
  throw stop;
}

async function readCandidate(deps, tag) {
  const dev = deps.git(["rev-parse", `${tag}^{commit}`]);
  const statuses = await tryStep("bed", () => deps.statuses(dev));
  const newest = (context) => statuses.find((s) => s.context === context);
  return { tag, dev, statuses, newest, last: newest(PROMOTE_CONTEXT) };
}

async function promote(deps, at) {
  const { git } = deps;
  await tryStep("fetch", () => git(["fetch", "origin", "--tags"]));
  const tags = devTags(git(["tag", "-l", "v*-dev.*"]).split("\n"));
  if (!tags.length) return { code: "no-dev-tag" };
  const branches = git(["ls-remote", "origin", "refs/heads/rel/*"]);
  const recent = [...new Set(tags.map(versionOf))].slice(0, 2);
  const watched = tags.filter(
    (t, i) =>
      i === 0 ||
      (recent.includes(versionOf(t)) &&
        namesTag(branches.replace(/refs\/heads\/rel\//g, "v"), t)),
  );
  let head;
  for (const t of watched) {
    const c = await readCandidate(deps, t);
    head ??= c;
    if (c.last?.state === "pending")
      return follow(deps, { dev: c.dev, tag: t, pending: c.last }, at);
  }
  const { tag, dev, statuses, newest, last } = head;
  const version = versionOf(tag);
  if (last?.state === "success") return { code: "promoted", tag };
  if (git(["tag", "-l", `v${version}`])) return { code: "released", tag };
  const verdict = newest(BED_CONTEXT);
  if (verdict?.state !== "success") return { code: "no-pass", tag };
  if (!namesTag(verdict.description, tag))
    return { code: "bed-other-tag", tag };
  at.dev = dev;
  at.toRun = /\+(\d+) FAIL_TO_RUN/.exec(verdict.description)?.[1];
  if (last && !deps.retry) return { code: "refused-before", tag };
  checkCreator(deps.creators, verdict);
  checkItems(git, statuses, tag, deps.creators);
  const sha = await versionCommit(deps, { dev, tag, version });
  await tryStep("status", () =>
    deps.post(dev, {
      context: PROMOTE_CONTEXT,
      state: "pending",
      description: counted(`dispatched sha=${sha}`, at.toRun),
      target_url: deps.link,
    }),
  );
  await tryStep("dispatch", () => deps.dispatch(sha));
  return { code: "dispatched", tag, sha };
}

function alreadyAlerted(file, key) {
  try {
    return fs.readFileSync(file, "utf8") === key;
  } catch {
    return false;
  }
}

export async function runPromote(deps) {
  if (!takeLock(deps.lockDir)) return { code: "already-running" };
  const at = {};
  try {
    const r = await promote(deps, at);
    fs.rmSync(`${deps.lockDir}.alerted`, { force: true });
    deps.out(`promote: ${r.code}${r.tag ? ` ${r.tag}` : ""}`);
    return r;
  } catch (e) {
    const stop = e instanceof Step ? e : new Step("promote", "failed", e);
    deps.out(`promote: ${stop.code} (step ${stop.step})`);
    const detail = redact(stop.cause?.message);
    if (detail) deps.out(`promote: detail ${detail}`);
    const link = stop.link ?? deps.link;
    const seen = `${deps.lockDir}.alerted`;
    const key = `${stop.step} ${stop.code} ${at.dev ?? ""}`;
    if (!alreadyAlerted(seen, key)) {
      await deps.alert({ step: stop.step, code: stop.code, link });
      fs.writeFileSync(seen, key);
    }
    if (at.dev)
      await deps
        .post(at.dev, {
          context: PROMOTE_CONTEXT,
          state: "failure",
          description: counted(
            `step=${stop.step} code=${stop.code}`,
            at.toRun,
          ).slice(0, 140),
          target_url: link,
        })
        .catch((x) => deps.out(`promote: unrecorded ${redact(x.message)}`));
    return { code: "failed", step: stop.step };
  } finally {
    fs.rmSync(deps.lockDir, { recursive: true, force: true });
  }
}

export function plist({ node, script, repo, log, alertCmd, creators }) {
  const arg = (s) =>
    `<string>${s.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</string>`;
  const alert =
    (alertCmd ? `<key>DEN_TRAIN_ALERT_CMD</key>${arg(alertCmd)}` : "") +
    (creators ? `<key>RELEASE_BED_CREATORS</key>${arg(creators)}` : "");
  const bins = [path.dirname(node), "/opt/homebrew/bin", "/usr/local/bin"];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key>${arg(LABEL)}
<key>ProgramArguments</key><array>${arg(node)}${arg(script)}</array>
<key>EnvironmentVariables</key><dict><key>PATH</key>${arg([...bins, "/usr/bin", "/bin"].join(":"))}${alert}</dict>
<key>WorkingDirectory</key>${arg(repo)}
<key>StartInterval</key><integer>300</integer>
<key>StandardOutPath</key>${arg(log)}
<key>StandardErrorPath</key>${arg(log)}
</dict></plist>
`;
}

function realDeps(env, retry) {
  const root = env.DEN_TRAIN_REPO_DIR || process.cwd();
  const git = (args, o = {}) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      env: o.env ?? process.env,
      input: o.input,
    }).trim();
  const gh = (...args) => ghText(root, args);
  const repo =
    env.DEN_TRAIN_REPO ||
    gh("repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner");
  return {
    git,
    root,
    retry,
    creators: testerList(env.RELEASE_BED_CREATORS),
    signingKey:
      env.DEN_TRAIN_SIGNING_KEY ||
      path.join(os.homedir(), ".ssh/den_agents_signing"),
    lockDir: env.DEN_PROMOTE_LOCK || path.join(os.tmpdir(), "den-promote.lock"),
    now: Date.now,
    out: (l) => process.stdout.write(`${l}\n`),
    alert: async (a) => {
      const cmd = env.DEN_TRAIN_ALERT_CMD;
      if (cmd)
        spawnSync(cmd, [], {
          shell: true,
          env: {
            ...env,
            TRAIN_STEP: a.step,
            TRAIN_CODE: a.code,
            TRAIN_PATHS: "",
            TRAIN_LINK: a.link,
          },
        });
    },
    link: `https://github.com/${repo}/actions/workflows/release.yml`,
    statuses: async (sha) => allStatuses(gh, repo, sha),
    post: async (sha, s) =>
      gh(
        "api",
        "-X",
        "POST",
        `repos/${repo}/statuses/${sha}`,
        ...Object.entries(s).flatMap(([k, v]) => ["-f", `${k}=${v}`]),
      ),
    dispatch: async (sha) =>
      gh(
        "workflow",
        "run",
        "release.yml",
        "--repo",
        repo,
        "--ref",
        "main",
        "-f",
        `promote=${sha}`,
      ),
    runs: async () =>
      JSON.parse(
        gh(
          "run",
          "list",
          "--repo",
          repo,
          "--workflow",
          "release.yml",
          "--event",
          "workflow_dispatch",
          "--limit",
          "20",
          "--json",
          "databaseId,displayTitle,status,conclusion,url,createdAt",
        ),
      ),
    jobs: async (id) =>
      JSON.parse(
        gh("run", "view", String(id), "--repo", repo, "--json", "jobs"),
      ).jobs,
  };
}

function install(dir) {
  const check = dir ? checkInstallPath(path.resolve(dir)) : "no-path";
  if (check !== "ok") {
    process.stdout.write(`promote: install-refused ${check}\n`);
    return 1;
  }
  const root = fs.realpathSync(dir);
  const file = path.join(
    os.homedir(),
    "Library/LaunchAgents",
    `${LABEL}.plist`,
  );
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    plist({
      node: process.execPath,
      script: path.join(root, "scripts/train-promote.mjs"),
      repo: root,
      log: path.join(os.homedir(), "Library/Logs/den-promote.log"),
      alertCmd: process.env.DEN_TRAIN_ALERT_CMD,
      creators: process.env.RELEASE_BED_CREATORS,
    }),
  );
  const domain = `gui/${os.userInfo().uid}`;
  spawnSync("launchctl", ["bootout", `${domain}/${LABEL}`]);
  const r = spawnSync("launchctl", ["bootstrap", domain, file], {
    stdio: "inherit",
  });
  process.stdout.write(
    `promote: ${r.status === 0 ? "installed" : "install-failed"}\n`,
  );
  return r.status === 0 ? 0 : 1;
}

export async function main(argv, env = process.env) {
  const [cmd, dir] = argv.filter((a) => !a.startsWith("--"));
  if (cmd === "install") return install(dir);
  const r = await runPromote(realDeps(env, argv.includes("--retry")));
  return r.code === "failed" ? 1 : 0;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  main(process.argv.slice(2)).then((c) => process.exit(c));
}
