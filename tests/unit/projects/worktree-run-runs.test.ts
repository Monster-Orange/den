import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import {
  RUN_MS,
  endRun,
  startRun,
  sweepRuns,
  type RunDeps,
} from "../../../src/projects/worktree-run/runs.js";
import {
  dropRun,
  listRuns,
  saveRun,
} from "../../../src/projects/worktree-run/store.js";

function fakes(mainRunning = true) {
  const calls: string[] = [];
  const state = { now: 1_000, live: true, fail: "" };
  const deps: RunDeps = {
    now: () => state.now,
    agentLive: () => state.live,
    mainRunning: async () => mainRunning,
    up: async (_run, folder) => {
      const what = folder ? "up:tree" : "up:main";
      calls.push(what);
      return state.fail === what ? { ok: false, error: "boom" } : { ok: true };
    },
    down: async () => {
      calls.push("down");
      return state.fail === "down"
        ? { ok: false, error: "stuck" }
        : { ok: true };
    },
    stop: (run) => deps.down(run),
  };
  return { deps, calls, state };
}

const ask = {
  address: "shop/web",
  workspace: "p",
  agent: "a-1",
  dir: "/w/feature",
  branch: "w/feature",
  command: "npm run dev",
};

beforeEach(() => dropRun("shop/web"));
afterAll(() => dropRun("shop/web"));

describe("issue 3420: one worktree run, from start to end", () => {
  it("stops main, starts the worktree, and records one hour", async () => {
    const f = fakes();
    expect((await startRun(f.deps, ask)).ok).toBe(true);
    expect(f.calls).toEqual(["down", "up:tree"]);
    expect(listRuns()).toMatchObject([
      { agent: "a-1", mainRan: true, endsAt: 1_000 + RUN_MS },
    ]);
    expect(RUN_MS).toBe(3_600_000);
  });

  it("refuses a second run of the service and names the holder", async () => {
    const f = fakes();
    await startRun(f.deps, ask);
    const second = await startRun(f.deps, { ...ask, agent: "a-2" });
    expect(second).toMatchObject({
      ok: false,
      code: "held",
      holder: { agent: "a-1", endsAt: 1_000 + RUN_MS },
    });
    expect(f.calls).toEqual(["down", "up:tree"]);
  });

  it("starts nothing back when main wasn't running", async () => {
    const f = fakes(false);
    await startRun(f.deps, ask);
    await endRun(f.deps, "shop/web");
    expect(f.calls).toEqual(["up:tree", "down"]);
    expect(listRuns()).toEqual([]);
  });

  it("doesn't report main down when it was not running and the start can't be stopped", async () => {
    const f = fakes(false);
    f.state.fail = "up:tree";
    f.deps.stop = async () => ({ ok: false, error: "stuck" });
    expect(await startRun(f.deps, ask)).toMatchObject({
      ok: false,
      code: "failed",
      mainBack: null,
    });
  });

  it("starts main again only once what still answers has gone", async () => {
    const f = fakes();
    let answering = true;
    f.deps.mainRunning = async () => answering;
    f.deps.down = async () => ({ ok: false, error: "x", stillAnswers: true });
    expect(await startRun(f.deps, ask)).toMatchObject({ mainBack: null });
    await new Promise((r) => setTimeout(r, 600));
    expect(f.calls).toEqual([]);
    answering = false;
    await new Promise((r) => setTimeout(r, 600));
    expect(f.calls).toEqual(["up:main"]);
  });

  it("brings main back when the worktree's command fails", async () => {
    const f = fakes();
    f.state.fail = "up:tree";
    expect(await startRun(f.deps, ask)).toMatchObject({
      ok: false,
      code: "failed",
      mainBack: true,
    });
    expect(f.calls).toEqual(["down", "up:tree", "down", "up:main"]);
    expect(listRuns()).toEqual([]);
  });

  it("ends at the hour, and when the agent stops, and not before", async () => {
    for (const end of ["hour", "agent"]) {
      const f = fakes();
      await startRun(f.deps, ask);
      await sweepRuns(f.deps);
      expect(listRuns()).toHaveLength(1);
      if (end === "hour") f.state.now += RUN_MS;
      else f.state.live = false;
      await sweepRuns(f.deps);
      expect(f.calls).toEqual(["down", "up:tree", "down", "up:main"]);
      expect(listRuns()).toEqual([]);
    }
  });

  it("ends a run whose hour ran out while Den was down", async () => {
    const before = fakes();
    await startRun(before.deps, ask);
    const after = fakes(false);
    after.state.now = 1_000 + RUN_MS + 1;
    await sweepRuns(after.deps);
    expect(after.calls).toEqual(["down", "up:main"]);
  });

  it("ends a start Den was killed in the middle of, not one in hand", async () => {
    const f = fakes();
    let release = () => {};
    const up = f.deps.up;
    f.deps.up = (run, folder) =>
      folder
        ? new Promise((done) => (release = () => done(up(run, folder))))
        : up(run, folder);
    const starting = startRun(f.deps, ask);
    await new Promise((r) => setTimeout(r, 10));
    const sweeping = sweepRuns(f.deps);
    release();
    await Promise.all([starting, sweeping]);
    expect(listRuns()).toHaveLength(1);
    dropRun("shop/web");
    saveRun({
      ...ask,
      id: "left",
      startedAt: 1_000,
      endsAt: 1_000 + RUN_MS,
      mainRan: true,
      starting: true,
    });
    const after = fakes();
    await sweepRuns(after.deps);
    expect(after.calls).toEqual(["down", "up:main"]);
  });

  it("two ends at once stop it once", async () => {
    const f = fakes();
    await startRun(f.deps, ask);
    await Promise.all([endRun(f.deps, "shop/web"), endRun(f.deps, "shop/web")]);
    expect(f.calls).toEqual(["down", "up:tree", "down", "up:main"]);
  });

  it("keeps the hold, and starts no main, when it can't be stopped", async () => {
    const f = fakes();
    await startRun(f.deps, ask);
    f.state.fail = "down";
    expect((await endRun(f.deps, "shop/web")).ok).toBe(false);
    expect(f.calls).toEqual(["down", "up:tree", "down"]);
    expect(listRuns()).toHaveLength(1);
  });
});

describe("issue 3420: a step that throws", () => {
  const boom = async () => {
    throw new Error("boom");
  };

  it("during a start is a failed start: main starts again, nothing is held", async () => {
    const f = fakes();
    const up = f.deps.up;
    f.deps.up = (run, folder) => (folder ? boom() : up(run, folder));
    expect(await startRun(f.deps, ask)).toMatchObject({
      ok: false,
      code: "failed",
      mainBack: true,
    });
    expect(listRuns()).toEqual([]);
  });

  it("during an end is a failed end, and the next sweep tries again", async () => {
    const f = fakes();
    const down = f.deps.down;
    f.deps.up = async () => boom();
    let throwing = false;
    f.deps.down = (run) => (throwing ? boom() : down(run));
    f.deps.up = async (_run, folder) => {
      if (folder) throwing = true;
      return folder ? boom() : { ok: true };
    };
    expect(await startRun(f.deps, ask)).toMatchObject({ ok: false });
    expect(listRuns()).toHaveLength(1);
    throwing = false;
    await sweepRuns(f.deps);
    expect(listRuns()).toEqual([]);
  });

  it("in one run does not stop the sweep of the others", async () => {
    const f = fakes();
    const other = { ...ask, address: "shop/api" };
    await startRun(f.deps, ask);
    await startRun(f.deps, other);
    const down = f.deps.down;
    f.deps.down = (run) => (run.address === ask.address ? boom() : down(run));
    f.state.live = false;
    await sweepRuns(f.deps);
    expect(listRuns().map((r) => r.address)).toEqual([ask.address]);
    dropRun("shop/api");
  });
});
