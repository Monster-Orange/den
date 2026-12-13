import { describe, expect, it } from "@jest/globals";
import {
  agentMineIn,
  agentPinsIn,
  withAgentMine,
  withAgentPin,
  withAgentPins,
} from "../../../src/shared/agents/pins.js";
import { agentOrderIn, withAgentOrder } from "../../../src/shared/agents/order.js";
import type { UserConfig } from "../../../src/shared/den-config.js";

describe("pins: the person's own list, keyed by agent id", () => {
  it("pinning puts the agent first; pinning again keeps one entry; unpinning removes it", () => {
    let u: UserConfig = {};
    u = withAgentPin(u, "a", true);
    u = withAgentPin(u, "b", true);
    expect(agentPinsIn(u)).toEqual(["b", "a"]);
    u = withAgentPin(u, "a", true);
    expect(agentPinsIn(u)).toEqual(["a", "b"]);
    u = withAgentPin(u, "b", false);
    expect(agentPinsIn(u)).toEqual(["a"]);
    u = withAgentPin(u, "zzz", false);
    expect(agentPinsIn(u)).toEqual(["a"]);
  });

  it("the key is the agent id alone: no project, no state", () => {
    const u = withAgentPins({}, ["den-worker-2546", "fe-dev"]);
    expect(agentPinsIn(u)).toEqual(["den-worker-2546", "fe-dev"]);
    expect(Object.keys((u.agents ?? {}) as object)).toEqual(["pins"]);
  });

  it("each person's config has its own pins and its own My order", () => {
    const ada = withAgentMine(withAgentPin({}, "a", true), ["c", "a"]);
    const bo = withAgentPin({}, "b", true);
    expect(agentPinsIn(ada)).toEqual(["a"]);
    expect(agentMineIn(ada)).toEqual(["c", "a"]);
    expect(agentPinsIn(bo)).toEqual(["b"]);
    expect(agentMineIn(bo)).toEqual([]);
  });

  it("other agents.* keys and the per-project order stay when pins change", () => {
    const base = withAgentOrder({ agents: { layout: "tabs" } }, "north", [
      "x",
      "y",
    ]);
    const u = withAgentPin(base, "x", true);
    expect((u.agents as { layout?: string }).layout).toBe("tabs");
    expect(agentOrderIn(u, "north")).toEqual(["x", "y"]);
    const back = withAgentPin(u, "x", false);
    expect(agentOrderIn(back, "north")).toEqual(["x", "y"]);
    expect((back.agents as { pins?: unknown }).pins).toBeUndefined();
  });

  it("an empty list leaves no empty block behind", () => {
    expect(withAgentPins(withAgentPin({}, "a", true), [])).toEqual({});
    expect(withAgentMine(withAgentMine({}, ["a"]), [])).toEqual({});
  });

  it("a hand-broken block reads as nothing; bad ids and repeats drop", () => {
    expect(agentPinsIn({ agents: { pins: "a,b" } } as UserConfig)).toEqual([]);
    expect(
      agentMineIn({ agents: { mine: [1, "a", "a", "../x", "b"] } } as UserConfig),
    ).toEqual(["a", "b"]);
  });
});

describe("rows carry the person's pin and My order places", () => {
  const rows = () =>
    [
      { kind: "agent", agent: "a", workspace: "north" },
      { kind: "agent", agent: "b", workspace: "north" },
      { kind: "session", label: "shell", workspace: "north" },
      { kind: "agent", agent: "c", workspace: "south" },
    ] as Record<string, unknown>[];

  it("pinned rows get pinned and their place; the rest get neither; shells are left alone", async () => {
    const { annotateOrder } = await import("../../../src/shared/agents/pins.js");
    const out = rows();
    annotateOrder(out, ["c", "a"], ["b", "c"]);
    expect(out[0]).toMatchObject({ pinned: true, pin: 1 });
    expect(out[0].mine).toBeUndefined();
    expect(out[1]).toMatchObject({ mine: 0 });
    expect(out[1].pinned).toBeUndefined();
    expect(out[1].pin).toBeUndefined();
    expect(out[2]).toEqual({ kind: "session", label: "shell", workspace: "north" });
    expect(out[3]).toMatchObject({ pinned: true, pin: 0, mine: 1 });
  });

  it("a pin never depends on the agent's state", async () => {
    const { annotateOrder } = await import("../../../src/shared/agents/pins.js");
    for (const state of ["running", "stopped", "interrupted", "exited (1)"]) {
      const out = [{ kind: "agent", agent: "a", workspace: "n", state }] as Record<string, unknown>[];
      annotateOrder(out, ["a"], []);
      expect(out[0]).toMatchObject({ pinned: true, pin: 0 });
    }
  });
});

describe("reordering what is on screen keeps what is not", () => {
  it("the shown ids take the new order first; stored ids not shown follow, in their own order", async () => {
    const { reorderVisible } = await import("../../../src/shared/agents/pins.js");
    expect(reorderVisible(["a", "b", "c", "x"], ["c", "a"])).toEqual([
      "c",
      "a",
      "b",
      "x",
    ]);
    expect(reorderVisible([], ["b", "a", "b"])).toEqual(["b", "a"]);
    expect(reorderVisible(["a"], [])).toEqual(["a"]);
  });
});
