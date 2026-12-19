import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";

const DIR = path.join(process.cwd(), ".github", "workflows");

interface Step {
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  "continue-on-error"?: boolean;
  "timeout-minutes"?: number;
  with?: Record<string, unknown>;
}
interface Workflow {
  jobs: Record<string, { "timeout-minutes"?: number; steps?: Step[] }>;
}

const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".yml"));
const FAILED = (id: string): string =>
  `steps.${id}.outcome == '${"fail" + "ure"}'`;
const NO_LIMIT = 360;
const WAIT_MIN = 0.75;
const WORK_MIN = 2;
const isCheckout = (s: Step): boolean =>
  String(s.uses ?? "").startsWith("actions/checkout@");

function problems(doc: Workflow): string[] {
  const out: string[] = [];
  for (const [job, j] of Object.entries(doc.jobs)) {
    const { steps = [] } = j;
    const ids = new Set<string>();
    steps.forEach((s, i) => {
      if (!isCheckout(s)) return;
      const at = `${job} step ${i + 1}`;
      const retryOf = /^steps\.([\w-]+)\.outcome == /.exec(s.if ?? "");
      if (retryOf) {
        const first = steps.findIndex((x) => x.id === retryOf[1]);
        const same =
          first >= 0 &&
          JSON.stringify(steps[first].with ?? {}) ===
            JSON.stringify(s.with ?? {}) &&
          steps[first].uses === s.uses;
        if (!same || steps[i - 2]?.id !== retryOf[1])
          out.push(`${at}: the second try does not repeat the first`);
        return;
      }
      if (!s.id) return void out.push(`${at}: no id`);
      if (ids.has(s.id)) out.push(`${at}: id ${s.id} used twice`);
      ids.add(s.id);
      if (s["continue-on-error"] !== true)
        out.push(`${at}: first try can fail the job`);
      if (typeof s["timeout-minutes"] !== "number")
        out.push(`${at}: no step timeout`);
      const wait = steps[i + 1];
      const again = steps[i + 2];
      if (wait?.if !== FAILED(s.id) || !/sleep \d+/.test(wait.run ?? ""))
        out.push(`${at}: no wait after the first try`);
      if (!again || !isCheckout(again) || again.if !== FAILED(s.id))
        out.push(`${at}: no second try after the wait`);
      else if (typeof again["timeout-minutes"] !== "number")
        out.push(`${at}: no step timeout on the second try`);
    });
    const tries = steps.reduce(
      (sum, s) =>
        isCheckout(s)
          ? sum + (s["timeout-minutes"] ?? 0) + (s.if ? WAIT_MIN : 0)
          : sum,
      0,
    );
    if (tries && (j["timeout-minutes"] ?? NO_LIMIT) < tries + WORK_MIN)
      out.push(`${job}: the job stops before the second try can finish`);
  }
  return out;
}

describe("every checkout in the workflows retries once (issue 3138)", () => {
  it("finds checkouts to pin", () => {
    const n = files.reduce(
      (a, f) =>
        a +
        Object.values(
          (yaml.parse(fs.readFileSync(path.join(DIR, f), "utf8")) as Workflow)
            .jobs,
        )
          .flatMap((j) => j.steps ?? [])
          .filter(isCheckout).length,
      0,
    );
    expect(n).toBeGreaterThan(30);
  });

  it.each(files)("%s: each checkout is the retrying form", (f) => {
    const doc = yaml.parse(
      fs.readFileSync(path.join(DIR, f), "utf8"),
    ) as Workflow;
    expect(problems(doc)).toEqual([]);
  });

  it("a plain checkout is reported", () => {
    const doc = yaml.parse(
      "jobs:\n  a:\n    steps:\n      - uses: actions/checkout@abc\n        with:\n          fetch-depth: 0\n",
    ) as Workflow;
    expect(problems(doc)).toEqual(["a step 1: no id"]);
  });

  it("a job too short for both tries is reported", () => {
    const tries = [
      "      - id: co\n        continue-on-error: true\n        timeout-minutes: 2\n        uses: actions/checkout@abc\n",
      "      - if: steps.co.outcome == 'failure'\n        run: sleep 45\n",
      "      - if: steps.co.outcome == 'failure'\n        timeout-minutes: 2\n        uses: actions/checkout@abc\n",
    ].join("");
    const at = (limit: number) =>
      problems(
        yaml.parse(
          `jobs:\n  a:\n    timeout-minutes: ${limit}\n    steps:\n${tries}`,
        ) as Workflow,
      );
    expect(at(5)).toEqual([
      "a: the job stops before the second try can finish",
    ]);
    expect(at(7)).toEqual([]);
  });

  it("a sparse checkout keeps its inputs on both tries", () => {
    const f = "ci.yml";
    const steps = Object.values(
      (yaml.parse(fs.readFileSync(path.join(DIR, f), "utf8")) as Workflow).jobs,
    ).flatMap((j) => j.steps ?? []);
    const sparse = steps.filter(
      (s) => isCheckout(s) && s.with?.["sparse-checkout"],
    );
    expect(sparse).toHaveLength(2);
  });
});
