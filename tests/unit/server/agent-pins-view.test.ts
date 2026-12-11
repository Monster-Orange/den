import { describe, expect, it } from "@jest/globals";

const mod = () => import("../../../src/ui/server/public/agents-pins.js");
const ag = (agent: string, extra: Record<string, unknown> = {}) => ({
  id: `s-${agent}`,
  kind: "agent",
  agent,
  workspace: "acme",
  state: "running",
  ...extra,
});
const names = (rs: { agent: string }[]) => rs.map((r) => r.agent);

describe("issue 2546: the Pinned section", () => {
  it("pinned agents come out first, in the person's pin order, whatever their state", async () => {
    const { splitPinned } = await mod();
    const rows = [
      ag("w", { attn: "working" }),
      ag("p2", { pinned: true, pin: 1, attn: "idle" }),
      ag("n", { attn: "needs" }),
      ag("p1", { pinned: true, pin: 0, state: "stopped" }),
      ag("p3", { pinned: true, pin: 2, attn: "done" }),
    ];
    const { pinned, rest } = splitPinned(rows);
    expect(names(pinned)).toEqual(["p1", "p2", "p3"]);
    expect(names(rest)).toEqual(["w", "n"]);
  });

  it("a state change moves nothing inside Pinned", async () => {
    const { splitPinned } = await mod();
    const before = [ag("a", { pinned: true, pin: 0, attn: "idle" }), ag("b", { pinned: true, pin: 1, attn: "idle" })];
    const after = [ag("a", { pinned: true, pin: 0, attn: "needs" }), ag("b", { pinned: true, pin: 1, state: "stopped" })];
    expect(names(splitPinned(before).pinned)).toEqual(["a", "b"]);
    expect(names(splitPinned(after).pinned)).toEqual(["a", "b"]);
  });

  it("no pins: everything is in the rest, in the order it came", async () => {
    const { splitPinned } = await mod();
    const rows = [ag("x"), ag("y")];
    const out = splitPinned(rows);
    expect(out.pinned).toEqual([]);
    expect(names(out.rest)).toEqual(["x", "y"]);
  });
});

describe("issue 2546: My order", () => {
  it("rows in the person's own order whatever their state; unlisted agents after, by start time", async () => {
    const { inMyOrder } = await mod();
    const rows = [
      ag("late", { startedAt: "2026-12-11T03:00:00Z", attn: "needs" }),
      ag("b", { mine: 1, attn: "done" }),
      ag("early", { startedAt: "2026-12-11T01:00:00Z", state: "stopped" }),
      ag("a", { mine: 0, attn: "working" }),
    ];
    expect(names(inMyOrder(rows))).toEqual(["a", "b", "early", "late"]);
  });
});
