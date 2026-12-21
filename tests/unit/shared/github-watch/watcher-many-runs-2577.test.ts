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

  it("two repos, twelve run watches each, all finishing: every one is told within two rounds, within a call ceiling", async () => {
    const B = "acme/south";
    const mk = (_repo: string, base: number) =>
      Array.from({ length: 12 }, (_, i) => base + i);
    const idsA = mk(A, 1100);
    const idsB = mk(B, 2100);
    const put = (repo: string, id: number, done: boolean) => {
      gh.run(repo, {
        id,
        name: `wf-${id}`,
        status: done ? "completed" : "in_progress",
        conclusion: done ? "success" : null,
        head_sha: SHA,
        check_suite_id: id + 1000,
        workflow_id: id,
      });
      gh.job(repo, id, {
        id: id * 10,
        name: "tests",
        status: done ? "completed" : "in_progress",
        conclusion: done ? "success" : null,
      });
    };
    for (const id of idsA) put(A, id, false);
    for (const id of idsB) put(B, id, false);
    const w = watcher();
    const askB = (run: number) => ({
      ...ask({ run }),
      repo: B,
      allowedRepos: [A, B],
    });
    for (const id of idsA)
      await w.create({ ...ask({ run: id }), allowedRepos: [A, B] });
    for (const id of idsB) await w.create(askB(id));
    await rounds(w, 12);
    for (const id of idsA) put(A, id, true);
    for (const id of idsB) put(B, id, true);
    const before = gh.calls.length;
    await rounds(w, 2);
    const l = w.list("planner");
    expect(l.filter((x) => x.state === "done" && x.delivered)).toHaveLength(24);
    expect(gh.calls.length - before).toBeLessThanOrEqual(2 * 2 * 12);
  });

  it("a run still queued past thirty minutes beside a pull request watch on the same head stays open, then is told its real result", async () => {
    setRun(950, "queued", null);
    gh.pr(A, 7, SHA);
    gh.check(A, SHA, {
      id: 77,
      name: "other",
      status: "in_progress",
      conclusion: null,
      suite: 5,
    });
    const w = watcher();
    await w.create(ask({ run: 950 }));
    await w.create(ask({ pr: 7 }));
    await rounds(w, 14);
    const open = w.list("planner").find((x) => x.run === 950);
    expect(open?.state).not.toBe("done");
    expect(sent.filter((d) => (d.text ?? "").includes("run 950"))).toHaveLength(
      0,
    );
    setRun(950, "completed", "failure");
    await rounds(w, 3);
    const end = w.list("planner").find((x) => x.run === 950);
    expect(end?.state).toBe("done");
    expect(end?.failed?.length).toBeGreaterThan(0);
  });

  const put = (repo: string, id: number, done: boolean) => {
    gh.run(repo, {
      id,
      name: `wf-${id}`,
      status: done ? "completed" : "in_progress",
      conclusion: done ? "success" : null,
      head_sha: SHA,
      check_suite_id: id + 1000,
      workflow_id: id,
    });
    gh.job(repo, id, {
      id: id * 10,
      name: "tests",
      status: done ? "completed" : "in_progress",
      conclusion: done ? "success" : null,
    });
  };

  it("a second repo's runs are told within two rounds while the first repo's runs are still open", async () => {
    const B = "acme/south";
    const idsA = Array.from({ length: 12 }, (_, i) => 1300 + i);
    const idsB = Array.from({ length: 12 }, (_, i) => 2300 + i);
    for (const id of idsA) put(A, id, false);
    for (const id of idsB) put(B, id, false);
    const w = watcher();
    const allowedRepos = [A, B];
    for (const id of idsA)
      await w.create({ ...ask({ run: id }), allowedRepos });
    for (const id of idsB)
      await w.create({ ...ask({ run: id }), repo: B, allowedRepos });
    await rounds(w, 12);
    for (const id of idsB) put(B, id, true);
    await rounds(w, 2);
    const done = w.list("planner").filter((x) => x.state === "done");
    expect(done.map((x) => x.run).sort()).toEqual(idsB);
  });

  it("thirty runs finishing at once: one round's calls are capped, and all are told in the rounds after", async () => {
    const many = Array.from({ length: 30 }, (_, i) => 1500 + i);
    for (const id of many) put(A, id, false);
    const w = watcher();
    for (const id of many) await w.create(ask({ run: id }));
    await rounds(w, 12);
    for (const id of many) put(A, id, true);
    for (let i = 0; i < 6; i++) {
      const before = gh.calls.length;
      await rounds(w, 1);
      expect(gh.calls.length - before).toBeLessThanOrEqual(14);
    }
    const l = w.list("planner");
    expect(l.filter((x) => x.state === "done" && x.delivered)).toHaveLength(30);
  });

  const single = /\/actions\/runs\/\d+$/;
  const list = /\/actions\/runs\?/;
  const roundCalls = async (w: GithubWatcher) => {
    const before = gh.calls.length;
    await rounds(w, 1);
    return gh.calls.slice(before);
  };

  it("ten unresolved run watches: one round makes its first look and four more", async () => {
    const ids = [...RUNS, 909, 910];
    for (const id of ids) setRun(id, "in_progress", null);
    const w = watcher();
    for (const id of ids) {
      gh.next.push({ status: 500 });
      await w.create(ask({ run: id }));
    }
    expect(w.list("planner")).toHaveLength(10);
    const calls = await roundCalls(w);
    expect(calls.filter((c) => single.test(c))).toHaveLength(5);
  });

  it("the run list answers for the other runs, so no more single looks", async () => {
    const w = watcher();
    for (const id of RUNS.slice(0, 6)) await w.create(ask({ run: id }));
    setRun(906, "completed", "success");
    const calls = await roundCalls(w);
    expect(calls.filter((c) => list.test(c))).toHaveLength(1);
    expect(calls.filter((c) => single.test(c))).toHaveLength(1);
    expect(w.list("planner").find((x) => x.run === 906)?.state).toBe("done");
  });

  it("a finished run's jobs are a round's first call, ahead of an older watch", async () => {
    const w = watcher();
    await w.create(ask({ run: 901 }));
    setRun(902, "completed", "success");
    await w.create(ask({ run: 902 }));
    const calls = await roundCalls(w);
    expect(calls[0]).toContain("/actions/runs/902/jobs");
  });

  it("no further call in a round once the budget drops under the floor", async () => {
    const w = watcher();
    for (const id of RUNS) await w.create(ask({ run: id }));
    gh.remaining = settings.budgetFloor;
    const calls = await roundCalls(w);
    expect(calls).toHaveLength(1);
  });
});
