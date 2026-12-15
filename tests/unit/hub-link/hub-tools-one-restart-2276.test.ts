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

function world() {
  let up = true;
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
  };
  const onState = { run: (_id: string) => {} };
  const deps = {
    fetchTools: async () => {
      if (!up) throw new Error("Hub didn't answer");
      return TOOLS;
    },
    agents: () => agents.map((a) => ({ ...a })),
    state: async (id: string) => {
      onState.run(id);
      return "idle" as const;
    },
    type: async () => true,
    reloadsInPlace: () => false,
    missing: (id: string) => missing.has(id),
    restart: async (id: string, needed?: () => boolean) => {
      queued.push({ id, needed });
    },
    file: path.join(dir, `state-${++n}.json`),
  };
  const w = new HubToolsWatch(deps);
  return {
    launch,
    restarted,
    queued,
    onState,
    hub: (on: boolean) => (up = on),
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
    await x.beat();
    await x.beat();
    x.runQueue();
    expect(x.restarted).toEqual([]);
  });

  it("an agent still without the tools after the reconnect's restart: the watch doesn't restart it either, when Hub's tools are checked again", async () => {
    const x = await startedDuringOutage();
    x.launch("late");
    await x.beat();
    x.fail("late");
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
    await x.beat();
    expect(x.queued.map((q) => q.id)).toEqual(["b"]);
    x.launch("b");
    x.runQueue();
    expect(x.restarted).toEqual([]);
  });
});
