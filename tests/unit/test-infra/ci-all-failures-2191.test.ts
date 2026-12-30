import { afterAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";

const ROOT = process.cwd();
const SCRIPT = path.join(ROOT, "scripts", "ci-ok.mjs");
const made: string[] = [];
const tmp = (prefix: string) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(d);
  return d;
};
afterAll(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

interface Step {
  id?: string;
  name?: string;
  if?: string;
  run?: string;
  uses?: string;
  "continue-on-error"?: boolean;
  env?: Record<string, string>;
  with?: Record<string, string>;
}
interface Job {
  needs?: string | string[];
  if?: string;
  outputs?: Record<string, string>;
  steps?: Step[];
}
const ci = yaml.parse(
  fs.readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf-8"),
) as { jobs: Record<string, Job> };
const steps = (job: string): Step[] => ci.jobs[job]?.steps ?? [];
const words = (s: Step) => (s.run ?? "").trim().split(/\s+/);
const runsTests = (s: Step) =>
  words(s).some((w, i, all) => w === "npm" && all[i + 1] === "test");

function ciOk(env: Record<string, string>, args: string[] = []) {
  const dir = tmp("den-2191-");
  const out = path.join(dir, "out");
  const summary = path.join(dir, "summary");
  const p = spawnSync(process.execPath, [SCRIPT, ...args], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    encoding: "utf-8",
    env: {
      ...process.env,
      GITHUB_OUTPUT: out,
      GITHUB_STEP_SUMMARY: summary,
      ...env,
    },
  });
  const read = (f: string) =>
    fs.existsSync(f) ? fs.readFileSync(f, "utf-8") : "";
  return {
    ...p,
    text: p.stdout + p.stderr,
    out: read(out),
    summary: read(summary),
  };
}

const NEEDS_OK = {
  fast: {
    result: "success",
    outputs: { nav: "false", shards: "[1]", osuser: "false" },
  },
  pr: { result: "success", outputs: {} },
  "den-ui-nav": { result: "skipped", outputs: {} },
  "pr-shards": { result: "success", outputs: {} },
  "pr-node22": { result: "success", outputs: {} },
  "os-user-linux": { result: "skipped", outputs: {} },
};

function results(files: Record<string, unknown>) {
  const dir = tmp("den-2191-results-");
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(body));
  }
  return dir;
}
const jestRun = (failed: string[], passed: string[] = []) => ({
  numFailedTestSuites: failed.length,
  testResults: [
    ...failed.map((f) => ({
      name: `/runner/work/den/den/${f}`,
      status: "failed",
    })),
    ...passed.map((f) => ({
      name: `/runner/work/den/den/${f}`,
      status: "passed",
    })),
  ],
});

describe("issue 2191: no check in the pr job hides the tests", () => {
  const pr = steps("pr");
  const select = pr.findIndex((s) => s.id === "record");
  const install = pr.findIndex(
    (s) =>
      words(s).length === 2 && words(s)[0] === "npm" && words(s)[1] === "ci",
  );

  it("every check between the install and the test pick reports and goes on", () => {
    expect(install).toBeGreaterThan(-1);
    expect(select).toBeGreaterThan(install);
    const checks = pr.slice(install + 1, select);
    expect(checks.length).toBeGreaterThanOrEqual(10);
    for (const s of checks)
      expect([s.name ?? s.run, s.id ?? "", s["continue-on-error"]]).toEqual([
        s.name ?? s.run,
        expect.stringMatching(/^[a-z0-9-]+$/),
        true,
      ]);
  });

  it("the guardrail and structure lints are among them", () => {
    const ids = pr.slice(install + 1, select).map((s) => s.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "guardrail-lint",
        "structure-lint",
        "lint",
        "typecheck",
      ]),
    );
  });

  it("the job's last step runs always, records the failed checks and fails the job", () => {
    const last = pr[pr.length - 1];
    expect(last.id).toBe("checks");
    expect(last.if).toMatch(/always\(\)/);
    expect(last.run).toMatch(/ci-ok\.mjs --steps/);
    expect(last.env?.STEPS).toMatch(/toJSON\(steps\)/);
    expect(ci.jobs.pr.outputs?.failed).toMatch(
      /steps\.checks\.outputs\.failed/,
    );
  });

  it.each(["pr-shards"])(
    "%s: every test step after the first runs even when one failed",
    (job) => {
      const s = steps(job);
      const first = s.findIndex(runsTests);
      expect(first).toBeGreaterThan(-1);
      for (const t of s.slice(first + 1).filter(runsTests))
        expect(t.if ?? "").toMatch(/!cancelled\(\)|always\(\)/);
    },
  );

  it.each(["pr-shards"])(
    "%s: every test step writes jest's results, and they are kept",
    (job) => {
      const s = steps(job);
      for (const t of s.filter(runsTests))
        expect(t.run).toMatch(/--json --outputFile=/);
      const up = s.find(
        (u) =>
          /upload-artifact/.test(u.uses ?? "") &&
          /(results|times)-\*\.json/.test(u.with?.path ?? ""),
      );
      expect(up?.if ?? "").toMatch(/!cancelled\(\)|always\(\)/);
    },
  );

  it("the shards run whatever the pr job does, once fast planned them", () => {
    const j = ci.jobs["pr-shards"].if ?? "";
    expect(j).toMatch(/!cancelled\(\)/);
    expect(j).toContain("needs.fast.result == 'success'");
    expect(j).toContain("needs.fast.outputs.shards != '[]'");
    expect(j).toContain("needs.fast.outputs.shards != ''");
  });

  it("ci-ok fetches every job's test results before it judges", () => {
    const s = steps("ci-ok");
    const judge = s.findIndex((x) => /ci-ok\.mjs/.test(x.run ?? ""));
    const fetched = s
      .slice(0, judge)
      .filter((x) => /download-artifact/.test(x.uses ?? ""))
      .map((x) => x.with?.pattern ?? x.with?.name ?? "");
    expect(fetched).toEqual(expect.arrayContaining(["shard-times-*"]));
    expect(s[judge].env?.RESULTS).toBeTruthy();
  });
});

describe("issue 2191: ci-ok lists every failure together", () => {
  it("--steps: a failed check is listed, recorded as an output, and fails the step", () => {
    const p = ciOk(
      {
        STEPS: JSON.stringify({
          "guardrail-lint": { outcome: "success", conclusion: "success" },
          "structure-lint": { outcome: "failure", conclusion: "success" },
          typecheck: { outcome: "failure", conclusion: "success" },
          select: { outcome: "success", conclusion: "success" },
        }),
      },
      ["--steps"],
    );
    expect(p.status).toBe(1);
    expect(p.out).toMatch(/^failed=structure-lint,typecheck$/m);
    expect(p.text).toMatch(/structure-lint/);
    expect(p.summary).toMatch(/typecheck/);
  });

  it("--steps: every check passed, nothing recorded, the step passes", () => {
    const p = ciOk(
      {
        STEPS: JSON.stringify({
          lint: { outcome: "success", conclusion: "success" },
        }),
      },
      ["--steps"],
    );
    expect(p.status).toBe(0);
    expect(p.out).toMatch(/^failed=$/m);
  });

  it("--steps --not-blocking: a quarantined failure is reported apart and doesn't fail the step; any other still does", () => {
    const steps = (lint: string) =>
      JSON.stringify({
        quarantined: { outcome: "failure", conclusion: "success" },
        lint: { outcome: lint, conclusion: "success" },
      });
    const quiet = ciOk({ STEPS: steps("success") }, [
      "--steps",
      "--not-blocking",
      "quarantined",
    ]);
    expect(quiet.status).toBe(0);
    expect(quiet.out).toMatch(/^failed=$/m);
    expect(quiet.summary).toMatch(/quarantined/);
    const red = ciOk({ STEPS: steps("failure") }, [
      "--steps",
      "--not-blocking",
      "quarantined",
    ]);
    expect(red.status).toBe(1);
    expect(red.out).toMatch(/^failed=lint$/m);
  });

  it("a failed check and a failing test file in another job are both listed, and it fails", () => {
    const dir = results({
      "pr-results/results-skip.json": jestRun([], ["tests/unit/a.test.ts"]),
      "shard-times-2/times-skip.json": jestRun(
        ["tests/unit/b.test.ts"],
        ["tests/unit/c.test.ts"],
      ),
      "tested.json": { tree: "x" },
    });
    const p = ciOk({
      RESULTS: dir,
      NEEDS: JSON.stringify({
        ...NEEDS_OK,
        pr: {
          result: "failure",
          outputs: { ...NEEDS_OK.pr.outputs, failed: "structure-lint" },
        },
        "pr-shards": { result: "failure", outputs: {} },
      }),
    });
    expect(p.status).toBe(1);
    expect(p.text).toMatch(/structure-lint/);
    expect(p.text).toMatch(/^.*tests\/unit\/b\.test\.ts$/m);
    expect(p.text).not.toMatch(/tests\/unit\/c\.test\.ts/);
    expect(p.text).not.toMatch(/\/runner\/work/);
    expect(p.summary).toMatch(/structure-lint/);
    expect(p.summary).toMatch(/tests\/unit\/b\.test\.ts/);
  });

  it("no results folder (nothing ran tests): judges the jobs alone", () => {
    const p = ciOk({
      RESULTS: path.join(os.tmpdir(), "den-2191-none"),
      NEEDS: JSON.stringify(NEEDS_OK),
    });
    expect(p.status).toBe(0);
  });
});
