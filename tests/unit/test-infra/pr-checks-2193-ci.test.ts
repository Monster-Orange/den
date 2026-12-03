import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";

const ROOT = path.join(__dirname, "../../..");

describe("issue 2193: ci.yml picks the tests in `fast`, so the shards don't wait for the pr job", () => {
  type Step = {
    id?: string;
    name?: string;
    if?: string;
    run?: string;
    env?: Record<string, string>;
  };
  type Job = {
    needs?: string | string[];
    if?: string;
    outputs?: Record<string, string>;
    steps: Step[];
  };
  const ci = yaml.parse(
    fs.readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf-8"),
  ) as { jobs: Record<string, Job> };
  const needs = (j: Job) => ([] as string[]).concat(j.needs ?? []);
  const runs = (j: Job) => j.steps.map((s) => s.run ?? "").join("\n");

  it("fast picks the tests on a pull request and plans the shards", () => {
    const pick = ci.jobs.fast.steps.find((s) => s.id === "select");
    expect(pick?.if).toBe(
      "github.event_name == 'pull_request' || github.event_name == 'merge_group'",
    );
    expect(pick?.run).toMatch(
      /affected-tests\.mjs "\$BASE" HEAD --out affected\.txt/,
    );
    expect(pick?.run).toContain("scripts/ci-force-all.mjs");
    expect(pick?.run).toMatch(
      /shard-plan\.cjs --files plan-files\.txt \$plan --count/,
    );
    for (const out of ["shards", "shard_count", "nav", "osuser", "selection"])
      expect([out, ci.jobs.fast.outputs?.[out]]).toEqual([
        out,
        `\${{ steps.select.outputs.${out} }}`,
      ]);
  });

  it("the shards, the nav and the OS-user jobs wait for fast alone", () => {
    for (const name of ["pr-shards", "den-ui-nav", "os-user-linux"]) {
      expect([name, needs(ci.jobs[name])]).toEqual([name, ["fast"]]);
      expect([name, JSON.stringify(ci.jobs[name])]).not.toEqual([
        name,
        expect.stringContaining("needs.pr.outputs"),
      ]);
    }
    const when = ci.jobs["pr-shards"].if ?? "";
    expect(when).toContain(
      "(github.event_name == 'pull_request' || github.event_name == 'merge_group')",
    );
    expect(when).toContain("needs.fast.outputs.shards != '[]'");
  });

  it("the pr job runs the checks, never the tests", () => {
    expect(runs(ci.jobs.pr)).not.toMatch(/\bnpm test\b|npx jest/);
    expect(runs(ci.jobs.pr)).not.toContain("affected-tests.mjs");
  });

  it("a shard plans an affected set as fast did", () => {
    const pick = ci.jobs["pr-shards"].steps
      .map((s) => s.run ?? "")
      .find((r) => r.includes("shard-plan.cjs"));
    expect(pick).toMatch(/plan=--affected/);
    expect(pick).toMatch(
      /shard-plan\.cjs --files affected\.txt \$plan --shard/,
    );
  });
});
