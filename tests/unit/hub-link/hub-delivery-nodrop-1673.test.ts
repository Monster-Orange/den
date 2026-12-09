import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SeenDeliveries } from "../../../src/hub-link/hub-delivery";
import {
  DeliveryLoop,
  type AgentState,
  type DeliveryLoopDeps,
} from "../../../src/hub-link/hub-delivery-loop";

let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-nodrop-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const dv = (id: string, agent = "ag-1") => ({
  id,
  agent,
  project: "web",
  thread: {
    kind: "comment",
    id: `th_${id}`,
    url: `https://hub.example.test/a/doc#th_${id}`,
  },
  author: {
    id: "u_me",
    login: "pat",
    name: "Pat Example",
    kind: "person",
    verified: "hub_session",
  },
  body: `comment ${id}`,
  created_at: "2026-11-12T18:00:00Z",
});

type Ack = { id: string; state: string; code?: string };

function world(first: AgentState = "stopped") {
  const w = {
    state: first,
    asked: 0,
    acks: [] as Ack[],
    typed: [] as string[],
    gone: [] as { agent: string; n: number; why: string }[],
    clock: Date.parse("2026-12-08T10:00:00Z"),
    fail: null as null | ((a: Ack) => Error | null),
    hang: false,
  };
  const loop = (over: Partial<DeliveryLoopDeps> = {}) =>
    new DeliveryLoop({
      hub: {
        stream: () => {
          throw Object.assign(new Error("no stream"), { kind: "refused" });
        },
        list: async () => [],
        ack: async (id, body) => {
          const a = { id, ...(body as Omit<Ack, "id">) };
          const e = w.fail?.(a);
          if (e) throw e;
          w.acks.push(a);
        },
      },
      agents: {
        state: async () => {
          w.asked++;
          if (w.hang) return new Promise<AgentState>(() => undefined);
          return w.state;
        },
        type: async (_a, text) => {
          w.typed.push(text);
          return true;
        },
      },
      owner: () => ({ ownerId: "u_me" }),
      seen: new SeenDeliveries(path.join(dir, "seen.json")),
      now: () => w.clock,
      gone: (agent, n, why) => w.gone.push({ agent, n, why }),
      ...over,
    });
  return Object.assign(w, { loop });
}

const httpError = (status: number, body: Record<string, unknown> = {}) =>
  Object.assign(new Error(`HTTP ${status}`), { status, body });
const states = (a: Ack[], id: string) =>
  a.filter((x) => x.id === id).map((x) => `${x.state}:${x.code ?? ""}`);

describe("issue 1673: an item for a stopped agent is held, never dropped", () => {
  it("survives a Den restart while the agent's state is still being read", async () => {
    const w = world();
    w.hang = true;
    void w.loop().take(dv("d1"));
    await new Promise((r) => setImmediate(r));
    w.hang = false;
    const after = w.loop();
    await after.take(dv("d1"));
    w.state = "idle";
    await after.pump();
    expect(w.typed).toHaveLength(1);
  });

  it("says it waits because the agent is stopped", async () => {
    const w = world();
    await w.loop().take(dv("d1"));
    expect(states(w.acks, "d1")).toEqual(["queued:stopped"]);
  });
});

describe("issue 1673: a removed agent's held items are Not delivered", () => {
  it("stops retrying, is listed with agent and reason, and tells Hub once", async () => {
    const w = world();
    const l = w.loop();
    await l.take(dv("d1"));
    w.state = "missing";
    await l.pump();
    const asked = w.asked;
    await l.pump();
    await l.pump();
    expect(w.asked).toBe(asked);
    expect(l.holds("d1")).toBe(false);
    expect(l.notDelivered()).toMatchObject([
      { id: "d1", agent: "ag-1", why: "agent_removed" },
    ]);
    expect(states(w.acks, "d1")).toEqual([
      "queued:stopped",
      "refused:agent_removed",
    ]);
    expect(w.gone).toEqual([{ agent: "ag-1", n: 1, why: "agent_removed" }]);
  });

  it("an item for an agent this install doesn't have is Not delivered too", async () => {
    const w = world("missing");
    const l = w.loop();
    await l.take(dv("d1"));
    expect(states(w.acks, "d1")).toEqual(["refused:no_agent"]);
    expect(l.notDelivered()).toMatchObject([
      { id: "d1", agent: "ag-1", why: "no_agent" },
    ]);
    expect(w.gone).toEqual([{ agent: "ag-1", n: 1, why: "no_agent" }]);
  });

  it("a restart keeps the list, and neither queues nor announces it again", async () => {
    const w = world();
    const l = w.loop();
    await l.take(dv("d1"));
    w.state = "missing";
    await l.pump();
    const after = w.loop();
    w.state = "idle";
    await after.take(dv("d1"));
    await after.pump();
    expect(after.notDelivered().map((x) => x.id)).toEqual(["d1"]);
    expect(w.typed).toEqual([]);
    expect(w.gone).toHaveLength(1);
  });

  it("an old Hub that answers 404 to the report: still listed and announced", async () => {
    const w = world("missing");
    w.fail = () => httpError(404);
    const l = w.loop();
    await l.take(dv("d1"));
    await l.pump();
    expect(l.notDelivered().map((x) => x.id)).toEqual(["d1"]);
    expect(w.gone).toHaveLength(1);
  });

  it("Hub unreachable: the report is sent again until Hub takes it", async () => {
    const w = world("missing");
    w.fail = () => new Error("unreachable");
    const l = w.loop({ pollMs: 1000 });
    await l.take(dv("d1"));
    w.fail = null;
    w.clock += 2000;
    await l.pump();
    w.clock += 2000;
    await l.pump();
    expect(states(w.acks, "d1")).toEqual(["refused:no_agent"]);
  });

  it("is forgotten after the keep time", async () => {
    const w = world("missing");
    const l = w.loop({ goneKeepMs: () => 1000 });
    await l.take(dv("d1"));
    w.clock += 2000;
    await l.pump();
    expect(l.notDelivered()).toEqual([]);
  });
});

describe("issue 1673: an item Hub rerouted is never typed later", () => {
  const rerouted = (a: Ack) =>
    a.code === "claim" ? httpError(410, { superseded_by: "rerouted" }) : null;

  it("asks Hub before typing a held item, and drops it on 410", async () => {
    const w = world();
    const l = w.loop();
    await l.take(dv("d1"));
    w.fail = rerouted;
    const after = w.loop();
    w.state = "idle";
    await after.pump();
    await after.pump();
    expect(w.typed).toEqual([]);
    expect(after.holds("d1")).toBe(false);
  });

  it("types it once when Hub says it is still Den's", async () => {
    const w = world();
    const l = w.loop();
    await l.take(dv("d1"));
    w.state = "idle";
    await l.pump();
    expect(w.typed).toHaveLength(1);
    expect(states(w.acks, "d1")).toEqual([
      "queued:stopped",
      "queued:claim",
      "delivered:",
      "working:",
    ]);
  });

  it("Hub unreachable: kept untyped, then typed once Hub answers", async () => {
    const w = world();
    const l = w.loop();
    await l.take(dv("d1"));
    w.state = "idle";
    w.fail = () => new Error("unreachable");
    await l.pump();
    expect(w.typed).toEqual([]);
    expect(l.holds("d1")).toBe(true);
    w.fail = null;
    await l.pump();
    expect(w.typed).toHaveLength(1);
  });
});
