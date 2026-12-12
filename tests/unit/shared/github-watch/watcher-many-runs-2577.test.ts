import { beforeEach, describe, expect, it } from "@jest/globals";
import { GithubWatcher } from "../../../../src/github/watch/watcher.js";
import type { GithubWatchSettings } from "../../../../src/github/watch/settings.js";
import type { Delivery } from "../../../../src/hub-link/hub-delivery.js";
import { FakeGithub } from "./fake-github.js";

const A = "acme/north";
const SHA = "a1".repeat(20);
const PR_SHA = "b2".repeat(20);
const RUNS = [901, 902, 903, 904, 905, 906, 907, 908];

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

const ask = (o: { pr?: number; run?: number }) => ({
  agent: "planner",
  project: "north",
  repo: A,
  allowedRepos: [A],
  ...o,
});

async function rounds(w: GithubWatcher, n: number) {
  for (let i = 0; i < n; i++) {
    t = Math.max(t, w.nextAt);
    await w.tick();
    await w.deliver();
  }
}

const setRun = (id: number, status: string, conclusion: string | null) => {
  gh.run(A, {
    id,
    name: `wf-${id}`,
    status,
    conclusion,
    head_sha: SHA,
    check_suite_id: id + 1000,
    workflow_id: id,
  });
  gh.job(A, id, {
    id: id * 10,
    name: "tests",
    status: status === "completed" ? "completed" : "in_progress",
    conclusion,
  });
};

beforeEach(() => {
  t = Date.parse("2030-01-01T12:00:00Z");
  gh = new FakeGithub(now);
  sent = [];
  settings = {
    intervalSeconds: 120,
    maxIntervalSeconds: 600,
    budgetFloor: 500,
    watchesMax: 50,
    staleMinutes: 240,
    maxOpenHours: 24,
    rerunLookMinutes: 5,
    retellMinutes: 15,
    retellTries: 5,
  };
  gh.pr(A, 1, PR_SHA);
  gh.pr(A, 2, PR_SHA);
  for (const id of RUNS) setRun(id, "in_progress", null);
  gh.check(A, PR_SHA, {
    id: 1,
    name: "tests",
    status: "in_progress",
    conclusion: null,
    suite: 1,
  });
});

describe("issue 2577: a finished run is told within two rounds, however many watches share the repo", () => {
  it.each(RUNS)(
    "eight run watches and two pull request watches; run %i finishes; its notice arrives within two rounds",
    async (finishing) => {
      const w = watcher();
      for (const id of RUNS) await w.create(ask({ run: id }));
      await w.create(ask({ pr: 1 }));
      await w.create(ask({ pr: 2 }));
      await rounds(w, 12);
      expect(sent).toHaveLength(0);
      setRun(finishing, "completed", "success");
      await rounds(w, 2);
      const mine = w.list("planner").find((x) => x.run === finishing);
      expect(mine?.state).toBe("done");
      expect(mine?.delivered).toBe(true);
      expect(sent).toHaveLength(1);
    },
  );

  it("a run seen completed has its jobs read in the same round", async () => {
    const w = watcher();
    await w.create(ask({ run: 901 }));
    await rounds(w, 3);
    setRun(901, "completed", "success");
    await rounds(w, 1);
    expect(sent).toHaveLength(1);
  });

  it("one round makes at most a few calls per repo", async () => {
    const w = watcher();
    for (const id of RUNS) await w.create(ask({ run: id }));
    await rounds(w, 3);
    const before = gh.calls.length;
    await rounds(w, 1);
    expect(gh.calls.length - before).toBeLessThanOrEqual(6);
  });

  it("thirty run watches: one finishes and is told within two rounds, with few calls per round", async () => {
    const many = Array.from({ length: 30 }, (_, i) => 1000 + i);
    for (const id of many) setRun(id, "in_progress", null);
    const w = watcher();
    for (const id of many) await w.create(ask({ run: id }));
    await w.create(ask({ pr: 1 }));
    await rounds(w, 12);
    setRun(1029, "completed", "success");
    const before = gh.calls.length;
    await rounds(w, 2);
    const mine = w.list("planner").find((x) => x.run === 1029);
    expect(mine?.state).toBe("done");
    expect(mine?.delivered).toBe(true);
    expect(gh.calls.length - before).toBeLessThanOrEqual(2 * 8);
  });
});
