import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { HubToolsWatch } from "../../../src/hub-link/hub-tools.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2276-one-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
let n = 0;

const TOOLS = [
  { name: "hub_get", inputSchema: { type: "object", properties: {} } },
];

const MORE = [
  ...TOOLS,
  { name: "hub_put", inputSchema: { type: "object", properties: {} } },
];

function world() {
  let up = true;
  let tools: unknown[] = TOOLS;
  const loaded = new Set<string>();
  let t = Date.parse("2026-12-14T12:00:00Z");
  const agents: { id: string; conv: string; launchedAt: string }[] = [];
  const missing = new Set<string>();
  const restarted: string[] = [];
  const queued: { id: string; needed?: () => boolean }[] = [];
  const launch = (id: string) => {
    t += 1000;
    const launchedAt = new Date(t).toISOString();
    const a = agents.find((x) => x.id === id);
    if (a) a.launchedAt = launchedAt;
    else agents.push({ id, conv: `c-${id}`, launchedAt });
    missing.delete(id);
    loaded.delete(id);
  };
  const onState = { run: (_id: string) => {} };
  const deps = {
    fetchTools: async () => {
      if (!up) throw new Error("Hub didn't answer");
      return tools;
    },
    agents: () => agents.map((a) => ({ ...a })),
    state: async (id: string) => {
      onState.run(id);
      return "idle" as const;
    },
    type: async () => true,
    reloadsInPlace: () => false,
    missing: (id: string) => missing.has(id),
    loadedSince: (id: string) => loaded.has(id),
    nowMs: () => t,
    restart: async (id: string, needed?: () => boolean) => {
      queued.push({ id, needed });
    },
    file: path.join(dir, `state-${++n}.json`),
  };
  let w = new HubToolsWatch(deps);
  return {
    file: deps.file,
    launch,
    restarted,
    queued,
    onState,
    hub: (on: boolean) => (up = on),
    tick: (ms: number) => {
      t += ms;
    },
    restartDen: () => {
      w = new HubToolsWatch(deps);
    },
    load: (id: string) => loaded.add(id),
    change: () => (tools = MORE),
    fail: (id: string) => missing.add(id),
    beat: async () => {
      await w.check();
      await w.pump();
      await w.settled();
    },
    runQueue: () => {
      for (const q of queued.splice(0))
        if (q.needed?.() ?? true) restarted.push(q.id);
    },
  };
}

async function startedDuringOutage() {
  const x = world();
  x.launch("has");
  await x.beat();
  x.hub(false);
  x.launch("late");
  x.fail("late");
  await x.beat();
  x.hub(true);
  return x;
}

describe("issue 2276: one restart path for an agent without Hub's tools", () => {
  it("Hub back: the tools-changed watch leaves an agent whose Hub tools didn't load to the reconnect", async () => {
    const x = await startedDuringOutage();
    x.tick(31_000);
    await x.beat();
    await x.beat();
    x.runQueue();
    expect(x.restarted).toEqual([]);
  });

  it("an agent still without the tools after the reconnect's restart: the watch doesn't restart it either, when Hub's tools are checked again", async () => {
    const x = await startedDuringOutage();
    x.hub(false);
    x.launch("late");
    x.fail("late");
    await x.beat();
    x.hub(true);
    x.tick(31_000);
    await x.beat();
    x.runQueue();
    expect(x.restarted).toEqual([]);
  });

  it("relaunched by someone else while the watch looked at it: no second restart", async () => {
    const x = world();
    x.launch("a");
    await x.beat();
    x.hub(false);
    x.launch("b");
    await x.beat();
    x.hub(true);
    x.tick(31_000);
    x.onState.run = (id) => {
      if (id === "b") x.launch("b");
    };
    await x.beat();
    x.runQueue();
    expect(x.restarted).toEqual([]);
  });

  it("relaunched while its restart waited in the queue: the queued restart does nothing", async () => {
    const x = world();
    x.launch("a");
    await x.beat();
    x.hub(false);
    x.launch("b");
    await x.beat();
    x.hub(true);
    x.tick(31_000);
    await x.beat();
    expect(x.queued.map((q) => q.id)).toEqual(["b"]);
    x.launch("b");
    x.runQueue();
    expect(x.restarted).toEqual([]);
  });

  describe("the reconnect's restart while Den's own check still fails", () => {
    async function reconnected(loadsTools: boolean) {
      const x = world();
      x.launch("has");
      await x.beat();
      x.hub(false);
      x.launch("late");
      x.fail("late");
      await x.beat();
      x.launch("late");
      if (loadsTools) x.load("late");
      await x.beat();
      return x;
    }

    const lateRestarts = (x: { restarted: string[] }) =>
      x.restarted.filter((id) => id === "late");

    it("the agent loaded Hub's tools at that launch: Hub answering later does not restart it", async () => {
      const x = await reconnected(true);
      x.hub(true);
      await x.beat();
      await x.beat();
      x.runQueue();
      expect(x.restarted).toEqual([]);
    });

    it("the agent loaded Hub's tools at that launch, and Hub's tools change afterwards: it is restarted once", async () => {
      const x = await reconnected(true);
      x.hub(true);
      await x.beat();
      x.change();
      await x.beat();
      await x.beat();
      x.runQueue();
      expect(lateRestarts(x)).toEqual(["late"]);
    });

    it("Hub's tools changed from what Den last knew while its check failed: the agent is restarted once to get them", async () => {
      const x = await reconnected(true);
      x.change();
      x.hub(true);
      await x.beat();
      await x.beat();
      x.runQueue();
      expect(lateRestarts(x)).toEqual(["late"]);
    });

    it("Den restarts and reads its saved state, Hub's tools unchanged: no second restart", async () => {
      const x = await reconnected(true);
      x.restartDen();
      x.hub(true);
      await x.beat();
      await x.beat();
      x.runQueue();
      expect(x.restarted).toEqual([]);
    });

    it("Den restarts and reads its saved state, Hub's tools changed: the agent is restarted once to get them", async () => {
      const x = await reconnected(true);
      x.restartDen();
      x.change();
      x.hub(true);
      await x.beat();
      await x.beat();
      x.runQueue();
      expect(lateRestarts(x)).toEqual(["late"]);
    });

    it("an agent still without the tools after its one restart is not restarted by the watch, across beats and a Den restart", async () => {
      const x = await startedDuringOutage();
      x.hub(false);
      x.launch("late");
      x.fail("late");
      await x.beat();
      x.restartDen();
      x.hub(true);
      for (let i = 0; i < 30; i++) {
        x.tick(31_000);
        await x.beat();
      }
      x.runQueue();
      expect(x.restarted).toEqual([]);
    });

    it("nothing shows it loaded Hub's tools at that launch: it is restarted once when Hub answers", async () => {
      const x = await reconnected(false);
      x.hub(true);
      x.tick(31_000);
      await x.beat();
      await x.beat();
      x.runQueue();
      expect(lateRestarts(x)).toEqual(["late"]);
    });

    it("the check works again before the agent has connected, tools unchanged: no second restart, before or after it connects", async () => {
      const x = await reconnected(false);
      x.hub(true);
      await x.beat();
      await x.beat();
      x.runQueue();
      expect(x.restarted).toEqual([]);
      x.load("late");
      await x.beat();
      await x.beat();
      x.runQueue();
      expect(x.restarted).toEqual([]);
    });

    it("the check works again before the agent has connected, tools really changed: one restart, after it connects", async () => {
      const x = await reconnected(false);
      x.change();
      x.hub(true);
      await x.beat();
      await x.beat();
      x.runQueue();
      expect(lateRestarts(x)).toEqual([]);
      x.load("late");
      await x.beat();
      await x.beat();
      x.runQueue();
      expect(lateRestarts(x)).toEqual(["late"]);
    });

    it("the agent never connects: the wait ends and it is restarted once", async () => {
      const x = await reconnected(false);
      x.hub(true);
      await x.beat();
      x.tick(29_000);
      await x.beat();
      x.runQueue();
      expect(lateRestarts(x)).toEqual([]);
      x.tick(2_000);
      await x.beat();
      await x.beat();
      x.runQueue();
      expect(lateRestarts(x)).toEqual(["late"]);
    });

    it("the wait still counts from the launch after Den restarts and reads its saved state", async () => {
      const x = await reconnected(false);
      x.restartDen();
      x.hub(true);
      await x.beat();
      x.runQueue();
      expect(lateRestarts(x)).toEqual([]);
      x.tick(31_000);
      await x.beat();
      await x.beat();
      x.runQueue();
      expect(lateRestarts(x)).toEqual(["late"]);
    });

    it("the agent connects while its restart waits in the queue: the queued restart does nothing", async () => {
      const x = await reconnected(false);
      x.hub(true);
      x.tick(31_000);
      await x.beat();
      expect(x.queued.map((q) => q.id)).toEqual(["late"]);
      x.load("late");
      x.runQueue();
      expect(x.restarted).toEqual([]);
    });

    it("two agents relaunched at about the same time while the check fails, tools changed: one restart each, after each connects", async () => {
      const x = world();
      x.launch("has");
      await x.beat();
      x.hub(false);
      for (const id of ["a", "b"]) {
        x.launch(id);
        x.fail(id);
      }
      await x.beat();
      for (const id of ["a", "b"]) x.launch(id);
      await x.beat();
      x.change();
      x.hub(true);
      await x.beat();
      for (const id of ["a", "b"]) x.load(id);
      await x.beat();
      await x.beat();
      x.runQueue();
      expect(x.restarted.filter((id) => id !== "has").sort()).toEqual([
        "a",
        "b",
      ]);
    });
  });

  it("launched as Hub dropped, before Den had ever listed the tools, and it used them: Hub back does not restart it", async () => {
    const x = world();
    x.hub(false);
    x.launch("has");
    x.load("has");
    await x.beat();
    x.hub(true);
    x.tick(31_000);
    await x.beat();
    await x.beat();
    x.runQueue();
    expect(x.restarted).toEqual([]);
  });

  it("no launch record and Hub's tools noted after it launched: it may hold old ones, so it is restarted even though it used Hub", async () => {
    const x = world();
    x.launch("a");
    await x.beat();
    const state = JSON.parse(fs.readFileSync(x.file, "utf8"));
    state.launches = {};
    state.agents.a.at = "2027-01-01T00:00:00.000Z";
    fs.writeFileSync(x.file, JSON.stringify(state));
    x.restartDen();
    x.load("a");
    await x.beat();
    await x.beat();
    x.runQueue();
    expect(x.restarted).toEqual(["a"]);
  });

  it("the same with Hub down when Den restarts: it may still hold old tools, so it is restarted once Hub is back", async () => {
    const x = world();
    x.launch("a");
    await x.beat();
    const state = JSON.parse(fs.readFileSync(x.file, "utf8"));
    state.launches = {};
    state.agents.a.at = "2027-01-01T00:00:00.000Z";
    fs.writeFileSync(x.file, JSON.stringify(state));
    x.hub(false);
    x.restartDen();
    x.load("a");
    await x.beat();
    x.hub(true);
    x.tick(31_000);
    await x.beat();
    await x.beat();
    x.runQueue();
    expect(x.restarted).toEqual(["a"]);
  });
});
