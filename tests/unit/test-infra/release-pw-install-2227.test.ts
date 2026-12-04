import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";

const ROOT = path.join(__dirname, "../../..");

describe("issue 2227: a slow Playwright install can't push a release test shard past its limit", () => {
  type Step = { run?: string; "timeout-minutes"?: number };
  type Job = { "timeout-minutes"?: number; steps: Step[] };
  const tests = (
    yaml.parse(
      fs.readFileSync(
        path.join(ROOT, ".github", "workflows", "release-gates.yml"),
        "utf-8",
      ),
    ) as { jobs: Record<string, Job> }
  ).jobs.tests;
  const install = tests.steps.find(
    (s) => s.run?.trim() === "bash scripts/ci-pw-install.sh",
  );

  it("the install has its own step limit, of eight minutes at most", () => {
    expect(install?.["timeout-minutes"]).toBeGreaterThan(0);
    expect(install?.["timeout-minutes"]).toBeLessThanOrEqual(8);
  });

  it("the job leaves the tests thirty minutes after the install's limit", () => {
    expect(
      (tests["timeout-minutes"] ?? 0) - (install?.["timeout-minutes"] ?? 0),
    ).toBeGreaterThanOrEqual(30);
  });
});
