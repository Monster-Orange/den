import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";

const SCRIPT = path.join(process.cwd(), "scripts", "review-ok.mjs");
const HEAD = "a".repeat(40);
const OLD = "b".repeat(40);

function decide(
  body: string,
  head: string,
): { ok: boolean; sha: string | null } {
  const r = spawnSync(
    "node",
    [
      "--input-type=module",
      "-e",
      `const m = await import(${JSON.stringify(SCRIPT)}); process.stdout.write(JSON.stringify({ ok: m.reviewOk(process.env.B, process.env.H), sha: m.okSha(process.env.B) }));`,
    ],
    {
      timeout: 90_000,
      killSignal: "SIGKILL",
      encoding: "utf-8",
      env: { ...process.env, B: body, H: head },
    },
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

type Entry = { filename: string; status: string; base?: string; head?: string };

function versionOnly(entries: Entry[]): boolean {
  const r = spawnSync(
    "node",
    [
      "--input-type=module",
      "-e",
      `const m = await import(${JSON.stringify(SCRIPT)}); process.stdout.write(JSON.stringify(m.versionOnlyDiff(JSON.parse(process.env.F))));`,
    ],
    {
      timeout: 90_000,
      killSignal: "SIGKILL",
      encoding: "utf-8",
      env: { ...process.env, F: JSON.stringify(entries) },
    },
  );
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout) as boolean;
}

const pkg = (version: string, extra: object = {}): string =>
  JSON.stringify(
    { name: "den", version, scripts: { test: "jest" }, ...extra },
    null,
    2,
  );
const lock = (version: string, extra: object = {}): string =>
  JSON.stringify(
    {
      name: "den",
      version,
      lockfileVersion: 3,
      packages: {
        "": { name: "den", version },
        "node_modules/x": { version: "1.0.0" },
      },
      ...extra,
    },
    null,
    2,
  );

const PKG: Entry = {
  filename: "package.json",
  status: "modified",
  base: pkg("0.4.98"),
  head: pkg("0.4.99"),
};
const LOCK: Entry = {
  filename: "package-lock.json",
  status: "modified",
  base: lock("0.4.98"),
  head: lock("0.4.99"),
};
const EXAMPLE: Entry = {
  filename: "examples/distribution/package.json",
  status: "modified",
  base: pkg("0.4.98"),
  head: pkg("0.4.99"),
};

describe("review-ok: a version-only diff", () => {
  it("passes when only the version fields change", () => {
    expect(versionOnly([PKG, LOCK, EXAMPLE])).toBe(true);
    expect(versionOnly([PKG])).toBe(true);
  });

  it("stays pending with one other changed value in an allowed file", () => {
    const extra = { ...PKG, head: pkg("0.4.99", { private: true }) };
    expect(versionOnly([extra, LOCK, EXAMPLE])).toBe(false);
  });

  it("stays pending when a version-shaped line is added to scripts or dependencies", () => {
    const script = {
      ...PKG,
      head: JSON.stringify(
        {
          ...JSON.parse(pkg("0.4.98")),
          scripts: { test: "jest", version: "x" },
        },
        null,
        2,
      ),
    };
    expect(versionOnly([script])).toBe(false);
    const dep = {
      ...PKG,
      head: pkg("0.4.98", { dependencies: { version: "1.0.0" } }),
    };
    expect(versionOnly([dep])).toBe(false);
  });

  it("stays pending for a nested version change in the lock file", () => {
    const nested = {
      ...LOCK,
      head: lock("0.4.99").replace('"version": "1.0.0"', '"version": "1.0.1"'),
    };
    expect(versionOnly([nested])).toBe(false);
  });

  it("stays pending for a file renamed or added into place", () => {
    expect(versionOnly([{ ...PKG, status: "renamed" }])).toBe(false);
    expect(versionOnly([{ ...PKG, status: "added", base: undefined }])).toBe(
      false,
    );
  });

  it("stays pending with any other file", () => {
    expect(
      versionOnly([PKG, { filename: "src/a.ts", status: "modified" }]),
    ).toBe(false);
    expect(
      versionOnly([PKG, { filename: "CHANGELOG.md", status: "modified" }]),
    ).toBe(false);
  });

  it("stays pending with no files, unreadable JSON, or no change", () => {
    expect(versionOnly([])).toBe(false);
    expect(versionOnly([{ ...PKG, head: "{" }])).toBe(false);
    expect(versionOnly([{ ...PKG, head: PKG.base }])).toBe(false);
  });
});

type Job = {
  if?: string;
  steps?: { uses?: string; with?: { ref?: string } }[];
};

function jobs(): Record<string, Job> {
  const file = path.join(
    process.cwd(),
    ".github",
    "workflows",
    "review-ok.yml",
  );
  return (
    yaml.parse(fs.readFileSync(file, "utf-8")) as { jobs: Record<string, Job> }
  ).jobs;
}

describe("review-ok workflow", () => {
  it("lets only an owner, member or collaborator comment set the status", () => {
    const cond = jobs().ok?.if ?? "";
    expect(cond).toContain("author_association");
    const list = /fromJSON\('(\[[^']*\])'\)/.exec(cond);
    expect(JSON.parse(list?.[1] ?? "[]")).toEqual([
      "OWNER",
      "MEMBER",
      "COLLABORATOR",
    ]);
    expect(cond).toContain("github.event.issue.pull_request");
  });

  it("never checks out the pull request's own code", () => {
    for (const job of Object.values(jobs()))
      for (const step of job.steps ?? [])
        if (step.uses?.startsWith("actions/checkout"))
          expect(step.with?.ref).toBe(
            "${{ github.event.repository.default_branch }}",
          );
  });
});
