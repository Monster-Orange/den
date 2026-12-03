import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import { execFileSync, spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const SCRIPT = path.resolve(__dirname, "../../../scripts/dev-tag.sh");
const V = "1.2.0";
const TAG = `v${V}-dev.3`;

let tmp = "";
let repo = "";
let auto = "";
let key = "";
let otherKey = "";
let signers = "";
let bin = "";
let statuses = "";

const env = () => ({
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.test",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.test",
  DEN_BED_AUTO: auto,
  RELEASE_SIGNERS: signers,
  DEV_TAG_SIGNING_KEY: key,
  GITHUB_REPOSITORY: "acme/den",
  STATUSES: statuses,
  PATH: `${bin}:${process.env.PATH}`,
});

const status = (...s: { context: string; state: string }[]) =>
  fs.writeFileSync(statuses, JSON.stringify(s));

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: repo, env: env(), encoding: "utf8" }).trim();

const commit = (version: string, signWith: string | null, file = "a.txt") => {
  fs.writeFileSync(
    path.join(repo, "package.json"),
    JSON.stringify({ name: "@acme/den", version }, null, 2) + "\n",
  );
  fs.appendFileSync(path.join(repo, file), `${Math.random()}\n`);
  git("add", "-A");
  const sign = signWith
    ? ["-c", "gpg.format=ssh", "-c", `user.signingkey=${signWith}`, "commit", "-S"]
    : ["commit", "--no-gpg-sign"];
  git(...sign, "-q", "-m", "c");
  return git("rev-parse", "HEAD");
};

const tree = (sha: string) => git("rev-parse", `${sha}^{tree}`);

let n = 0;
const verdict = (v: Record<string, unknown>) => {
  const d = path.join(auto, `commit-x-modules-${++n}`);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, "verdict.json"), JSON.stringify(v));
  return d;
};

const run = (...args: string[]) => {
  const r = spawnSync("sh", [SCRIPT, ...args], {
    cwd: repo,
    env: env(),
    encoding: "utf8",
  });
  return { code: r.status, text: r.stdout + r.stderr };
};

const msgFile = () => {
  const f = path.join(tmp, "msg.txt");
  fs.writeFileSync(f, `${TAG}\n\nitems: 1\n`);
  return f;
};

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "devtag-")));
  key = path.join(tmp, "signer");
  otherKey = path.join(tmp, "other");
  for (const k of [key, otherKey])
    execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "", "-f", k]);
  bin = path.join(tmp, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, "gh"),
    '#!/bin/sh\necho "$*" >> "$STATUSES.args"\n[ -f "$STATUSES" ] || exit 1\ncat "$STATUSES"\n',
    { mode: 0o755 },
  );
  signers = path.join(tmp, "allowed-signers");
  fs.writeFileSync(
    signers,
    `signer-x namespaces="git" ${fs.readFileSync(`${key}.pub`, "utf8").trim()}\n`,
  );
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

beforeEach(() => {
  repo = path.join(tmp, `r${++n}`);
  auto = path.join(tmp, `auto${n}`);
  fs.mkdirSync(repo);
  fs.mkdirSync(auto);
  git("init", "-q", "-b", "main");
  commit(`${V}-dev.2`, key);
  statuses = path.join(tmp, `statuses${n}.json`);
  status({ context: "release/bed", state: "success" });
});

describe("dev-tag.sh: a dev tag only on a tree the bed passed", () => {
  it("refuses a commit with no bed verdict", () => {
    const sha = commit(`${V}-dev.3`, key);
    const r = run("--check", V, "3", sha);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/::error::no-verdict/);
  });

  it("refuses a FAIL verdict for that commit", () => {
    const sha = commit(`${V}-dev.3`, key);
    verdict({ sha, tree: tree(sha), overall: "FAIL" });
    const r = run("--check", V, "3", sha);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/::error::not-pass/);
  });

  it("refuses a PASS that names another commit", () => {
    const other = commit(`${V}-dev.3`, key);
    const sha = commit(`${V}-dev.3`, key);
    verdict({ sha: other, tree: tree(other), overall: "PASS" });
    const r = run("--check", V, "3", sha);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/::error::no-verdict/);
  });

  it("refuses a PASS whose tree isn't the commit's tree", () => {
    const old = commit(`${V}-dev.3`, key);
    const sha = commit(`${V}-dev.3`, key);
    verdict({ sha, tree: tree(old), overall: "PASS" });
    const r = run("--check", V, "3", sha);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/::error::tree/);
  });

  it("refuses a PASS that names no tree", () => {
    const sha = commit(`${V}-dev.3`, key);
    verdict({ sha, overall: "PASS" });
    const r = run("--check", V, "3", sha);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/::error::tree/);
  });

  it("refuses when the same commit also has a FAIL", () => {
    const sha = commit(`${V}-dev.3`, key);
    verdict({ sha, tree: tree(sha), overall: "PASS" });
    verdict({ sha, tree: tree(sha), overall: "FAIL" });
    const r = run("--check", V, "3", sha);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/::error::not-pass/);
  });

  it("refuses an unsigned commit, or one signed by a key not allowed", () => {
    for (const k of [null, otherKey]) {
      const sha = commit(`${V}-dev.3`, k);
      verdict({ sha, tree: tree(sha), overall: "PASS" });
      const r = run("--check", V, "3", sha);
      expect(r.code).toBe(1);
      expect(r.text).toMatch(/::error::unsigned/);
    }
  });

  it("refuses when package.json's version isn't <version>-dev.<n>", () => {
    const sha = commit(`${V}-dev.2`, key);
    verdict({ sha, tree: tree(sha), overall: "PASS" });
    const r = run("--check", V, "3", sha);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/::error::version/);
  });

  it("refuses when the commit's release/bed status is missing", () => {
    const sha = commit(`${V}-dev.3`, key);
    verdict({ sha, tree: tree(sha), overall: "PASS" });
    status({ context: "ci", state: "success" });
    const r = run("--check", V, "3", sha);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/::error::status/);
  });

  it("refuses when the newest release/bed status is failure", () => {
    const sha = commit(`${V}-dev.3`, key);
    verdict({ sha, tree: tree(sha), overall: "PASS" });
    status(
      { context: "release/bed", state: "failure" },
      { context: "release/bed", state: "success" },
    );
    const r = run("--check", V, "3", sha);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/::error::status/);
  });

  it("refuses when GitHub can't be asked", () => {
    const sha = commit(`${V}-dev.3`, key);
    verdict({ sha, tree: tree(sha), overall: "PASS" });
    fs.rmSync(statuses);
    const r = run("--check", V, "3", sha);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/::error::status/);
  });

  it("refuses bad arguments", () => {
    expect(run("--check", "1.2", "3", "HEAD").code).toBe(2);
    expect(run("--check", V, "x", "HEAD").code).toBe(2);
    expect(run(V, "3", "HEAD").code).toBe(2);
    expect(run("--check", V, "3", "nope").code).toBe(2);
  });

  it("passes the check and cuts no tag", () => {
    const sha = commit(`${V}-dev.3`, key);
    const d = verdict({ sha, tree: tree(sha), overall: "PASS" });
    const r = run("--check", V, "3", sha);
    expect(r.code).toBe(0);
    expect(r.text).toContain(d);
    expect(git("tag", "-l")).toBe("");
    expect(fs.readFileSync(`${statuses}.args`, "utf8")).toContain(
      `api repos/acme/den/commits/${sha}/statuses`,
    );
  });

  it("cuts the signed, annotated tag on that commit, once", () => {
    const sha = commit(`${V}-dev.3`, key);
    verdict({ sha, tree: tree(sha), overall: "PASS" });
    const r = run(V, "3", sha, msgFile());
    expect(r.code).toBe(0);
    expect(git("cat-file", "-t", `refs/tags/${TAG}`)).toBe("tag");
    expect(git("rev-parse", `${TAG}^{commit}`)).toBe(sha);
    expect(git("cat-file", "-p", TAG)).toContain("items: 1");
    git("-c", `gpg.ssh.allowedSignersFile=${signers}`, "verify-tag", TAG);
    const again = run(V, "3", sha, msgFile());
    expect(again.code).toBe(1);
    expect(again.text).toMatch(/::error::exists/);
  });
});
