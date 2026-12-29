import { beforeEach, describe, expect, it } from "@jest/globals";
import { GithubWatcher } from "../../../../src/github/watch/watcher.js";
import { githubWatchSettings } from "../../../../src/github/watch/settings.js";
import type { GithubWatchSettings } from "../../../../src/github/watch/settings.js";
import type { Delivery } from "../../../../src/hub-link/hub-delivery.js";
import { FakeGithub } from "./fake-github.js";

const A = "acme/north";
const SHA = "a1".repeat(20);

let t = Date.parse("2030-01-01T12:00:00Z");
const now = () => t;
let gh: FakeGithub;
let sent: Delivery[];
let settings: GithubWatchSettings;

const watcher = () =>
  new GithubWatcher({
    get: gh.get,
    settings: () => settings,
    relay: async (dv) => {
      sent.push(dv);
      return true;
    },
    now,
  });

async function rounds(w: GithubWatcher, n: number) {
  for (let i = 0; i < n; i++) {
    t = Math.max(t, w.nextAt);
    await w.tick();
    await w.deliver();
  }
}

const words = (text: string) => text.split(/[^\w.-]+/);

const wfRun = (
  id: number,
  wf: number,
  conclusion: string,
  created: string,
  name = `wf-${wf}`,
) =>
  gh.run(A, {
    id,
    name,
    status: "completed",
    conclusion,
    head_sha: SHA,
    check_suite_id: id,
    workflow_id: wf,
    event: "pull_request",
    created_at: created,
  });

const check = (id: number, name: string, suite: number) =>
  gh.check(A, SHA, {
    id,
    name,
    status: "completed",
    conclusion: "success",
    suite,
  });

beforeEach(() => {
  t = Date.parse("2030-01-01T12:00:00Z");
  gh = new FakeGithub(now);
  sent = [];
  settings = { ...githubWatchSettings({}), intervalSeconds: 60 };
  gh.pr(A, 7, SHA);
});

async function told() {
  const w = watcher();
  const r = await w.create({
    agent: "planner",
    project: "north",
    repo: A,
    pr: 7,
    allowedRepos: [A],
  });
  if (!r.ok) throw new Error("not created");
  await rounds(w, 6);
  expect(sent).toHaveLength(1);
  return sent[0]!.text ?? "";
}

describe("issue 3462: a pull request whose newest run ended cancelled is never 'All passed'", () => {
  it("every job passed but the run is cancelled: the notice names the run and its conclusion", async () => {
    check(11, "lint", 61);
    check(12, "tests", 61);
    wfRun(61, 70, "cancelled", "2030-01-01T11:00:00Z", "ci-main");
    const text = await told();
    const w = words(text);
    expect(w).toEqual(expect.arrayContaining(["2", "passed", "cancelled"]));
    expect(w).toContain("ci-main");
    expect(w).toContain("61");
    expect(w).not.toContain("All");
  });

  it("a run that failed with every job reported success is not 'All passed' either", async () => {
    check(21, "lint", 62);
    wfRun(62, 71, "failure", "2030-01-01T11:00:00Z", "ci-main");
    const text = await told();
    expect(words(text)).toContain("failure");
    expect(words(text)).not.toContain("All");
  });

  it("an older run of the same workflow cancelled by a newer one on the same head is left out", async () => {
    check(31, "lint", 63);
    check(32, "lint", 64);
    wfRun(63, 72, "cancelled", "2030-01-01T11:00:00Z");
    wfRun(64, 72, "success", "2030-01-01T11:30:00Z");
    const text = await told();
    expect(words(text)).toContain("All");
    expect(words(text)).not.toContain("cancelled");
  });

  it("all runs successful still says all passed", async () => {
    check(41, "lint", 65);
    wfRun(65, 73, "success", "2030-01-01T11:00:00Z");
    const text = await told();
    expect(words(text)).toContain("All");
  });
});
