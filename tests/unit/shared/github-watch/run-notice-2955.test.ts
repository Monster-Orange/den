import { beforeEach, describe, expect, it } from "@jest/globals";
import { GithubWatcher } from "../../../../src/github/watch/watcher.js";
import {
  githubWatchSettings,
  type GithubWatchSettings,
} from "../../../../src/github/watch/settings.js";
import type { Delivery } from "../../../../src/hub-link/hub-delivery.js";
import { FakeGithub } from "./fake-github.js";

const A = "acme/north";
const SHA = "2c2146d" + "0".repeat(33);
const MIN = 60_000;

let t = Date.parse("2030-01-01T12:00:00Z");
const now = () => t;
let gh: FakeGithub;
let sent: Delivery[];
let settings: GithubWatchSettings;

const watcher = () =>
  new GithubWatcher({
    get: (p) => gh.get(p),
    settings: () => settings,
    relay: async (dv) => {
      sent.push(dv);
      return true;
    },
    now,
  });

async function minutes(w: GithubWatcher, mins: number) {
  for (let i = 0; i < mins; i++) {
    t += MIN;
    await w.tick();
    await w.deliver();
  }
}

const words = (text: string) => text.split(/[^\w.]+/);

async function finished(
  conclusion: string,
  jobs: { pass: number; skip: number; fail?: number },
  attempt = 1,
  title = "Release 0.4.117",
  branch = "main",
  failName?: string,
) {
  gh.run(A, {
    id: 4100,
    name: "release",
    status: "completed",
    conclusion,
    head_sha: SHA,
    head_branch: branch,
    display_title: title,
    check_suite_id: 5100,
    run_attempt: attempt,
    event: "workflow_dispatch",
  });
  let id = 1;
  const add = (n: number, c: string) => {
    for (let i = 0; i < n; i++)
      gh.job(A, 4100, {
        id: id++,
        name: c === "failure" && failName ? failName : `job-${id}`,
        status: "completed",
        conclusion: c,
        attempt,
      });
  };
  add(jobs.pass, "success");
  add(jobs.skip, "skipped");
  add(jobs.fail ?? 0, "failure");
  const w = watcher();
  const r = await w.create({
    agent: "planner",
    project: "north",
    repo: A,
    run: 4100,
    allowedRepos: [A],
  });
  expect(r.ok).toBe(true);
  await minutes(w, 3);
  expect(sent).toHaveLength(1);
  return sent[0].text ?? "";
}

beforeEach(() => {
  t = Date.parse("2030-01-01T12:00:00Z");
  gh = new FakeGithub(now);
  sent = [];
  settings = { ...githubWatchSettings({}), intervalSeconds: 60 };
});

describe("issue 2955: a run that did not succeed is never 'All passed'", () => {
  it("a cancelled run, attempt 1, 36 jobs passed and 1 skipped, names its conclusion", async () => {
    const text = await finished("cancelled", { pass: 36, skip: 1 });
    const w = words(text);
    expect(w).toEqual(expect.arrayContaining(["36", "1", "cancelled"]));
    expect(w).not.toContain("All");
  });

  it.each([
    "failure",
    "timed_out",
    "action_required",
    "stale",
    "startup_failure",
  ])("a %s run with no failed job names it", async (c) => {
    const text = await finished(c, { pass: 3, skip: 0 });
    expect(words(text)).toContain(c);
    expect(words(text)).not.toContain("All");
  });

  it("a successful run still says all passed", async () => {
    const text = await finished("success", { pass: 3, skip: 1 });
    expect(words(text)).toContain("All");
  });
});

describe("issue 2955: a run notice says where the run was dispatched", () => {
  it("names the run id, its title, the branch and the short sha", async () => {
    const text = await finished("success", { pass: 2, skip: 0 });
    expect(words(text)).toEqual(
      expect.arrayContaining(["4100", "Release", "0.4.117", "main", "2c2146d"]),
    );
    expect(words(text)).not.toContain("head");
  });
});

describe("issue 2955: a title or branch anyone can write is never typed raw", () => {
  const evil = "ok\u001b[201~\u001b[Zrm";
  const unsafe = (t: string): boolean =>
    [...t].some((c) => {
      const n = c.codePointAt(0) ?? 0;
      return n < 32 || (n >= 127 && n <= 159) || (n >= 0x202a && n <= 0x202e);
    });

  it("a run title with paste and key escapes gives a notice with no control character", async () => {
    const text = await finished("success", { pass: 1, skip: 0 }, 1, evil);
    expect(unsafe(text)).toBe(false);
    expect(words(text)).toEqual(expect.arrayContaining(["ok", "Zrm"]));
  });

  it("a branch with escapes and a bidi override gives a clean notice", async () => {
    const text = await finished(
      "success",
      { pass: 1, skip: 0 },
      1,
      "t",
      "b\u001b[201~\u202ex",
    );
    expect(unsafe(text)).toBe(false);
  });

  it("a failed job whose name carries escapes and a bidi override gives a clean notice", async () => {
    const text = await finished(
      "failure",
      { pass: 1, skip: 0, fail: 1 },
      1,
      "t",
      "main",
      "build\u001b[201~\u001b[Z\u202ex",
    );
    expect(text).toContain("build");
    expect(unsafe(text)).toBe(false);
  });

  it("a very long branch is cut", async () => {
    const text = await finished(
      "success",
      { pass: 1, skip: 0 },
      1,
      "t",
      "b".repeat(5000),
    );
    expect(text.length).toBeLessThan(600);
  });

  it("a very long title is cut", async () => {
    const text = await finished(
      "success",
      { pass: 1, skip: 0 },
      1,
      "x".repeat(5000),
    );
    expect(text.length).toBeLessThan(600);
  });
});
