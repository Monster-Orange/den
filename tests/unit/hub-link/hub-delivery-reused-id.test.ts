import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SeenDeliveries } from "../../../src/hub-link/hub-delivery";
import {
  DeliveryLoop,
  type DeliveryLoopDeps,
} from "../../../src/hub-link/hub-delivery-loop";

let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-reuse-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

let clock = Date.parse("2026-12-08T10:00:00Z");
let state: "idle" | "stopped" = "idle";
beforeEach(() => {
  clock = Date.parse("2026-12-08T10:00:00Z");
  state = "idle";
});
const dv = (
  id: string,
  project = "web",
  createdAt = "2026-12-08T09:59:00Z",
) => ({
  id,
  agent: "ag-1",
  project,
  thread: {
    kind: "comment",
    id: `th_${id}`,
    url: `https://hub.example.test/a#${id}`,
  },
  author: {
    id: "u_me",
    login: "pat",
    name: "Pat",
    kind: "person",
    verified: "hub_session",
  },
  body: `comment ${id}`,
  createdAt,
});

function world(owns: (agent: string, project: string) => boolean) {
  const w = {
    typed: [] as string[],
    gone: [] as { n: number; why: string }[],
  };
  const loop = (over: Partial<DeliveryLoopDeps> = {}) =>
    new DeliveryLoop({
      hub: {
        stream: () => {
          throw Object.assign(new Error("no stream"), { kind: "refused" });
        },
        list: async () => [],
        ack: async () => undefined,
      },
      agents: {
        state: async () => state,
        type: async (_a, text) => {
          w.typed.push(text);
          return true;
        },
        owns: async (a, p) => owns(a, p),
      },
      owner: () => ({ ownerId: "u_me" }),
      seen: new SeenDeliveries(path.join(dir, "seen.json")),
      now: () => clock,
      gone: (_agent, n, why) => w.gone.push({ n, why }),
      ...over,
    } as DeliveryLoopDeps);
  return Object.assign(w, { loop });
}

describe("a queued item is typed only into the agent it was for", () => {
  it("an agent of the same project, a fresh item: typed", async () => {
    const w = world((_a, p) => p === "web");
    const l = w.loop();
    await l.take(dv("d1"));
    await l.pump();
    expect(w.typed).toHaveLength(1);
  });

  it("a new agent that reuses the id in another project: not typed, Not delivered", async () => {
    const w = world((_a, p) => p === "api");
    const l = w.loop();
    await l.take(dv("d1", "web"));
    await l.pump();
    expect(w.typed).toEqual([]);
    expect(w.gone).toEqual([{ n: 1, why: "agent_removed" }]);
  });

  it("an item older than the expiry: not typed, Not delivered", async () => {
    const w = world(() => true);
    const l = w.loop({ queueMaxAgeMs: () => 60_000 });
    state = "stopped";
    await l.take(dv("d1"));
    clock += 61_000;
    state = "idle";
    await l.pump();
    expect(w.typed).toEqual([]);
    expect(w.gone).toEqual([{ n: 1, why: "agent_removed" }]);
  });
});

describe("a mixed queue", () => {
  it("only the item for the other project is dropped; the rest is typed", async () => {
    const w = world((_a, p) => p === "web");
    const l = w.loop();
    state = "stopped";
    await l.take(dv("d1", "api"));
    await l.take(dv("d2", "web"));
    state = "idle";
    await l.pump();
    expect(w.gone).toEqual([{ n: 1, why: "agent_removed" }]);
    expect(w.typed).toHaveLength(1);
    expect(w.typed[0]).toContain("d2");
    expect(w.typed[0]).not.toContain("d1");
  });
});

describe("a queued item is bound to one agent instance", () => {
  const make = () => {
    const born = { id: "rec-a|web" as string | null };
    const w = world(() => true);
    const agents = {
      state: async () => state,
      type: async (_a: string, text: string) => {
        w.typed.push(text);
        return true;
      },
      instance: () => born.id,
    };
    return Object.assign(w, { born, agents });
  };

  it("removed and re-created under the same id and project: nothing typed", async () => {
    const w = make();
    const l = w.loop({ agents: w.agents });
    state = "stopped";
    await l.take(dv("d1"));
    w.born.id = "rec-b|web";
    state = "idle";
    await l.pump();
    expect(w.typed).toEqual([]);
    expect(w.gone).toEqual([{ n: 1, why: "agent_removed" }]);
  });

  it("the instance survives a Den restart with the queue", async () => {
    const w = make();
    state = "stopped";
    await w.loop({ agents: w.agents }).take(dv("d1"));
    w.born.id = "rec-b|web";
    state = "idle";
    await w.loop({ agents: w.agents }).pump();
    expect(w.typed).toEqual([]);
    expect(w.gone).toEqual([{ n: 1, why: "agent_removed" }]);
  });

  it("the same instance after a restart: typed", async () => {
    const w = make();
    state = "stopped";
    await w.loop({ agents: w.agents }).take(dv("d1"));
    state = "idle";
    await w.loop({ agents: w.agents }).pump();
    expect(w.typed).toHaveLength(1);
  });

  it("removed with no new agent: nothing typed, the queue is emptied", async () => {
    const w = make();
    const l = w.loop({ agents: w.agents });
    state = "stopped";
    await l.take(dv("d1"));
    w.born.id = null;
    state = "idle";
    await l.pump();
    expect(w.typed).toEqual([]);
    expect(l.holds("d1")).toBe(false);
  });

  it("re-created after the queue check and before the typing: nothing typed", async () => {
    const w = make();
    const owns = async () => {
      w.born.id = "rec-b|web";
      return true;
    };
    const l = w.loop({ agents: { ...w.agents, owns } });
    await l.take(dv("d1"));
    await l.pump();
    await l.pump();
    expect(w.typed).toEqual([]);
    expect(w.gone).toEqual([{ n: 1, why: "agent_removed" }]);
  });
});
