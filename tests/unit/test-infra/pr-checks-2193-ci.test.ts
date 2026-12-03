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
      /shard-plan\.cjs --files plan-files\.txt \$plan --browser-files browser\.txt --count/,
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
      /shard-plan\.cjs --files affected\.txt \$plan --browser-files browser\.txt --shard/,
    );
  });
});

describe("issue 2193: a shard with no browser test installs no Playwright", () => {
  type Step = {
    id?: string;
    name?: string;
    if?: string;
    run?: string;
    uses?: string;
  };
  const ci = yaml.parse(
    fs.readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf-8"),
  ) as { jobs: Record<string, { steps: Step[] }> };
  const steps = ci.jobs["pr-shards"].steps;
  const pick = steps.find((s) => s.id === "pick");

  it("the shard's pick says whether it holds a browser test", () => {
    expect(pick?.run).toMatch(/--browser-out browser\.txt/);
    expect(pick?.run).toMatch(
      /echo "browser=\$\(node scripts\/shard-plan\.cjs [^)]*--browser-files browser\.txt --browser \$\{\{ matrix\.shard \}\}\)" >> "\$GITHUB_OUTPUT"/,
    );
    const fast = ci.jobs.fast.steps.find((s) => s.id === "select")?.run ?? "";
    expect(fast).toMatch(/--browser-out browser\.txt/);
    expect(fast).toMatch(
      /shard-plan\.cjs --files plan-files\.txt \$plan --browser-files browser\.txt --count/,
    );
  });

  it("every Playwright step in a shard runs only for a browser shard", () => {
    const pw = steps.filter(
      (s) =>
        (s.run ?? "").includes("ci-pw-install.sh") ||
        ((s.uses ?? "").startsWith("actions/cache@") &&
          JSON.stringify(s).includes("ms-playwright")),
    );
    expect(pw.length).toBe(3);
    for (const s of pw)
      expect([s.name ?? s.run ?? s.uses, s.if]).toEqual([
        s.name ?? s.run ?? s.uses,
        "steps.pick.outputs.browser == 'true'",
      ]);
  });

  it("the apt cache is keyed on the runner image too, in every workflow that installs Playwright", () => {
    for (const file of ["ci.yml", "release-gates.yml", "repeat.yml"]) {
      const text = fs.readFileSync(
        path.join(ROOT, ".github", "workflows", file),
        "utf-8",
      );
      const keys = text.match(/key: playwright-[^\n]*-apt/g) ?? [];
      expect([file, keys.length > 0]).toEqual([file, true]);
      for (const k of keys)
        expect([file, k]).toEqual([
          file,
          expect.stringContaining("${{ steps.pw.outputs.image }}"),
        ]);
    }
  });
});

describe("issue 2193: the Playwright cache is saved where every pull request can read it", () => {
  type Step = {
    id?: string;
    if?: string;
    run?: string;
    uses?: string;
    with?: Record<string, unknown>;
  };
  const read = (file: string) =>
    yaml.parse(
      fs.readFileSync(path.join(ROOT, ".github", "workflows", file), "utf-8"),
    ) as {
      on: Record<string, unknown>;
      jobs: Record<string, { "runs-on"?: string; steps: Step[] }>;
    };
  const cacheOf = (steps: Step[]) =>
    steps.find(
      (s) =>
        /^actions\/cache(\/restore|\/save)?@/.test(s.uses ?? "") &&
        JSON.stringify(s.with ?? {}).includes("ms-playwright"),
    );

  it("pw-cache.yml runs on pushes to next/queue and main, and every day", () => {
    const w = read("pw-cache.yml");
    expect(w.on.push).toEqual({ branches: ["main", "next/queue"] });
    expect(Object.keys(w.on).sort()).toEqual([
      "push",
      "schedule",
      "workflow_dispatch",
    ]);
  });

  it("it saves under the shards' key and paths, and installs only when this image has no cache yet", () => {
    const shard = cacheOf(read("ci.yml").jobs["pr-shards"].steps)!.with!;
    const [job] = Object.values(read("pw-cache.yml").jobs);
    expect(job["runs-on"]).toBe("ubuntu-latest");
    const look = job.steps.find((s) =>
      (s.uses ?? "").startsWith("actions/cache/restore@"),
    );
    const save = job.steps.find((s) =>
      (s.uses ?? "").startsWith("actions/cache/save@"),
    );
    for (const s of [look, save])
      expect([s?.with?.key, s?.with?.path]).toEqual([shard.key, shard.path]);
    expect(look?.with?.["lookup-only"]).toBe(true);
    const missing = `steps.${look?.id}.outputs.cache-hit != 'true'`;
    const install = job.steps.find(
      (s) => (s.run ?? "").trim() === "bash scripts/ci-pw-install.sh",
    );
    for (const s of [install, save]) expect(s?.if).toBe(missing);
  });
});
