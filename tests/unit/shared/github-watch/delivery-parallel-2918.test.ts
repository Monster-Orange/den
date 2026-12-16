import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { GithubWatcher } from "../../../../src/github/watch/watcher.js";
import { startWatchPump } from "../../../../src/github/watch/pump.js";
import { type GithubWatchSettings } from "../../../../src/github/watch/settings.js";
import type { Delivery } from "../../../../src/hub-link/hub-delivery.js";
import { FakeGithub } from "./fake-github.js";

const A = "acme/north";
const SHA1 = "a1".repeat(20);
const MIN = 60_000;

let t = Date.parse("2030-01-01T12:00:00Z");
const now = () => t;
let gh: FakeGithub;
let settings: GithubWatchSettings;
let started: Delivery[];
let finished: Delivery[];
let open: Map<string, () => void>;
let slow: Set<string>;
let answer: boolean;
let peak: Map<string, number>;
let live: Map<string, number>;

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const watcher = () =>
  new GithubWatcher({
    get: (p) => gh.get(p),
    settings: () => settings,
    relay: (dv) => {
      started.push(dv);
      live.set(dv.agent, (live.get(dv.agent) ?? 0) + 1);
      peak.set(
        dv.agent,
        Math.max(peak.get(dv.agent) ?? 0, live.get(dv.agent)!),
      );
      const done = () => {
        live.set(dv.agent, live.get(dv.agent)! - 1);
        finished.push(dv);
        return answer;
      };
      if (!slow.has(dv.agent)) return Promise.resolve(done());
      return new Promise<boolean>((ok) => {
        open.set(dv.id, () => {
          open.delete(dv.id);
          ok(done());
        });
      });
    },
    now,
  });

const ask = (agent: string, run: number) => ({
  agent,
  project: "north",
  repo: A,
  allowedRepos: [A],
  run,
});

const finishedRun = (id: number) => {
  gh.run(A, {
    id,
    name: "ci",
    status: "completed",
    conclusion: "success",
    head_sha: SHA1,
    check_suite_id: id + 1000,
    run_attempt: 1,
  });
  gh.job(A, id, {
    id: id * 10,
    name: "lint",
    status: "completed",
    conclusion: "success",
  });
};

async function watching(w: GithubWatcher, who: [string, number][]) {
  for (const [agent, id] of who) {
    finishedRun(id);
    expect((await w.create(ask(agent, id))).ok).toBe(true);
  }
  t += MIN;
  await w.tick();
  expect(w.watches.every((x) => x.phase === "done")).toBe(true);
}

beforeEach(() => {
  t = Date.parse("2030-01-01T12:00:00Z");
  gh = new FakeGithub(now);
  gh.remaining = 4900;
  started = [];
  finished = [];
  open = new Map();
  slow = new Set();
  answer = true;
  peak = new Map();
  live = new Map();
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

describe("issue 2918: a slow agent does not hold the others", () => {
  it("(b) tells a second agent while the first is still slow", async () => {
    const w = watcher();
    slow.add("alpha");
    await watching(w, [
      ["alpha", 1],
      ["beta", 2],
    ]);
    const all = w.deliver();
    await flush();
    expect(started.map((d) => d.agent).sort()).toEqual(["alpha", "beta"]);
    expect(finished.map((d) => d.agent)).toEqual(["beta"]);
    [...open.values()].forEach((release) => release());
    await all;
    expect(finished.map((d) => d.agent).sort()).toEqual(["alpha", "beta"]);
  });

  it("(c) never types two notices to one agent at once, and keeps their order", async () => {
    const w = watcher();
    slow.add("alpha");
    await watching(w, [
      ["alpha", 1],
      ["alpha", 2],
      ["alpha", 3],
    ]);
    const all = w.deliver();
    await flush();
    expect(started).toHaveLength(1);
    const order: string[] = [];
    while (open.size) {
      const [id, release] = [...open.entries()][0];
      open.delete(id);
      order.push(id);
      release();
      await flush();
    }
    await all;
    expect(peak.get("alpha")).toBe(1);
    expect(finished).toHaveLength(3);
    expect(order).toEqual(started.map((d) => d.id));
  });

  it("(d2) relays a watch once when two rounds overlap, even if the agent refuses it", async () => {
    const w = watcher();
    slow.add("alpha");
    answer = false;
    await watching(w, [["alpha", 1]]);
    const first = w.deliver();
    await flush();
    const second = w.deliver();
    await flush();
    [...open.values()].forEach((release) => release());
    await Promise.all([first, second]);
    await flush();
    expect(started).toHaveLength(1);
  });

  it("(d) never tells one watch twice while its delivery runs long", async () => {
    const w = watcher();
    slow.add("alpha");
    await watching(w, [["alpha", 1]]);
    const first = w.deliver();
    await flush();
    const second = w.deliver();
    await flush();
    expect(started).toHaveLength(1);
    [...open.values()].forEach((release) => release());
    await Promise.all([first, second]);
    expect(finished).toHaveLength(1);
    await w.deliver();
    expect(started).toHaveLength(1);
  });
});

describe("issue 2918: polling goes on while a notice is slow", () => {
  it("(a2) still tells agents while a tick never ends", async () => {
    jest.useFakeTimers();
    try {
      const told = jest.fn(async () => undefined);
      const stop = startWatchPump({
        tick: () => new Promise<void>(() => undefined),
        deliver: told,
        followUps: async () => undefined,
        everyMs: 5000,
      });
      await jest.advanceTimersByTimeAsync(5000 * 6);
      stop();
      expect(told.mock.calls.length).toBeGreaterThanOrEqual(5);
    } finally {
      jest.useRealTimers();
    }
  });

  it("(a3) still looks at follow-ups while a notice never ends", async () => {
    jest.useFakeTimers();
    try {
      const follow = jest.fn(async () => undefined);
      const stop = startWatchPump({
        tick: async () => undefined,
        deliver: () => new Promise<void>(() => undefined),
        followUps: follow,
        everyMs: 5000,
      });
      await jest.advanceTimersByTimeAsync(5000 * 6);
      stop();
      expect(follow.mock.calls.length).toBeGreaterThanOrEqual(5);
    } finally {
      jest.useRealTimers();
    }
  });

  it("(a) keeps calling tick while deliver never answers", async () => {
    jest.useFakeTimers();
    try {
      const ticks = jest.fn(async () => undefined);
      const stop = startWatchPump({
        tick: ticks,
        deliver: () => new Promise<void>(() => undefined),
        followUps: async () => undefined,
        everyMs: 5000,
      });
      await jest.advanceTimersByTimeAsync(5000 * 6);
      stop();
      expect(ticks.mock.calls.length).toBeGreaterThanOrEqual(5);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("issue 2918: a re-run while the first notice is still going out", () => {
  it("tells the agent the re-run's result too", async () => {
    const w = watcher();
    slow.add("alpha");
    await watching(w, [["alpha", 1]]);
    const first = w.deliver();
    await flush();
    expect(started).toHaveLength(1);
    const attempt2 = (status: string, conclusion: string | null) => {
      gh.run(A, {
        id: 1,
        name: "ci",
        status,
        conclusion,
        head_sha: SHA1,
        check_suite_id: 1001,
        run_attempt: 2,
      });
      gh.job(A, 1, {
        id: 11,
        name: "lint",
        status,
        conclusion,
        attempt: 2,
      });
    };
    attempt2("in_progress", null);
    for (let i = 0; i < 6; i++) {
      t += MIN;
      await w.tick();
    }
    [...open.values()].forEach((release) => release());
    await first;
    attempt2("completed", "success");
    for (let i = 0; i < 5; i++) {
      t += MIN;
      await w.tick();
      const again = w.deliver();
      await flush();
      [...open.values()].forEach((release) => release());
      await again;
    }
    expect(finished).toHaveLength(2);
    expect(finished.map((d) => d.id)).toEqual([
      expect.stringMatching(/github-watch-gw-[0-9a-f]+$/),
      expect.stringMatching(/-a2$/),
    ]);
  });
});
