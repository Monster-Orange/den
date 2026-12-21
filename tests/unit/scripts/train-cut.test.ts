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
  flaky?: Record<string, number>;
  boom?: string;
  remoteHeads?: Record<string, string>;
  openPrs?: Record<string, number>;
  ancestors?: Record<string, string[]>;
  diff?: Record<string, string[]>;
  versionAt?: Record<string, string>;
  ghRuns?: Record<string, unknown>;
  mainMerges?: Record<string, string>[];
  prCommits?: Record<string, string[]>;
  quarantine?: Record<string, unknown>;
  today?: string;
  comments?: Record<number, string[]>;
  warnings?: Record<string, unknown>[];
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
      warnings: [],
    })};
    const result = await runTrain({ ...makeDeps(f), dryRun: ${!!opts.dryRun} });
    console.log(JSON.stringify({ result, ...f }));`;
  const r = JSON.parse(
    execFileSync(process.execPath, ["--input-type=module", "-e", js], {
      timeout: 90_000,
      killSignal: "SIGKILL",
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
    mainMerges: r.mainMerges ?? [],
    comments: r.comments,
    warnings: r.warnings ?? [],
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
      32: { title: "Else", body: "It changes it. Fixes #20, closes #30" },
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

  const only = (body: string, commits: string[] = []) => {
    fake.tags = {};
    fake.version = "0.4.99-dev.0";
    fake.merges = ["Merge pull request #50 from o/branch"];
    fake.prs = { 50: { title: "A (issue 6)", body } };
    fake.prCommits = { [fake.merges[0]]: commits };
  };

  it("takes the closed issue, not one mentioned in passing", async () => {
    only("Fixes #2152\n\nThe rest is: that is issue 2153, the next PR.");
    expect((await train()).items).toEqual([2152]);
  });

  it("finds no item in a passing mention", async () => {
    only("that is issue 2153, the next PR. Refs #7, see #8 and PR 9");
    expect((await train()).code).toBe("no-items");
  });

  it("takes every closing keyword form", async () => {
    only(
      "Closes #1\nresolved: #2\nfix o/r#3\nFixes https://github.com/o/r/issues/4",
    );
    expect((await train()).items).toEqual([1, 2, 3, 4]);
  });

  it("skips another repository's issue, and keywords quoted as code", async () => {
    only(
      "Fixes other/repo#1\n`Fixes #2`\n```\nCloses #3\n```\n<!-- Fixes #4 -->\nFixes #5",
    );
    expect((await train()).items).toEqual([5]);
  });

  it("takes (issue N) from the PR's commit subjects", async () => {
    only("", [
      "Do a thing (issue 41)",
      "Two more (issues 42, 43)",
      "Red first (issue 44, red)",
      "Mentions issue 45 only",
      "Later (issue 46 brings it back)",
    ]);
    expect((await train()).items).toEqual([41, 42, 43, 44]);
  });

  it("takes (issue N) from the merge subject itself", async () => {
    fake.merges = ["Merge PR 40: A (issue 7)"];
    fake.prs = { 40: { title: "A", body: "" } };
    expect((await train()).items).toEqual([10, 11, 7]);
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
    fake.trees.m9 = "T2";
    fake.tested = [[entry("T1")], [entry("T9")], [entry("T2")]];
    expect((await train()).code).toBe("cut");
  });

  it("exits 1 with tree-untested after two misses, and tags nothing", async () => {
    fake.trees.m9 = "T2";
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
    fake.prs = { 60: { title: "Late", body: "Fixes #60" } };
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
      timeout: 90_000,
      killSignal: "SIGKILL",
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

const BRANCH = "train/v0.4.99-dev.2";

describe("train-cut: a passing gh failure in the merge wait", () => {
  it.each(["view", "required", "tested", "merge"])(
    "retries %s three times, then goes on",
    async (name) => {
      fake.flaky = { [name]: 3 };
      expect((await train()).code).toBe("cut");
    },
  );

  it.each([
    ["view", "wait-merge"],
    ["required", "wait-merge"],
    ["tested", "wait-merge"],
  ])("fails the step only after the retries (%s)", async (name, step) => {
    fake.flaky = { [name]: 4 };
    expect((await train()).code).toBe("failed");
    expect(fake.alerts[0]).toMatchObject({ step, code: `${step}-failed` });
  });

  it("logs the failed step's detail with secrets removed, and alerts", async () => {
    const token = `ghp_${"a1".repeat(18)}`;
    fake.flaky = { view: 99 };
    fake.boom = `marker-7731 ${token} https://u:pw-9931@host.test/x`;
    await train();
    const said = fake.out.join("\n") + JSON.stringify(fake.alerts);
    expect(fake.out.join("\n")).toContain("marker-7731");
    expect(said).not.toContain(token);
    expect(said).not.toContain("pw-9931");
    expect(fake.alerts).toHaveLength(1);
  });
});

describe("train-cut: what the log may carry", () => {
  it("removes tokens, URL sign-ins, headers and query secrets", () => {
    const secrets = ["github_pat_Ab12_cd34", "pw-5521", "hdr-8812", "qs-4471"];
    const text = `a ${secrets[0]} https://x:${secrets[1]}@h.test Authorization: Bearer ${secrets[2]} ?token=${secrets[3]}&k=1`;
    const out = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `const { redact } = await import("./scripts/train-pr.mjs"); console.log(redact(${JSON.stringify(text)}));`,
      ],
      { timeout: 90_000, killSignal: "SIGKILL", cwd: ROOT, encoding: "utf8" },
    );
    for (const s of secrets) expect(out).not.toContain(s);
    expect(out).toContain("h.test");
  });
});

describe("train-cut: an earlier run left its version branch", () => {
  beforeEach(() => {
    fake.remoteHeads = { [BRANCH]: "h1" };
    fake.openPrs = { [BRANCH]: 77 };
    fake.ancestors = { h1: ["c3"] };
    fake.diff = { "c3 h1": ["package.json", "package-lock.json"] };
    fake.versionAt = { h1: "0.4.99-dev.2" };
  });

  it("picks up the wait from its open PR at the same tip", async () => {
    expect((await train()).code).toBe("cut");
    expect(fake.versionCommits).toEqual([]);
    expect(fake.opened).toEqual([]);
    expect(called("pr.merge")).toEqual([["pr.merge", "77", "h1"]]);
  });

  it("opens the PR when only the branch was pushed", async () => {
    fake.openPrs = {};
    expect((await train()).code).toBe("cut");
    expect(fake.versionCommits).toEqual([]);
    expect(fake.opened).toMatchObject([{ branch: BRANCH }]);
  });

  it.each([
    ["an older tip", () => (fake.ancestors = { h1: [] })],
    ["other files", () => (fake.diff = { "c3 h1": ["src/a.ts"] })],
    ["another version", () => (fake.versionAt = { h1: "0.4.99-dev.1" })],
  ])("closes and starts again when it holds %s", async (_name, make) => {
    make();
    expect((await train()).code).toBe("cut");
    expect(called("pr.close")).toEqual([["pr.close", "77"]]);
    expect(
      called("push").some((c) => c.includes(`:refs/heads/${BRANCH}`)),
    ).toBe(true);
    expect(fake.versionCommits).toHaveLength(1);
    expect(fake.opened).toHaveLength(1);
  });
});

describe("train-cut: the tested tree comes from the PR head's own run", () => {
  const run = (id: number) => ({
    id,
    head_sha: "h1",
    run_attempt: 1,
    conclusion: "success",
    event: "pull_request",
  });
  const artifact = { tree: "T1", selection: "all", event: "pull_request" };

  it("cuts without ever listing runs of other commits", async () => {
    fake.ghRuns = {
      headOnly: true,
      h1: [run(5)],
      artifacts: { 5: artifact },
    };
    expect((await train()).code).toBe("cut");
    expect(called("gh.get")).toHaveLength(1);
    expect(called("gh.artifact")).toHaveLength(1);
  });

  it("falls back to the run list, and downloads each artifact once", async () => {
    fake.trees.m9 = "T2";
    fake.ghRuns = { list: [run(5)], artifacts: { 5: artifact } };
    await train();
    expect(called("gh.get").length).toBeGreaterThan(3);
    expect(called("gh.artifact")).toHaveLength(1);
  });
});

describe("train-cut: main is not in the queue", () => {
  beforeEach(() => {
    fake.hasMain.delete("c3");
    fake.mergeTree = { "origin/main": "Q", mm1: "Q", h1: "T1" };
    fake.trees = { m9: "T1", c3: "Q", "origin/next/queue": "Q" };
    fake.view = [
      { state: "OPEN", checks: "green", head: "mm1" },
      { state: "MERGED", mergeCommit: "s1" },
      { state: "OPEN", checks: "green", head: "h1" },
      { state: "MERGED", mergeCommit: "m9" },
    ];
  });

  it("merges a main that changes no file, by PR, then cuts from the new tip", async () => {
    const r = await train();
    expect(r).toMatchObject({ code: "cut", tag: "v0.4.99-dev.2" });
    expect(fake.mainMerges).toMatchObject([
      { sha: "c3", main: "mainsha", tree: "Q", key: "/k" },
    ]);
    expect(fake.opened.map((o) => o.branch)).toEqual([
      expect.stringMatching(/^b\/main-into-queue-/),
      BRANCH,
    ]);
    expect(called("pr.merge").map((c) => c[2])).toEqual(["mm1", "h1"]);
    expect(fake.versionCommits[0].sha).toBe("s1");
  });

  it.each([
    ["changes a file", () => (fake.mergeTree["origin/main"] = "X")],
    ["conflicts", () => delete fake.mergeTree["origin/main"]],
  ])("stops and names the paths when main %s", async (_name, make) => {
    make();
    fake.diff = { "c3 X": ["src/a.ts"], "c3 origin/main": ["src/a.ts"] };
    expect((await train()).code).toBe("failed");
    expect(fake.alerts[0]).toMatchObject({
      step: "main",
      code: "main-differs",
      paths: ["src/a.ts"],
    });
    expect(fake.out.join("\n")).toContain("src/a.ts");
    expect(fake.opened).toEqual([]);
  });

  it("makes no commit when main is already in", async () => {
    fake.hasMain.add("c3");
    fake.view = [
      { state: "OPEN", checks: "green", head: "h1" },
      { state: "MERGED", mergeCommit: "m9" },
    ];
    expect((await train()).code).toBe("cut");
    expect(fake.mainMerges).toEqual([]);
    expect(fake.opened.map((o) => o.branch)).toEqual([BRANCH]);
  });

  it("leaves it alone when there is nothing to cut, or on a dry run", async () => {
    await train({ dryRun: true });
    expect(fake.opened).toEqual([]);
    fake.tags = { "v0.4.99-dev.1": "c3" };
    expect((await train()).code).toBe("no-new-commits");
    expect(fake.mainMerges).toEqual([]);
  });
});

describe("train-cut: the main merge, in a real repository", () => {
  it("is signed, has the queue tip first and main second, and keeps the tree", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "train-main-"));
    const sh = (...a: string[]) =>
      execFileSync("git", a, {
        timeout: 90_000,
        killSignal: "SIGKILL",
        cwd: dir,
        encoding: "utf8",
        env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" },
      }).trim();
    sh("init", "-q", "-b", "main");
    sh("config", "user.email", "t@example.test");
    sh("config", "user.name", "t");
    sh("config", "commit.gpgsign", "false");
    sh("commit", "-q", "--allow-empty", "-m", "queue");
    const sha = sh("rev-parse", "HEAD");
    sh("commit", "-q", "--allow-empty", "-m", "release merge");
    const main = sh("rev-parse", "HEAD");
    const tree = sh("rev-parse", `${sha}^{tree}`);
    const key = path.join(dir, "k");
    execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key], {
      timeout: 90_000,
      killSignal: "SIGKILL",
    });
    const js = `
      import { execFileSync } from "node:child_process";
      const { makeMainMerge } = await import("./scripts/train-cut.mjs");
      const git = (args) => execFileSync("git", args, { cwd: ${JSON.stringify(dir)}, encoding: "utf8" }).trim();
      console.log(makeMainMerge(git, ${JSON.stringify({ sha, main, tree, key })}));`;
    const mm = execFileSync(
      process.execPath,
      ["--input-type=module", "-e", js],
      { timeout: 90_000, killSignal: "SIGKILL", cwd: ROOT, encoding: "utf8" },
    ).trim();
    expect(sh("show", "-s", "--format=%P %T", mm)).toBe(
      `${sha} ${main} ${tree}`,
    );
    expect(sh("cat-file", "-p", mm)).toContain("gpgsig");
  });
});

describe("train-cut: the version commit, in a real repository", () => {
  const sh = (cwd: string, ...a: string[]) =>
    execFileSync("git", a, {
      timeout: 90_000,
      killSignal: "SIGKILL",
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
    execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key], {
      timeout: 90_000,
      killSignal: "SIGKILL",
    });
    const js = `
      import { execFileSync } from "node:child_process";
      const { makeVersionCommit } = await import("./scripts/train-cut.mjs");
      const git = (args, o = {}) => execFileSync("git", args, { cwd: ${JSON.stringify(dir)}, encoding: "utf8", env: o.env ?? process.env, input: o.input }).trim();
      console.log(makeVersionCommit(git, { sha: ${JSON.stringify(base)}, version: "9.8.7-dev.3", message: "Version: 9.8.7-dev.3", key: ${JSON.stringify(key)} }));`;
    const vc = execFileSync(
      process.execPath,
      ["--input-type=module", "-e", js],
      {
        timeout: 90_000,
        killSignal: "SIGKILL",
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
      timeout: 90_000,
      killSignal: "SIGKILL",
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
      { timeout: 90_000, killSignal: "SIGKILL", cwd: ROOT, encoding: "utf8" },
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
        timeout: 300_000,
        killSignal: "SIGKILL",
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
        timeout: 90_000,
        killSignal: "SIGKILL",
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

describe("train-cut: the job's alert settings", () => {
  const job = (env: Record<string, string>) =>
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `const m = await import("./scripts/train-cut.mjs");
         process.stdout.write(m.plist({ node: "n", script: "s", repo: "r", log: "l", env: ${JSON.stringify(env)} }));`,
      ],
      { timeout: 90_000, killSignal: "SIGKILL", cwd: ROOT, encoding: "utf8" },
    );

  it("carries the den binary and the alert command into the job", () => {
    const p = job({
      DEN_TRAIN_DEN_BIN: "/x/den",
      DEN_TRAIN_ALERT_CMD: "a-cmd",
    });
    expect(p).toContain("<key>DEN_TRAIN_DEN_BIN</key><string>/x/den</string>");
    expect(p).toContain("<key>DEN_TRAIN_ALERT_CMD</key><string>a-cmd</string>");
  });

  it("escapes XML in a command, so the job file reads back as written", () => {
    const cmd = `a-cmd && b <in >"out" 'x &amp;'`;
    const p = job({ DEN_TRAIN_ALERT_CMD: cmd });
    const raw = /<key>DEN_TRAIN_ALERT_CMD<\/key><string>([^<]*)<\/string>/.exec(
      p,
    )![1]!;
    expect(raw).not.toMatch(/[>"]|&(?!(amp|lt|gt|quot);)/);
    const read = raw.replace(
      /&(amp|lt|gt|quot);/g,
      (_, n: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"' })[n]!,
    );
    expect(read).toBe(cmd);
  });

  it("carries nothing else, and nothing when unset", () => {
    const p = job({ SECRET_TOKEN: "t" });
    expect(p).not.toContain("DEN_TRAIN_DEN_BIN");
    expect(p).not.toContain("SECRET_TOKEN");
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
        timeout: 90_000,
        killSignal: "SIGKILL",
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

describe("train-cut: quarantine entries about to expire", () => {
  const row = {
    file: "tests/unit/a.test.ts",
    test: "group the flaky one",
    issue: 77,
    added: "2026-11-28",
  };
  const due = {
    file: row.file,
    test: row.test,
    issue: 77,
    expires: "2026-12-13",
  };
  const list = { max_age_days: 14, entries: [row] };

  it("says nothing four days before", async () => {
    fake.quarantine = list;
    fake.today = "2026-12-09T17:00:00Z";
    await train();
    expect(fake.warnings).toEqual([]);
    expect(fake.comments).toBeUndefined();
  });

  it("warns once, three days before, on the entry's issue, and still cuts", async () => {
    fake.quarantine = list;
    fake.today = "2026-12-10T17:00:00Z";
    expect(await train()).toMatchObject({ code: "cut" });
    expect(fake.warnings).toEqual([due]);
    expect(Object.keys(fake.comments!)).toEqual(["77"]);
    expect(fake.comments![77]).toHaveLength(1);

    fake.today = "2026-12-11T17:00:00Z";
    await train();
    expect(fake.warnings).toEqual([]);
    expect(fake.comments![77]).toHaveLength(1);
  });

  it("holds the cut when an entry expires before the next one, naming it", async () => {
    fake.quarantine = list;
    fake.today = "2026-12-12T17:00:00Z";
    expect(await train()).toMatchObject({
      code: "failed",
      step: "quarantine",
    });
    expect(fake.alerts).toEqual([
      expect.objectContaining({
        step: "quarantine",
        code: "quarantine-expiring",
        entries: [due],
      }),
    ]);
    expect(fake.versionCommits).toEqual([]);
    expect(called("push")).toEqual([]);
  });

  it("holds a dry run too, and posts nothing", async () => {
    fake.quarantine = list;
    fake.today = "2026-12-12T17:00:00Z";
    expect(await train({ dryRun: true })).toMatchObject({
      step: "quarantine",
    });
    expect(fake.comments).toBeUndefined();
  });

  it("cuts, and says so, when the warning can't be posted", async () => {
    fake.quarantine = list;
    fake.today = "2026-12-10T17:00:00Z";
    fake.flaky = { comments: 9 };
    expect(await train()).toMatchObject({ code: "cut" });
    expect(fake.alerts).toEqual([
      expect.objectContaining({
        step: "quarantine-warning",
        code: "quarantine-warning-failed",
      }),
    ]);
  });
});
