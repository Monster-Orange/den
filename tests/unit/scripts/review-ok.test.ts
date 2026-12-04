import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";

const SCRIPT = path.join(process.cwd(), "scripts", "review-ok.mjs");
const HEAD = "a".repeat(40);
const OLD = "b".repeat(40);

function decide(body: string, head: string): { ok: boolean; sha: string | null } {
  const r = spawnSync(
    "node",
    [
      "--input-type=module",
      "-e",
      `const m = await import(${JSON.stringify(SCRIPT)}); process.stdout.write(JSON.stringify({ ok: m.reviewOk(process.env.B, process.env.H), sha: m.okSha(process.env.B) }));`,
    ],
    { encoding: "utf-8", env: { ...process.env, B: body, H: head } },
  );
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout) as { ok: boolean; sha: string | null };
}

describe("review-ok parser", () => {
  it("accepts an OK whose first line names the current head", () => {
    expect(decide(`Reviewer OK: ${HEAD}`, HEAD).ok).toBe(true);
    expect(decide(`Reviewer OK: ${HEAD}\nlooks fine`, HEAD).ok).toBe(true);
    expect(decide(`Reviewer OK: ${HEAD}\r\nlooks fine`, HEAD).ok).toBe(true);
  });

  it("sets nothing for an older head", () => {
    expect(decide(`Reviewer OK: ${OLD}`, HEAD).ok).toBe(false);
  });

  it("sets nothing for a short sha or a malformed line", () => {
    expect(decide(`Reviewer OK: ${HEAD.slice(0, 7)}`, HEAD).ok).toBe(false);
    expect(decide(`Reviewer OK: ${HEAD}x`, HEAD).ok).toBe(false);
    expect(decide(`Reviewer OK:  ${HEAD}`, HEAD).ok).toBe(false);
    expect(decide(`reviewer ok: ${HEAD}`, HEAD).ok).toBe(false);
    expect(decide(`Reviewer OK: ${HEAD.toUpperCase()}`, HEAD).ok).toBe(false);
  });

  it("reads only the first line", () => {
    expect(decide(`hello\nReviewer OK: ${HEAD}`, HEAD).ok).toBe(false);
    expect(decide(``, HEAD).ok).toBe(false);
  });

  it("never matches when the head is not a full sha", () => {
    expect(decide(`Reviewer OK: ${HEAD}`, HEAD.slice(0, 7)).ok).toBe(false);
  });
});

type PrFile = { filename: string; patch?: string };

function versionOnly(files: PrFile[]): boolean {
  const r = spawnSync(
    "node",
    [
      "--input-type=module",
      "-e",
      `const m = await import(${JSON.stringify(SCRIPT)}); process.stdout.write(JSON.stringify(m.versionOnlyDiff(JSON.parse(process.env.F))));`,
    ],
    { encoding: "utf-8", env: { ...process.env, F: JSON.stringify(files) } },
  );
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout) as boolean;
}

const PKG: PrFile = {
  filename: "package.json",
  patch: [
    "@@ -1,5 +1,5 @@",
    " {",
    '   "name": "den",',
    '-  "version": "0.4.98",',
    '+  "version": "0.4.99",',
    '   "private": true',
  ].join("\n"),
};
const LOCK: PrFile = {
  filename: "package-lock.json",
  patch: [
    "@@ -1,11 +1,11 @@",
    " {",
    '   "name": "den",',
    '-  "version": "0.4.98",',
    '+  "version": "0.4.99",',
    '   "lockfileVersion": 3,',
    '   "requires": true,',
    '   "packages": {',
    '     "": {',
    '       "name": "den",',
    '-      "version": "0.4.98",',
    '+      "version": "0.4.99",',
    '       "license": "MIT"',
  ].join("\n"),
};
const EXAMPLE: PrFile = {
  filename: "examples/distribution/package.json",
  patch: [
    "@@ -1,4 +1,4 @@",
    " {",
    '   "name": "dist",',
    '-  "version": "0.4.98",',
    '+  "version": "0.4.99",',
    '   "private": true',
  ].join("\n"),
};

describe("review-ok: a version-only diff", () => {
  it("passes when only the version fields change", () => {
    expect(versionOnly([PKG, LOCK, EXAMPLE])).toBe(true);
    expect(versionOnly([PKG])).toBe(true);
  });

  it("stays pending with one other changed line in an allowed file", () => {
    const extra = {
      ...PKG,
      patch: `${PKG.patch}\n-  "private": true\n+  "private": false`,
    };
    expect(versionOnly([extra, LOCK, EXAMPLE])).toBe(false);
  });

  it("stays pending with any other file", () => {
    expect(
      versionOnly([PKG, { filename: "src/a.ts", patch: "@@ -1 +1 @@\n-a\n+b" }]),
    ).toBe(false);
    expect(versionOnly([PKG, { filename: "CHANGELOG.md" }])).toBe(false);
  });

  it("stays pending for a nested version in the lock file", () => {
    const nested = {
      filename: "package-lock.json",
      patch: [
        "@@ -400,5 +400,5 @@",
        '     "node_modules/x": {',
        '-      "version": "1.0.0",',
        '+      "version": "1.0.1",',
        '       "dev": true',
      ].join("\n"),
    };
    expect(versionOnly([PKG, nested])).toBe(false);
  });

  it("stays pending with no files or a file that has no patch", () => {
    expect(versionOnly([])).toBe(false);
    expect(versionOnly([{ filename: "package.json" }])).toBe(false);
  });
});

type Job = { if?: string; steps?: { uses?: string; with?: { ref?: string } }[] };

function jobs(): Record<string, Job> {
  const file = path.join(process.cwd(), ".github", "workflows", "review-ok.yml");
  return (yaml.parse(fs.readFileSync(file, "utf-8")) as { jobs: Record<string, Job> }).jobs;
}

describe("review-ok workflow", () => {
  it("lets only an owner, member or collaborator comment set the status", () => {
    const cond = jobs().ok?.if ?? "";
    expect(cond).toContain("author_association");
    const list = /fromJSON\('(\[[^']*\])'\)/.exec(cond);
    expect(JSON.parse(list?.[1] ?? "[]")).toEqual(["OWNER", "MEMBER", "COLLABORATOR"]);
    expect(cond).toContain("github.event.issue.pull_request");
  });

  it("never checks out the pull request's own code", () => {
    for (const job of Object.values(jobs()))
      for (const step of job.steps ?? [])
        if (step.uses?.startsWith("actions/checkout"))
          expect(step.with?.ref).toBe("${{ github.event.repository.default_branch }}");
  });
});
