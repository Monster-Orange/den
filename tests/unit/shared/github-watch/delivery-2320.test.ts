import { beforeEach, describe, expect, it } from "@jest/globals";
import { GithubWatcher } from "../../../../src/github/watch/watcher.js";
import { type GithubWatchSettings } from "../../../../src/github/watch/settings.js";
import type { Delivery } from "../../../../src/hub-link/hub-delivery.js";
import { FakeGithub } from "./fake-github.js";

const A = "acme/north";
const SHA1 = "a1".repeat(20);
const MIN = 60_000;

let t = Date.parse("2030-01-01T12:00:00Z");
const now = () => t;
let gh: FakeGithub;
let sent: Delivery[];
let logs: string[];
let mode: "ok" | "throw" | "refuse";
let settings: GithubWatchSettings;

const watcher = () =>
  new GithubWatcher({
    get: (p) => gh.get(p),
    settings: () => settings,
    relay: async (dv) => {
      if (mode === "throw") throw new Error("session not ready");
      if (mode === "refuse") return false;
      sent.push(dv);
      return true;
    },
    log: (l) => logs.push(l),
    now,
  });
const ask = (o: { pr?: number; run?: number }) => ({
  agent: "planner",
  project: "north",
  repo: A,
  allowedRepos: [A],
  ...o,
});
async function minutes(w: GithubWatcher, mins: number) {
  for (let i = 0; i < mins; i++) {
    t += MIN;
    await w.tick();
    await w.deliver();
  }
}
const run = (id: number, status: string, conclusion: string | null) =>
  gh.run(A, {
    id,
    name: "release",
    status,
    conclusion,
    head_sha: SHA1,
    check_suite_id: id + 1000,
    run_attempt: 1,
  });
const jobs = (id: number, done: boolean) => {
  gh.job(A, id, {
    id: 1,
    name: "lint",
    status: done ? "completed" : "in_progress",
    conclusion: done ? "success" : null,
  });
  gh.job(A, id, {
    id: 2,
    name: "e2e",
    status: done ? "completed" : "in_progress",
    conclusion: done ? "failure" : null,
  });
};

beforeEach(() => {
  t = Date.parse("2030-01-01T12:00:00Z");
  gh = new FakeGithub(now);
  gh.remaining = 4900;
  sent = [];
  logs = [];
  mode = "ok";
  settings = {
    intervalSeconds: 60,
    maxIntervalSeconds: 60,
    budgetFloor: 500,
    watchesMax: 50,
    staleMinutes: 60,
    maxOpenHours: 24,
    rerunLookMinutes: 5,
    retellMinutes: 15,
    retellTries: 5,
  };
});

describe("a finished run watch is kept until its finish message lands", () => {
  it("send fails: still listed undelivered, even after the keep time; a later tick delivers once", async () => {
    run(900, "in_progress", null);
    jobs(900, false);
    const w = watcher();
    await w.create(ask({ run: 900 }));
    mode = "throw";
    run(900, "completed", "failure");
    jobs(900, true);
    await minutes(w, 3);
    expect(sent).toHaveLength(0);
    let l = w.list("planner");
    expect(l).toHaveLength(1);
    expect(l[0].state).toBe("done");
    expect(l[0].delivered).toBe(false);
    t += 5 * 60 * MIN;
    await minutes(w, 1);
    l = w.list("planner");
    expect(l).toHaveLength(1);
    expect(l[0].delivered).toBe(false);
    mode = "ok";
    await minutes(w, 3);
    expect(sent).toHaveLength(1);
    expect(w.list("planner")[0].delivered).toBe(true);
  });

  it("send refused (session not ready): stays undelivered, then delivers once", async () => {
    run(901, "completed", "failure");
    jobs(901, true);
    mode = "refuse";
    const w = watcher();
    await w.create(ask({ run: 901 }));
    await minutes(w, 3);
    expect(w.list("planner")[0].delivered).toBe(false);
    mode = "ok";
    await minutes(w, 3);
    await minutes(w, 3);
    expect(sent).toHaveLength(1);
  });
});

describe("a run queued at the start that fails later", () => {
  it("delivers exactly one finish message with the failed jobs", async () => {
    run(902, "queued", null);
    const w = watcher();
    await w.create(ask({ run: 902 }));
    await minutes(w, 2);
    expect(w.list("planner")[0].state).toBe("running");
    run(902, "in_progress", null);
    jobs(902, false);
    await minutes(w, 2);
    run(902, "completed", "failure");
    jobs(902, true);
    await minutes(w, 10);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("e2e");
    expect(sent[0].text).toContain("1 failed");
  });
});

describe("one log line per watch end", () => {
  it("names the watch id and how it ended", async () => {
    run(903, "completed", "failure");
    jobs(903, true);
    mode = "throw";
    const w = watcher();
    const c = await w.create(ask({ run: 903 }));
    const id = c.ok ? c.watch.id : "";
    await minutes(w, 3);
    const undelivered = logs.filter((l) => l.includes(id));
    expect(undelivered.some((l) => l.includes("undelivered"))).toBe(true);
    mode = "ok";
    await minutes(w, 3);
    const ends = logs.filter((l) => l.includes(id) && l.includes("delivered"));
    expect(ends.filter((l) => !l.includes("undelivered"))).toHaveLength(1);
    run(904, "in_progress", null);
    const c2 = await w.create(ask({ run: 904 }));
    const id2 = c2.ok ? c2.watch.id : "";
    w.cancel("planner", id2);
    expect(
      logs.filter((l) => l.includes(id2) && l.includes("cancelled")),
    ).toHaveLength(1);
  });
});
