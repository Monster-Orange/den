import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawn } from "child_process";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as path from "path";
import * as yaml from "yaml";
import { tempDirs } from "../../temp-dirs";

const ROOT = path.join(__dirname, "../../..");
const FIXTURE = "tests/fixtures/quarantine/flaky.fixture.ts";
const FLAKY = "quarantine fixture the flaky one";
const tmp = tempDirs();
const today = new Date().toISOString().slice(0, 10);

type Step = {
  run?: string;
  if?: string;
  env?: Record<string, string>;
  "continue-on-error"?: unknown;
};
type Job = {
  needs?: string | string[];
  if?: string;
  permissions?: Record<string, string>;
  outputs?: Record<string, string>;
  steps: Step[];
};
type Workflow = {
  on: { workflow_call?: { outputs?: Record<string, { value: string }> } };
  jobs: Record<string, Job>;
};
const wf = (f: string) =>
  yaml.parse(
    fs.readFileSync(path.join(ROOT, ".github", "workflows", f), "utf-8"),
  ) as Workflow;

type Entry = {
  file: string;
  test: string;
  issue: number;
  added: string;
  guards?: string;
  items?: number[];
};
const entry = (e: Partial<Entry>): Entry => ({
  file: FIXTURE,
  test: FLAKY,
  issue: 1992,
  added: today,
  guards: "none",
  ...e,
});

const OPEN = new Set([1992, 2224, 2301]);
const TAG_ITEMS = 7002;
let api = "";
let server: http.Server;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = req.url ?? "";
    const send = (code: number, body: unknown) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const issue = /\/repos\/o\/r\/issues\/(\d+)$/.exec(url);
    if (issue) {
      const n = Number(issue[1]);
      if (n === 404) return send(404, {});
      if (n === 555) return send(200, { state: "open", pull_request: {} });
      return send(200, { state: OPEN.has(n) ? "open" : "closed" });
    }
    if (url.endsWith("/git/ref/tags/v9.9.9-dev.1"))
      return send(200, { object: { type: "tag", sha: "abc" } });
    if (url.endsWith("/git/tags/abc"))
      return send(200, {
        message: `v9.9.9-dev.1\n\nitems: ${TAG_ITEMS}\n\nthe train`,
      });
    return send(404, {});
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
});

const sh = (args: string[], cwd: string, env: NodeJS.ProcessEnv) =>
  new Promise<{ code: number | null; out: string }>((resolve) => {
    const child = spawn(process.execPath, args, { cwd, env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });

const cleanEnv = (): NodeJS.ProcessEnv => {
  const env = { ...process.env };
  for (const k of Object.keys(env))
    if (/^(DEN_TEST_|DEN_QUARANTINE_|JEST_WORKER_ID|GITHUB_|GH_)/.test(k))
      delete env[k];
  return env;
};

const outputs = (file: string): Record<string, string> => {
  const out: Record<string, string> = {};
  const lines = fs.readFileSync(file, "utf-8").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const multi = /^([\w-]+)<<(.+)$/.exec(lines[i]);
    if (multi) {
      const end = lines.indexOf(multi[2], i + 1);
      out[multi[1]] = lines.slice(i + 1, end).join("\n");
      i = end;
      continue;
    }
    const one = /^([\w-]+)=(.*)$/s.exec(lines[i]);
    if (one) out[one[1]] = one[2];
  }
  return out;
};

type Held = { file: string; test: string; issue: number; code?: string };

async function quarantineStep(entries: Entry[], changelog = "") {
  const dir = tmp("den-relq-");
  const list = path.join(dir, "quarantine.json");
  fs.writeFileSync(list, JSON.stringify({ max_age_days: 14, entries }));
  fs.writeFileSync(
    path.join(dir, "CHANGELOG.md"),
    `# Changelog\n\n## [9.9.9] - unreleased\n\n${changelog}\n## [9.9.8] - 2026-01-01\n\n### Fixed\n\n- old (issue 1992)\n`,
  );
  const out = path.join(dir, "output");
  fs.writeFileSync(out, "");
  const r = await sh(
    [path.join(ROOT, "scripts", "release-quarantine.mjs")],
    dir,
    {
      ...cleanEnv(),
      DEN_TEST_QUARANTINE_FILE: list,
      DEN_VERSION: "9.9.9",
      GITHUB_REF_NAME: "v9.9.9-dev.1",
      GITHUB_REPOSITORY: "o/r",
      GITHUB_API_URL: api,
      GITHUB_OUTPUT: out,
      GH_TOKEN: "x",
    },
  );
  const o = outputs(out);
  return {
    code: r.code,
    log: r.out,
    list: o.list,
    known: o.known ?? "",
    apart: (JSON.parse(o.list ?? '{"entries":[]}') as { entries: Held[] })
      .entries,
    blocking: JSON.parse(o.blocking ?? "[]") as Held[],
  };
}

async function releaseGateRun(entries: Entry[]) {
  const dir = tmp("den-relgate-");
  const list = path.join(dir, "quarantine.json");
  const jobs = wf("release-gates.yml").jobs;
  if (jobs.quarantine) {
    const plan = await quarantineStep(entries);
    expect(plan.code).toBe(0);
    fs.writeFileSync(list, plan.list);
  }
  const step = jobs.tests.steps.find(
    (s) =>
      /^npm test -- --shard=/.test(s.run ?? "") &&
      s.env?.DEN_TEST_DOCKER === "skip",
  ) as Step;
  const env = cleanEnv();
  for (const [k, v] of Object.entries(step.env ?? {}))
    if (k !== "DEN_TEST_DOCKER") env[k] = v.replace("${{ runner.temp }}", dir);
  env.DEN_QUARANTINE_FIXTURE_FAIL = "1";
  return sh(
    [
      path.join(ROOT, "node_modules", "jest", "bin", "jest.js"),
      "--forceExit",
      "--ci",
      "--maxWorkers=1",
      "--testMatch",
      "**/tests/fixtures/quarantine/*.fixture.ts",
    ],
    ROOT,
    env,
  );
}

describe("a release gate run with one failing quarantined case", () => {
  it("does not fail on it while its issue is open and it is in date", async () => {
    const r = await releaseGateRun([entry({})]);
    expect(r.code).toBe(0);
  }, 150_000);

  it.each(["security", "approval"])(
    "still fails when the entry guards %s",
    async (guards) => {
      const r = await releaseGateRun([entry({ guards })]);
      expect(r.code).toBe(1);
    },
    150_000,
  );
});

describe("which entries keep blocking a release", () => {
  const named = (test: string, more: Partial<Entry> = {}) =>
    entry({ test, ...more });
  it("each reason has its code; the rest run apart", async () => {
    const r = await quarantineStep(
      [
        named("in date, open"),
        named("security", { guards: "security" }),
        named("approval", { guards: "approval" }),
        named("unmarked", { guards: undefined }),
        named("stale", { added: "2020-01-01" }),
        named("undated", { added: "soon" }),
        named("closed", { issue: 397 }),
        named("unreadable", { issue: 404 }),
        named("a pull request", { issue: 555 }),
        named("issue 7001: in the changelog"),
        named("from the file name", {
          file: "tests/unit/server/x-7001.browser.test.ts",
        }),
        named("lists it", { items: [7001] }),
        named("in the tag's items (issue 7002)"),
        named("owner fixed here", { issue: 2224 }),
        named("only a known issue here (issue 7003)"),
      ],
      "### Fixed\n\n- one thing (issue 7001)\n- another (Refs #2224)\n\n### Known issues\n\n- still red (issue 7003)\n",
    );
    expect(r.code).toBe(0);
    expect(Object.fromEntries(r.blocking.map((e) => [e.test, e.code]))).toEqual(
      {
        security: "guards",
        approval: "guards",
        unmarked: "unmarked",
        stale: "stale",
        undated: "stale",
        closed: "issue-not-open",
        unreadable: "issue-not-open",
        "a pull request": "issue-not-open",
        "issue 7001: in the changelog": "release-item",
        "from the file name": "release-item",
        "lists it": "release-item",
        "in the tag's items (issue 7002)": "release-item",
        "owner fixed here": "release-item",
      },
    );
    expect(r.apart.map((e) => e.test)).toEqual([
      "in date, open",
      "only a known issue here (issue 7003)",
    ]);
  }, 60_000);

  it("the release's Known issues name each test let through, with its issue, and no other", async () => {
    const r = await quarantineStep([
      named("let through"),
      named("held back", { guards: "security", issue: 2301 }),
    ]);
    expect(r.known).toContain("## Known issues");
    expect(r.known).toContain("let through");
    expect(r.known).toContain("#1992");
    expect(r.known).not.toContain("held back");
    expect(r.known).not.toContain("#2301");
  }, 60_000);

  it("nothing let through: no Known issues text", async () => {
    const r = await quarantineStep([]);
    expect(r.known).toBe("");
    expect(r.apart).toEqual([]);
  }, 60_000);
});

describe("the list says what each test guards", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
  const q = require("../../quarantine.cjs") as {
    loadQuarantine(env?: NodeJS.ProcessEnv): { entries: Entry[] };
    quarantineProblems(
      doc: { entries: unknown[] },
      today?: Date,
      env?: NodeJS.ProcessEnv,
    ): string[];
  };
  const full = (guards?: string) => ({
    ...entry({ guards }),
    evidence: { failed_run: 1, passed_run: 2, sha: "a" },
  });
  it("an entry without guards, or with another word, is a problem", () => {
    for (const bad of [undefined, "auth"])
      expect(
        q.quarantineProblems({ entries: [full(bad)] }, new Date(), {}),
      ).toHaveLength(1);
    for (const ok of ["security", "approval", "none"])
      expect(
        q.quarantineProblems({ entries: [full(ok)] }, new Date(), {}),
      ).toEqual([]);
  });
  it("the approval and read-only cases on the list today are marked", () => {
    const guards = (issue: number) =>
      q
        .loadQuarantine({})
        .entries.filter((e) => e.issue === issue)
        .map((e) => e.guards);
    expect(guards(2224)).toEqual(["approval"]);
    expect(new Set(guards(2301))).toEqual(new Set(["security"]));
  });
});

describe("release.yml and the dry run share the rule", () => {
  const gates = wf("release-gates.yml");
  const needs = (j: Job) => [j.needs ?? []].flat();

  it("the blocking steps leave the honoured list out, and its own step can't block", () => {
    const blocking = gates.jobs.tests.steps.filter((s) =>
      /^npm test /.test(s.run ?? ""),
    );
    expect(blocking.map((s) => s.env?.DEN_TEST_QUARANTINE)).toEqual([
      "exclude",
      "exclude",
    ]);
    const apart = gates.jobs.tests.steps.filter(
      (s) => s.env?.DEN_TEST_QUARANTINE === "only",
    );
    expect(apart).toHaveLength(1);
    expect(apart[0]["continue-on-error"]).toBe(true);
    for (const s of [...blocking, ...apart])
      expect(s.env?.DEN_TEST_QUARANTINE_FILE).toBe(
        "${{ runner.temp }}/quarantine.json",
      );
  });

  it("a failed quarantine job stops the tarball (its skipped tests are not a pass)", () => {
    expect(needs(gates.jobs.tests)).toContain("quarantine");
    expect(needs(gates.jobs.pack)).toContain("quarantine");
    expect(gates.jobs.pack.if).toContain(
      "needs.quarantine.result == 'success'",
    );
    expect(gates.jobs.quarantine.if).toBeUndefined();
  });

  it("each caller grants reading the owning issues", () => {
    expect(gates.jobs.quarantine.permissions?.issues).toBe("read");
    for (const f of ["release.yml", "release-dry-run.yml"])
      expect([f, wf(f).jobs.gates.permissions]).toEqual([
        f,
        { contents: "read", issues: "read" },
      ]);
  });

  it("the GitHub release's notes carry the generated Known issues", () => {
    expect(gates.on.workflow_call?.outputs?.["known-issues"].value).toBe(
      "${{ jobs.quarantine.outputs.known }}",
    );
    const step = wf("release.yml").jobs["github-release"].steps.find((s) =>
      /gh release create/.test(s.run ?? ""),
    );
    expect(step?.env?.KNOWN).toBe("${{ needs.gates.outputs.known-issues }}");
    expect(step?.run).toContain("--notes-file");
  });
});
