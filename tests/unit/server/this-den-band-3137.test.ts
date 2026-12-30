import { describe, expect, it } from "@jest/globals";
import {
  splitThisDen,
  thisDenHtml,
} from "../../../src/ui/server/public/agent-this-den.js";
import { bandsOf } from "../../../src/ui/server/public/agent-bands.js";

const t = (k: string, v: Record<string, unknown> = {}) =>
  `${k}${Object.keys(v).length ? `(${Object.entries(v).map(([a, b]) => `${a}=${b}`)})` : ""}`;
const esc = (s: unknown) => String(s ?? "");
const rowHtml = (r: { id: string }) =>
  `<div class="agrw" data-row="${r.id}"></div>`;

const den = {
  id: "s-server",
  kind: "agent",
  agent: "server",
  workspace: "den-server",
  server: true,
  state: "running",
  attn: "idle",
};
const mine = (agent: string, attn = "idle") => ({
  id: `s-${agent}`,
  kind: "agent",
  agent,
  workspace: "north",
  state: "running",
  attn,
});

describe("3137 Agents list: the Den agent's own band", () => {
  it("takes the Den agent out of the other rows and keeps their order", () => {
    const rows = [mine("a", "needs"), den, mine("b"), mine("c", "working")];
    const { den: d, rest } = splitThisDen(rows);
    expect(d?.id).toBe("s-server");
    expect(rest.map((r: { id: string }) => r.id)).toEqual([
      "s-a",
      "s-b",
      "s-c",
    ]);
  });

  it("finds it by the server scope even when the row carries no server flag", () => {
    const bare = { ...den, server: undefined };
    expect(splitThisDen([mine("a"), bare]).den?.id).toBe("s-server");
  });

  it("no Den agent row: nothing taken out", () => {
    const rows = [mine("a"), mine("b")];
    const s = splitThisDen(rows);
    expect(s.den).toBeNull();
    expect(s.rest).toHaveLength(2);
  });

  it("the Needs you, Done, Working and Idle bands never hold the Den agent", () => {
    const { rest } = splitThisDen([den, mine("a", "needs")]);
    const bands = bandsOf(rest) as unknown as { rows: { id: string }[] }[];
    expect(bands.flatMap((b) => b.rows).map((r) => r.id)).toEqual(["s-a"]);
  });

  it("draws one band named by key, with its row, and no way to move or remove it", () => {
    const html = thisDenHtml({
      den,
      status: { state: "running", name: "Acme agent" },
      worth: 0,
      t,
      esc,
      rowHtml,
    });
    expect(html).toContain('data-band="this-den"');
    expect(html).toContain("ag.band.thisDen");
    expect(html).toContain('data-row="s-server"');
    expect(html).not.toContain("data-sort-list");
    expect(html).not.toContain("draggable");
    expect(html).not.toContain('data-act="remove"');
    expect(html).not.toContain('data-act="pin"');
  });

  it("line 2 shows the Coach count and opens Coach, only when something is worth doing", () => {
    const base = { den, status: { state: "running" }, t, esc, rowHtml };
    const three = thisDenHtml({ ...base, worth: 3 });
    expect(three).toContain("data-coach-line");
    expect(three).toContain('href="/server-agent?tab=coach"');
    expect(three).toContain("ag.thisDen.coach(n=3)");
    for (const none of [0, null, undefined])
      expect(thisDenHtml({ ...base, worth: none })).not.toContain(
        "data-coach-line",
      );
  });

  it("never started: one line and Start, no row; Coach still shows", () => {
    const html = thisDenHtml({
      den: null,
      status: { state: "none", neverStarted: true, name: "Acme agent" },
      worth: 2,
      t,
      esc,
      rowHtml,
    });
    expect(html).toContain('data-band="this-den"');
    expect(html).toContain('data-state="never"');
    expect(html).toContain("ag.thisDen.never");
    expect(html).toContain('data-act="start-this-den"');
    expect(html).not.toContain("data-row=");
    expect(html).toContain('href="/server-agent?tab=coach"');
  });

  it("ran before and has no row: the same row, not running, with Start", () => {
    const html = thisDenHtml({
      den: null,
      status: {
        state: "none",
        neverStarted: false,
        kept: true,
        name: "Acme agent",
      },
      worth: 0,
      t,
      esc,
      rowHtml,
    });
    expect(html).toContain('data-band="this-den"');
    expect(html).toContain('data-state="off"');
    expect(html).toContain("ag.thisDen.offState");
    expect(html).not.toContain("ag.thisDen.neverState");
    expect(html).toContain('data-act="start-this-den"');
  });

  it("running, not read, or not known to be kept: no band", () => {
    for (const status of [
      { state: "running", neverStarted: false },
      { state: "none", neverStarted: false },
      { state: "none", kept: true },
      null,
    ])
      expect(
        thisDenHtml({ den: null, status, worth: 0, t, esc, rowHtml }),
      ).toBe("");
  });

  it("is drawn even when the status could not be read: the row stays first", () => {
    const html = thisDenHtml({ den, status: null, worth: 0, t, esc, rowHtml });
    expect(html).toContain('data-band="this-den"');
  });
});
