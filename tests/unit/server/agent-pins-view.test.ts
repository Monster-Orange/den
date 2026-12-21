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

describe("3137: an old pin on the Den agent is ignored", () => {
  const den = ag("server", {
    workspace: "den-server",
    server: true,
    pinned: true,
    pin: 0,
  });

  it("the pinned split never holds the Den agent, however it is flagged", async () => {
    const { splitPinned } = await mod();
    const { pinned, rest } = splitPinned([
      den,
      ag("ada", { pinned: true, pin: 1 }),
      ag("cy"),
    ]);
    expect(names(pinned)).toEqual(["ada"]);
    expect(names(rest)).toEqual(["server", "cy"]);
  });

  it("with the Den agent taken out first it is in neither Pinned nor the rest, and only the band draws it", async () => {
    const { splitPinned } = await mod();
    const { splitThisDen } = await import(
      "../../../src/ui/server/public/agent-this-den.js"
    );
    const { den: band, rest } = splitThisDen([den, ag("ada", { pinned: true })]);
    expect(band?.agent).toBe("server");
    const s = splitPinned(rest);
    expect(names(s.pinned)).toEqual(["ada"]);
    expect(names(s.rest)).toEqual([]);
  });

  it("pinnable and orderable refuse the Den agent", async () => {
    const o = await import("../../../src/ui/server/public/agent-order.js");
    expect(o.pinnable(den)).toBe(false);
    expect(o.listOrderable(den, "den-server", true)).toBe(false);
  });
});
