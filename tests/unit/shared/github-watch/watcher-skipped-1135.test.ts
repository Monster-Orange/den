import { beforeEach, describe, expect, it } from "@jest/globals";
import { GithubWatcher } from "../../../../src/github/watch/watcher.js";
import type { GithubWatchSettings } from "../../../../src/github/watch/settings.js";
import type { Delivery } from "../../../../src/hub-link/hub-delivery.js";
import { FakeGithub } from "./fake-github.js";

const A = "acme/north";
const HEADS = [1, 2, 3, 4].map((n) => `${n}${n}`.repeat(20));

const TOLD_WITHIN = 8;

let t = Date.parse("2030-01-01T12:00:00Z");
const now = () => t;
let gh: FakeGithub;
let sent: Delivery[];
let settings: GithubWatchSettings;

let broken: string | undefined;
const watcher = () =>
  new GithubWatcher({
    get: async (path) =>
      broken && path.includes(`/commits/${broken}/`)
        ? { status: 502, headers: gh.headers(), body: {} }
        : gh.get(path),
    settings: () => settings,
    relay: async (dv) => {
      sent.push(dv);
      return true;
    },
    now,
  });

const ask = (pr: number) => ({
  agent: "planner",
  project: "north",
  repo: A,
  allowedRepos: [A],
  pr,
});

async function rounds(w: GithubWatcher, n: number) {
  for (let i = 0; i < n; i++) {
    t = Math.max(t, w.nextAt);
    await w.tick();
    await w.deliver();
  }
}

function finished(pr: number, head: string, skipped: number) {
  gh.pr(A, pr, head);
  gh.run(A, {
    id: 100 + pr,
    name: "ci",
    status: "completed",
    conclusion: "success",
    head_sha: head,
    check_suite_id: 1000 + pr,
    workflow_id: pr,
    event: "pull_request",
    pull_requests: [{ number: pr }],
  });
  for (let k = 0; k < 2; k++)
    gh.check(A, head, {
      id: pr * 100 + k,
      name: `pass-${k}`,
      status: "completed",
      conclusion: "success",
      suite: 1000 + pr,
    });
  for (let k = 0; k < skipped; k++)
    gh.check(A, head, {
      id: pr * 100 + 50 + k,
      name: `skip-${k}`,
      status: "completed",
      conclusion: "skipped",
      suite: 1000 + pr,
    });
}

beforeEach(() => {
  t = Date.parse("2030-01-01T12:00:00Z");
  broken = undefined;
  gh = new FakeGithub(now);
  sent = [];
  settings = {
    intervalSeconds: 60,
    maxIntervalSeconds: 300,
    budgetFloor: 500,
    watchesMax: 100,
    staleMinutes: 60,
    maxOpenHours: 24,
    rerunLookMinutes: 5,
    retellMinutes: 15,
    retellTries: 5,
  };
});

describe("issue 1135: a pull request whose checks finished with some skipped is told", () => {
  it("one watch: 2 passed and 8 skipped is delivered", async () => {
    const w = watcher();
    finished(1, HEADS[0], 8);
    await w.create(ask(1));
    await rounds(w, 8);
    const one = w.list("planner")[0];
    expect([one.state, one.checks]).toEqual([
      "done",
      { pass: 2, fail: 0, skip: 8, pending: 0 },
    ]);
    expect(sent).toHaveLength(1);
  });

  it("four watches on four heads of one repo: every one is told within a few rounds", async () => {
    const w = watcher();
    for (const [i, h] of HEADS.entries()) {
      finished(i + 1, h, 7);
      await w.create(ask(i + 1));
    }
    await rounds(w, 16);
    expect(w.list("planner").map((x) => x.state)).toEqual([
      "done",
      "done",
      "done",
      "done",
    ]);
    expect(sent).toHaveLength(4);
  });

  it("a crowded repo: finished pull requests among running ones and run watches are all told", async () => {
    const w = watcher();
    const busy = Array.from({ length: 30 }, (_, k) => 11 + k);
    for (const n of busy) {
      const h = `${n}`.repeat(20).slice(0, 40);
      gh.pr(A, n, h);
      gh.run(A, {
        id: 300 + n,
        name: "ci",
        status: "in_progress",
        conclusion: null,
        head_sha: h,
        check_suite_id: 3000 + n,
        workflow_id: n,
        event: "pull_request",
        pull_requests: [{ number: n }],
      });
      gh.check(A, h, {
        id: 900 + n,
        name: "tests",
        status: "in_progress",
        conclusion: null,
        suite: 3000 + n,
      });
      await w.create(ask(n));
    }
    for (let id = 201; id <= 208; id++) {
      gh.run(A, {
        id,
        name: `wf-${id}`,
        status: "in_progress",
        conclusion: null,
        head_sha: "f".repeat(40),
        check_suite_id: id + 1000,
        workflow_id: id,
      });
      gh.job(A, id, {
        id: id * 10,
        name: "tests",
        status: "in_progress",
        conclusion: null,
      });
      await w.create({ ...ask(0), pr: undefined, run: id });
    }
    for (const [i, h] of HEADS.entries()) {
      finished(i + 1, h, 7);
      await w.create(ask(i + 1));
    }
    const ids = w
      .list("planner")
      .filter((x) => (x.pr ?? 99) <= 4)
      .map((x) => x.id);
    const at: Record<string, number> = {};
    for (let r = 1; r <= TOLD_WITHIN; r++) {
      await rounds(w, 1);
      for (const id of ids)
        if (
          at[id] === undefined &&
          sent.some((d) => d.id.includes(`github-watch-${id}`))
        )
          at[id] = r;
    }
    expect(ids.map((id) => at[id] !== undefined)).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });
});

describe("issue 1135: a head whose checks read keeps failing does not hold back the others", () => {
  it("one head answers 502 every time; the other three are still told", async () => {
    const w = watcher();
    broken = HEADS[0];
    for (const [i, h] of HEADS.entries()) {
      finished(i + 1, h, 7);
      await w.create(ask(i + 1));
    }
    await rounds(w, TOLD_WITHIN);
    expect(
      w
        .list("planner")
        .filter((x) => (x.pr ?? 0) > 1)
        .map((x) => x.state),
    ).toEqual(["done", "done", "done"]);
  });
});
