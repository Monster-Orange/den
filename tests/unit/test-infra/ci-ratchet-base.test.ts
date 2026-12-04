import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";

type Step = {
  id?: string;
  name?: string;
  run?: string;
  env?: Record<string, string>;
};
type Job = { if?: string; steps?: Step[] };

const ROOT = path.join(__dirname, "../../..");
const ci = yaml.parse(
  fs.readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf-8"),
) as { jobs: Record<string, Job> };

const all = Object.entries(ci.jobs).flatMap(([job, j]) =>
  (j.steps ?? []).map((s) => ({
    job,
    jobIf: j.if ?? "",
    key: s.id ?? s.name ?? s.run ?? "",
    text: [s.run ?? "", ...Object.values(s.env ?? {})].join("\n"),
    run: s.run ?? "",
  })),
);

const JUDGES =
  /brittle-ratchet\.mjs --base|org-name-commits\.mjs|guardrail-lint\/mo-gates\.mjs|arch-ratchet\.mjs .*--base/;
const PICKS = /affected-tests\.mjs/;
const prOnly = (jobIf: string) =>
  !/github\.event_name == 'push' \|\| github\.event_name == 'workflow_dispatch'/.test(
    jobIf,
  );

describe("a check that judges this change's lines is based on the merge's first parent, never the event's base.sha", () => {
  const judges = all.filter((s) => JUDGES.test(s.run) && prOnly(s.jobIf));

  it("finds the judging steps", () => {
    expect(judges.map((s) => s.key)).toEqual(
      expect.arrayContaining(["brittle-ratchet", "org-names-commits"]),
    );
  });

  it.each(judges.map((s) => [`${s.job} › ${s.key}`, s.text]))(
    "%s",
    (_key, text) => {
      expect(text).not.toContain("pull_request.base.sha");
      expect(text).toContain("'HEAD^1'");
    },
  );

  it("base.sha is left only where it widens the tests a pull request runs", () => {
    const left = all
      .filter(
        (s) => s.text.includes("pull_request.base.sha") && prOnly(s.jobIf),
      )
      .filter((s) => !PICKS.test(s.run))
      .map((s) => `${s.job} › ${s.key}`);
    expect(left).toEqual([]);
  });
});
