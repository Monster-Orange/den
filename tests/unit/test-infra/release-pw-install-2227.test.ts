import { describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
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

  it("the install has a step limit of its own", () => {
    expect(install?.["timeout-minutes"]).toBeGreaterThan(0);
  });

  it("the job leaves the tests thirty minutes after the install's limit", () => {
    expect(
      (tests["timeout-minutes"] ?? 0) - (install?.["timeout-minutes"] ?? 0),
    ).toBeGreaterThanOrEqual(30);
  });
});

describe("issue 2227: the Playwright cache is saved where every pull request can read it", () => {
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

describe("issue 2227: every Playwright cache is keyed on the runner image", () => {
  it("in every workflow that installs Playwright", () => {
    for (const file of [
      "ci.yml",
      "release-gates.yml",
      "repeat.yml",
      "pw-cache.yml",
    ]) {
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

  it("the install script names the image beside the Playwright version", () => {
    const out = execFileSync("bash", ["scripts/ci-pw-install.sh", "version"], {
      timeout: 300_000,
      killSignal: "SIGKILL",
      cwd: ROOT,
      encoding: "utf-8",
      env: { ...process.env, ImageOS: "img", ImageVersion: "7" },
    });
    expect(out).toMatch(/^image=img-7$/m);
  });
});
