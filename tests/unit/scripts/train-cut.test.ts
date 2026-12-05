import { beforeEach, describe, expect, it } from "@jest/globals";
import { execFileSync, spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../../..");

interface View {
  state: string;
  mergeCommit?: string;
  head?: string;
  checks?: string;
  contexts?: Record<string, string>;
}

interface Fake {
  commits: string[];
  hasMain: Set<string>;
  tags: Record<string, string>;
  annotations: Record<string, string>;
  version: string;
  merges: string[];
  prs: Record<number, { title: string; body: string }>;
  view: View | View[];
  trees: Record<string, string>;
  mergeTree: Record<string, string>;
  required?: string[];
  tested: Record<string, unknown>[][];
  calls: string[][];
  alerts: { step: string; code: string }[];
  failOn?: string;
  out: string[];
  records: Record<string, unknown>[];
  versionCommits: Record<string, string>[];
  opened: Record<string, string>[];
}

const entry = (tree: string) => ({
  tree,
  sha: "h1",
  run: 5,
  attempt: 1,
  selection: "all",
  event: "pull_request",
});

let fake: Fake;
let lock: string;

const train = async (opts: { dryRun?: boolean } = {}) => {
  const js = `
    const { runTrain } = await import("./scripts/train-cut.mjs");
    const { makeDeps } = await import("./tests/unit/scripts/train-cut-world.mjs");
    const f = ${JSON.stringify({
      ...fake,
      hasMain: [...fake.hasMain],
      lock,
      records: [],
      versionCommits: [],
      opened: [],
    })};
    const result = await runTrain({ ...makeDeps(f), dryRun: ${!!opts.dryRun} });
    console.log(JSON.stringify({ result, ...f }));`;
  const r = JSON.parse(
    execFileSync(process.execPath, ["--input-type=module", "-e", js], {
      cwd: ROOT,
      encoding: "utf8",
    }),
  );
  Object.assign(fake, {
    calls: r.calls,
    alerts: r.alerts,
    out: r.out,
    records: r.records,
    versionCommits: r.versionCommits,
    opened: r.opened,
  });
  return r.result;
};

const called = (name: string) => fake.calls.filter((c) => c[0] === name);
const taggedAt = () => fake.calls.find((c) => c.includes("-s"))!;

beforeEach(() => {
  lock = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "train-")), "lock");
  fake = {
    commits: ["c3", "c2", "c1"],
    hasMain: new Set(["c3", "c2", "c1"]),
    tags: { "v0.4.99-dev.1": "c1" },
    annotations: { "v0.4.99-dev.1": "v0.4.99-dev.1\n\nitems: 10, 11\n\nbody" },
    version: "0.4.99-dev.1",
    merges: ["Merge PR 33: Something (issue 30)", "Merge PR 32: Else"],
    prs: {
      32: { title: "Else", body: "It changes it. issue 20 and issue 30" },
      33: { title: "Something", body: "" },
    },
    view: [
      { state: "OPEN", checks: "green", head: "h1" },
      { state: "MERGED", mergeCommit: "m9" },
    ],
    trees: { m9: "T1", c3: "T1" },
    mergeTree: { h1: "T1", h2: "T1" },
    tested: [[entry("T1")]],
    calls: [],
    alerts: [],
    out: [],
    records: [],
    versionCommits: [],
    opened: [],
  };
});

describe("train-cut: the cut", () => {
  it("makes a version commit, merges it by PR, and tags the merge commit", async () => {
    const r = await train();
    expect(r).toMatchObject({ code: "cut", sha: "m9", tag: "v0.4.99-dev.2" });
    expect(fake.versionCommits).toMatchObject([
      { sha: "c3", version: "0.4.99-dev.2" },
    ]);
    expect(fake.opened).toMatchObject([
      { branch: "train/v0.4.99-dev.2", title: "Version: 0.4.99-dev.2" },
    ]);
    expect(fake.opened[0].body).not.toMatch(/\b(fixes|closes|resolves)\b/i);
    expect(called("pr.merge")).toEqual([["pr.merge", "900", "h1"]]);
    const t = taggedAt();
    expect(t.slice(-2)).toEqual(["v0.4.99-dev.2", "m9"]);
    expect(t.join(" ")).toContain("gpg.format=ssh");
    expect(t.join(" ")).toContain("user.signingkey=/k");
    expect(
      fake.calls.some(
        (c) =>
          c[0] === "push" && c.includes("vc1:refs/heads/train/v0.4.99-dev.2"),
      ),
    ).toBe(true);
    expect(
      fake.calls.some((c) => c[0] === "push" && c.includes("v0.4.99-dev.2")),
    ).toBe(true);
  });

  it("cuts from the current tip, with no search for a green commit", async () => {
    await train();
    expect(fake.versionCommits[0].sha).toBe("c3");
  });

  it("stops and alerts when the tip lacks main", async () => {
    fake.hasMain.delete("c3");
    const r = await train();
    expect(r.code).toBe("failed");
    expect(fake.alerts[0]).toMatchObject({
      step: "main",
      code: "tip-lacks-main",
    });
    expect(fake.opened).toEqual([]);
  });

  it("starts at dev.1 with only the new items when the version has none yet", async () => {
    fake.tags = {};
    fake.version = "0.4.99-dev.0";
    const r = await train();
    expect(r.tag).toBe("v0.4.99-dev.1");
    expect(r.items).toEqual([20, 30]);
  });

  it("counts the next n past dev.9", async () => {
    fake.tags = { "v0.4.99-dev.9": "c1", "v0.4.99-dev.10": "c1" };
    fake.annotations = { "v0.4.99-dev.10": "x\n\nitems: 1" };
    expect((await train()).tag).toBe("v0.4.99-dev.11");
  });

  it("after a version commit merged untagged, takes N = max(tag, package.json) + 1", async () => {
    fake.version = "0.4.99-dev.2";
    const r = await train();
    expect(r).toMatchObject({ code: "cut", tag: "v0.4.99-dev.3", sha: "m9" });
    expect(fake.versionCommits).toMatchObject([
      { sha: "c3", version: "0.4.99-dev.3" },
    ]);
    expect(taggedAt().slice(-2)).toEqual(["v0.4.99-dev.3", "m9"]);
  });

  it("takes the newest tag when it is ahead of package.json", async () => {
    fake.version = "0.4.99-dev.1";
    fake.tags = { "v0.4.99-dev.4": "c1" };
    fake.annotations = { "v0.4.99-dev.4": "x\n\nitems: 1" };
    expect((await train()).tag).toBe("v0.4.99-dev.5");
  });
});

describe("train-cut: the items line", () => {
  it("is cumulative: the last tag's items first, then the new issues, no duplicates", async () => {
    const r = await train();
    expect(r.items).toEqual([10, 11, 20, 30]);
    expect(taggedAt().join(" ")).toContain("items: 10, 11, 20, 30");
  });

  it("reads issue numbers from PR titles, bodies and merge subjects", async () => {
    fake.merges = ["Merge PR 40: A (issue 7)", "Merge PR 41: B"];
    fake.prs = {
      40: { title: "A (issue 7)", body: "" },
      41: { title: "B (issue 8)", body: "also issue #9" },
    };
    expect((await train()).items).toEqual([10, 11, 8, 9, 7]);
  });

  it("never reads a PR number as an issue", async () => {
    fake.merges = ["Merge PR 50: C"];
    fake.prs = { 50: { title: "C", body: "see #77 and PR 78" } };
    expect((await train()).items).toEqual([10, 11]);
  });
});

describe("train-cut: the version PR is the gate", () => {
  it("does not merge a red version PR, and exits 1 naming the code", async () => {
    fake.view = { state: "OPEN", checks: "red" };
    const r = await train();
    expect(called("pr.merge")).toEqual([]);
    expect(r.code).toBe("failed");
    expect(fake.alerts[0]).toMatchObject({
      step: "wait-merge",
      code: "version-pr-red",
    });
    expect(called("pr.close")).toEqual([["pr.close", "900"]]);
    expect(fake.calls.some((c) => c.includes("-s"))).toBe(false);
    expect(called("push").some((c) => c.includes("v0.4.99-dev.2"))).toBe(false);
  });

  it("tags when the merge commit's tree is the tree the green run tested", async () => {
    fake.tested = [[entry("T1")]];
    expect((await train()).code).toBe("cut");
  });

  it("merges the PR itself, only when its checks are green, matching the head", async () => {
    fake.view = [
      { state: "OPEN", checks: "pending", head: "h1" },
      { state: "OPEN", checks: "green", head: "h1" },
      { state: "MERGED", mergeCommit: "m9" },
    ];
    expect((await train()).code).toBe("cut");
    expect(called("pr.merge")).toEqual([["pr.merge", "900", "h1"]]);
  });

  it("does not read GitHub's behind state: it merges when merging into the queue tip gives the tested tree", async () => {
    fake.mergeTree = { h1: "T1" };
    await train();
    expect(called("pr.update")).toEqual([]);
    expect(called("pr.merge")).toEqual([["pr.merge", "900", "h1"]]);
  });

  it("updates the branch once when the queue moved, waits for the new run, then merges that head", async () => {
    fake.mergeTree = { h1: "TX", h2: "T1" };
    fake.view = [
      { state: "OPEN", checks: "green", head: "h1" },
      { state: "OPEN", checks: "pending", head: "h2" },
      { state: "OPEN", checks: "green", head: "h2" },
      { state: "MERGED", mergeCommit: "m9" },
    ];
    expect((await train()).code).toBe("cut");
    expect(called("pr.update")).toEqual([["pr.update", "900"]]);
    expect(called("pr.merge")).toEqual([["pr.merge", "900", "h2"]]);
  });

  it("stops with version-pr-behind when the queue moved again after one update", async () => {
    fake.mergeTree = { h1: "TX", h2: "TY" };
    fake.view = [
      { state: "OPEN", checks: "green", head: "h1" },
      { state: "OPEN", checks: "green", head: "h2" },
    ];
    const r = await train();
    expect(r.code).toBe("failed");
    expect(fake.alerts[0]).toMatchObject({ code: "version-pr-behind" });
    expect(called("pr.merge")).toEqual([]);
    expect(called("pr.update")).toHaveLength(1);
  });

  it("waits for a required check that has not reported, then merges", async () => {
    fake.required = ["ci-ok", "review-ok"];
    fake.view = [
      {
        state: "OPEN",
        checks: "green",
        head: "h1",
        contexts: { "ci-ok": "SUCCESS" },
      },
      {
        state: "OPEN",
        checks: "green",
        head: "h1",
        contexts: { "ci-ok": "SUCCESS", "review-ok": "SUCCESS" },
      },
      { state: "MERGED", mergeCommit: "m9" },
    ];
    expect((await train()).code).toBe("cut");
    expect(called("pr.merge")).toEqual([["pr.merge", "900", "h1"]]);
  });

  it("does not merge a required check that is not SUCCESS, and fails with required-check-missing", async () => {
    fake.required = ["review-ok"];
    fake.view = [
      {
        state: "OPEN",
        checks: "green",
        head: "h1",
        contexts: { "ci-ok": "SUCCESS" },
      },
    ];
    const r = await train();
    expect(r.code).toBe("failed");
    expect(fake.alerts[0]).toMatchObject({
      step: "wait-merge",
      code: "required-check-missing",
    });
    expect(called("pr.merge")).toEqual([]);
    expect(fake.calls.some((c) => c.includes("-s"))).toBe(false);
  });

  it("never merges when the merge with the queue tip conflicts", async () => {
    fake.mergeTree = {};
    await train();
    expect(called("pr.merge")).toEqual([]);
  });

  it("looks again once when the merged tree isn't tested yet, then tags", async () => {
    fake.tested = [[entry("T1")], [entry("T9")], [entry("T1")]];
    expect((await train()).code).toBe("cut");
  });

  it("exits 1 with tree-untested after two misses, and tags nothing", async () => {
    fake.tested = [[entry("T1")], [entry("T9")], [entry("T9")]];
    const r = await train();
    expect(r.code).toBe("failed");
    expect(fake.alerts[0]).toMatchObject({
      step: "tested-tree",
      code: "tree-untested",
    });
    expect(fake.calls.some((c) => c.includes("-s"))).toBe(false);
  });

  it("refuses a green run that was only the affected tests", async () => {
    fake.tested = [[{ ...entry("T1"), selection: "affected" }]];
    expect((await train()).code).toBe("failed");
  });

  it("counts the issues of PRs that merged before the version PR, from the merge commit", async () => {
    fake.merges = ["Merge PR 60: Late (issue 60)"];
    fake.prs = { 60: { title: "Late (issue 60)", body: "" } };
    const r = await train();
    expect(r.items).toEqual([10, 11, 60]);
    expect(
      fake.calls.some((c) => c[0] === "log" && c.join(" ").endsWith("..m9")),
    ).toBe(true);
  });
});

describe("train-cut: nothing to cut", () => {
  it("says no-new-commits when the tip is already tagged", async () => {
    fake.tags = { "v0.4.99-dev.1": "c3" };
    const r = await train();
    expect(r.code).toBe("no-new-commits");
    expect(fake.opened).toEqual([]);
    expect(called("push")).toEqual([]);
  });

  it("says no-items when there are none old or new", async () => {
    fake.tags = {};
    fake.version = "0.4.99-dev.0";
    fake.merges = [];
    expect((await train()).code).toBe("no-items");
  });
});

describe("train-cut: dry run", () => {
  it("prints the commit and tag and changes nothing", async () => {
    const r = await train({ dryRun: true });
    expect(r).toMatchObject({
      code: "would-cut",
      sha: "c3",
      tag: "v0.4.99-dev.2",
    });
    expect(fake.versionCommits).toEqual([]);
    expect(fake.opened).toEqual([]);
    expect(called("push")).toEqual([]);
    expect(called("fetch")).toEqual([]);
    expect(fake.calls.some((c) => c.includes("-s"))).toBe(false);
    expect(fake.out.join("\n")).toContain("c3");
    expect(fake.out.join("\n")).toContain("v0.4.99-dev.2");
  });
});

describe("train-cut: failures and locking", () => {
  it.each([
    ["push origin vc1", "push-branch"],
    ["-c gpg.format=ssh", "sign"],
    ["fetch", "fetch"],
  ])("alerts naming the step (%s)", async (failOn, step) => {
    fake.failOn = failOn;
    const r = await train();
    expect(r.code).toBe("failed");
    expect(fake.alerts[0]).toMatchObject({ step, code: `${step}-failed` });
  });

  it("alerts when the final tag push fails", async () => {
    fake.failOn = "push origin v0";
    await train();
    expect(fake.alerts[0]).toMatchObject({ step: "push", code: "push-failed" });
  });

  it("alerts when the version PR is closed", async () => {
    fake.view = { state: "CLOSED" };
    await train();
    expect(fake.alerts[0]).toMatchObject({
      step: "wait-merge",
      code: "version-pr-closed",
    });
    expect(fake.calls.some((c) => c.includes("-s"))).toBe(false);
  });

  it("alerts when the version PR never merges in time", async () => {
    fake.view = { state: "OPEN" };
    await train();
    expect(fake.alerts[0]).toMatchObject({
      step: "wait-merge",
      code: "wait-merge-timeout",
    });
  });

  it("does not run twice at once", async () => {
    fs.mkdirSync(lock);
    fs.writeFileSync(path.join(lock, "pid"), String(process.pid));
    expect((await train()).code).toBe("already-running");
    expect(fake.calls).toEqual([]);
  });

  it("takes back a lock whose process has gone", async () => {
    fs.mkdirSync(lock);
    fs.writeFileSync(path.join(lock, "pid"), "999999999");
    expect((await train()).code).toBe("cut");
  });

  it("releases the lock after a run", async () => {
    await train();
    expect(fs.existsSync(lock)).toBe(false);
  });
});

describe("train-cut: the last run", () => {
  it("records the failing step and code, and status prints them", async () => {
    fake.failOn = "push origin vc1";
    await train();
    expect(fake.records).toMatchObject([
      { code: "failed", step: "push-branch" },
    ]);
    const state = path.join(path.dirname(lock), "last.json");
    fs.writeFileSync(state, JSON.stringify(fake.records[0]));
    const r = spawnSync(process.execPath, ["scripts/train-cut.mjs", "status"], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, DEN_TRAIN_STATE: state },
    });
    expect(r.stdout).toContain("last failed step=push-branch");
    expect(r.status).toBe(1);
  });

  it("records a cut with its tag, and a dry run records nothing", async () => {
    await train();
    expect(fake.records).toMatchObject([{ code: "cut", tag: "v0.4.99-dev.2" }]);
    await train({ dryRun: true });
    expect(fake.records).toEqual([]);
  });
});

describe("train-cut: the version commit, in a real repository", () => {
  const sh = (cwd: string, ...a: string[]) =>
    execFileSync("git", a, {
      cwd,
      encoding: "utf8",
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" },
    }).trim();

  it("changes only the three version fields, signed, on top of the base", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "train-repo-"));
    sh(dir, "init", "-q", "-b", "main");
    sh(dir, "config", "user.email", "t@example.test");
    sh(dir, "config", "user.name", "t");
    sh(dir, "config", "commit.gpgsign", "false");
    for (const f of [
      "package.json",
      "package-lock.json",
      "examples/distribution/package.json",
    ]) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
    }
    fs.writeFileSync(path.join(dir, "other.txt"), "x\n");
    sh(dir, "add", "-A");
    sh(dir, "commit", "-qm", "base");
    const base = sh(dir, "rev-parse", "HEAD");
    const key = path.join(dir, "k");
    execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key]);
    const js = `
      import { execFileSync } from "node:child_process";
      const { makeVersionCommit } = await import("./scripts/train-cut.mjs");
      const git = (args, o = {}) => execFileSync("git", args, { cwd: ${JSON.stringify(dir)}, encoding: "utf8", env: o.env ?? process.env, input: o.input }).trim();
      console.log(makeVersionCommit(git, { sha: ${JSON.stringify(base)}, version: "9.8.7-dev.3", message: "Version: 9.8.7-dev.3", key: ${JSON.stringify(key)} }));`;
    const vc = execFileSync(
      process.execPath,
      ["--input-type=module", "-e", js],
      {
        cwd: ROOT,
        encoding: "utf8",
      },
    ).trim();
    expect(sh(dir, "rev-parse", `${vc}^`)).toBe(base);
    expect(sh(dir, "cat-file", "-p", vc)).toContain("gpgsig");
    expect(sh(dir, "diff", "--name-only", base, vc).split("\n").sort()).toEqual(
      [
        "examples/distribution/package.json",
        "package-lock.json",
        "package.json",
      ],
    );
    const changed = sh(dir, "diff", "-U0", base, vc)
      .split("\n")
      .filter((l) => /^[+-][^+-]/.test(l));
    expect(changed).toHaveLength(8);
    expect(
      changed
        .filter((l) => l.startsWith("+"))
        .every((l) => l.includes("9.8.7-dev.3")),
    ).toBe(true);
    expect(sh(dir, "show", `${vc}:package.json`)).toContain(
      '"version": "9.8.7-dev.3"',
    );
    expect(sh(dir, "show", `${vc}:other.txt`)).toBe("x");
  });
});

describe("train-cut: install takes a clean, ordinary checkout", () => {
  const sh = (cwd: string, ...a: string[]) =>
    execFileSync("git", a, {
      cwd,
      encoding: "utf8",
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" },
    }).trim();
  const check = (dir: string) =>
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `const { checkInstallPath } = await import("./scripts/train-cut.mjs"); console.log(checkInstallPath(${JSON.stringify(dir)}));`,
      ],
      { cwd: ROOT, encoding: "utf8" },
    ).trim();
  const repo = () => {
    const dir = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "train-co-")),
    );
    sh(dir, "init", "-q", "-b", "main");
    sh(dir, "config", "user.email", "t@example.test");
    sh(dir, "config", "user.name", "t");
    sh(dir, "config", "commit.gpgsign", "false");
    fs.mkdirSync(path.join(dir, "scripts"));
    fs.writeFileSync(path.join(dir, "scripts/train-cut.mjs"), "x\n");
    sh(dir, "add", "-A");
    sh(dir, "commit", "-qm", "base");
    return dir;
  };

  it("accepts a clean checkout", () => {
    expect(check(repo())).toBe("ok");
  });

  it("refuses a linked worktree", () => {
    const dir = repo();
    const wt = path.join(path.dirname(dir), `${path.basename(dir)}-wt`);
    sh(dir, "worktree", "add", "-q", "--detach", wt);
    expect(check(wt)).toBe("is-a-worktree");
  });

  it("refuses a checkout with local changes", () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, "scripts/train-cut.mjs"), "changed\n");
    expect(check(dir)).toBe("not-clean");
  });

  it("refuses a folder that is no checkout", () => {
    expect(check(fs.mkdtempSync(path.join(os.tmpdir(), "train-none-")))).toBe(
      "not-a-checkout",
    );
  });

  it("refuses install without a path", () => {
    const r = spawnSync(
      process.execPath,
      ["scripts/train-cut.mjs", "install"],
      {
        cwd: ROOT,
        encoding: "utf8",
      },
    );
    expect(r.stdout).toContain("install-refused no-path");
    expect(r.status).toBe(1);
  });
});

describe("train-cut: the launchd job", () => {
  it("runs at 10:00 every day and never twice at once", () => {
    const p = execFileSync(
      process.execPath,
      ["scripts/train-cut.mjs", "plist"],
      {
        cwd: ROOT,
        encoding: "utf8",
      },
    );
    expect(p).toContain("<key>Hour</key><integer>10</integer>");
    expect(p).toContain("<key>Minute</key><integer>0</integer>");
    expect(p).not.toContain("StartInterval");
    expect(p).toMatch(/<key>PATH<\/key><string>[^<]*\/bin[^<]*<\/string>/);
  });
});

describe("train-cut: reading gh output", () => {
  it("reads an answer larger than 1 MiB, as the green-runs list now is (issue 2308)", () => {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), "train-gh-"));
    const size = 3 << 20;
    fs.writeFileSync(
      path.join(bin, "gh"),
      `#!/bin/sh\nexec "${process.execPath}" -e 'process.stdout.write("x".repeat(${size}))'\n`,
      { mode: 0o755 },
    );
    const r = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `const { ghText } = await import("./scripts/train-cut.mjs"); console.log(ghText(".", ["api", "x"]).length);`,
      ],
      {
        cwd: ROOT,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        },
      },
    );
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe(String(size));
  });
});
