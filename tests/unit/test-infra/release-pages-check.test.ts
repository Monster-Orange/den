import { describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";

const ROOT = process.cwd();
const SCRIPT = "scripts/release-pages-check.mjs";

interface Step {
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  "continue-on-error"?: boolean;
}
interface Job {
  needs?: string | string[];
  if?: string;
  permissions?: Record<string, string>;
  environment?: unknown;
  steps?: Step[];
}
const raw = fs.readFileSync(
  path.join(ROOT, ".github", "workflows", "release.yml"),
  "utf8",
);
const jobs = (yaml.parse(raw) as { jobs: Record<string, Job> }).jobs;
const needs = (name: string): string[] => [jobs[name].needs ?? []].flat();
const runs = (): string =>
  (jobs.pages?.steps ?? []).map((s) => s.run ?? "").join("\n");

describe("release.yml: the packed package's pages are opened before it publishes (issue 3318)", () => {
  it.each(["tag", "publish", "den-ui"])(
    "%s needs the pages job, with no status function that would pass a failed, skipped or cancelled one",
    (name) => {
      expect(needs(name)).toContain("pages");
      expect(jobs[name].if).not.toMatch(
        /\b(always|cancelled|failure|success)\s*\(/,
      );
    },
  );

  it("the pages job runs after the gates, on a dry run too", () => {
    expect(needs("pages")).toEqual(["gates"]);
    expect(jobs.pages.if).toBe(
      "${{ !cancelled() && needs.gates.result == 'success' }}",
    );
  });

  it("can only read, holds no secret, and nothing in it may fail quietly", () => {
    expect(jobs.pages.permissions).toEqual({ contents: "read" });
    expect(jobs.pages.environment).toBeUndefined();
    expect(JSON.stringify(jobs.pages)).not.toMatch(/secrets\.|github\.token/);
    for (const s of jobs.pages.steps ?? [])
      if (!s.uses?.startsWith("actions/checkout@"))
        expect(s["continue-on-error"]).toBeUndefined();
  });

  it("checks out main's copy, never the promoted commit, and keeps no token", () => {
    const checkouts = (jobs.pages.steps ?? []).filter((s) =>
      s.uses?.startsWith("actions/checkout@"),
    );
    expect(checkouts.length).toBeGreaterThan(0);
    for (const c of checkouts)
      expect(c.with).toEqual({ "persist-credentials": false });
  });

  it("opens the artifact the publish job takes, after its checksum", () => {
    const download = jobs.pages.steps?.find((s) =>
      s.uses?.startsWith("actions/download-artifact@"),
    );
    expect(download?.with).toEqual({ name: "release", path: "release" });
    const text = runs();
    expect(text.indexOf("sha256sum -c SHA256SUMS")).toBeGreaterThan(-1);
    expect(text.indexOf(`node ${SCRIPT}`)).toBeGreaterThan(
      text.indexOf("sha256sum -c SHA256SUMS"),
    );
  });

  it("the script without a package file exits 2 with a code", () => {
    let status = 0;
    let stderr = "";
    try {
      execFileSync(process.execPath, [path.join(ROOT, SCRIPT)], {
        stdio: "pipe",
        timeout: 60000,
      });
    } catch (e) {
      const err = e as { status: number; stderr: Buffer };
      status = err.status;
      stderr = String(err.stderr);
    }
    expect(status).toBe(2);
    expect(stderr.trim()).toBe("usage_tarball");
  });
});
