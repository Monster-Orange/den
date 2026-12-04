import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";

type Step = { id?: string; if?: string; run?: string };
type Job = { steps?: Step[] };

const ROOT = path.join(__dirname, "../../..");
const ci = yaml.parse(
  fs.readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf-8"),
) as { jobs: Record<string, Job> };

const isInstall = (s: Step) =>
  (s.run ?? "").trim() === "bash scripts/ci-pw-install.sh";
const RUNNERS: Record<string, string> = { npm: "test", npx: "jest" };
const runsTests = (s: Step) => {
  const w = (s.run ?? "").split(/\s+/);
  return w.some((word, i) => word in RUNNERS && RUNNERS[word] === w[i + 1]);
};
const jobs = Object.entries(ci.jobs).filter(([, j]) =>
  (j.steps ?? []).some(isInstall),
);

describe("a failed Playwright install stops the tests after it, so the summary shows the install alone", () => {
  it("finds the jobs that install Playwright", () => {
    expect(jobs.map(([name]) => name)).toEqual(
      expect.arrayContaining(["pr-shards", "nightly-node22"]),
    );
  });

  it.each(jobs)("%s: the install has an id", (_name, job) => {
    expect(job.steps!.find(isInstall)?.id).toBeTruthy();
  });

  it.each(jobs)(
    "%s: every test step after the install runs only when it did not fail",
    (_name, job) => {
      const steps = job.steps!;
      const at = steps.findIndex(isInstall);
      const guard = `steps.${steps[at].id}.outcome != 'failure'`;
      for (const s of steps.slice(at + 1).filter(runsTests))
        expect([s.run, s.if ?? ""]).toEqual([
          s.run,
          s.if ? expect.stringContaining(guard) : "",
        ]);
      for (const s of steps.slice(at + 1).filter((t) => runsTests(t) && t.if))
        expect([s.run, s.if!.includes("||")]).toEqual([s.run, false]);
    },
  );
});
