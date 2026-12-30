import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";

const g = globalThis as unknown as { window?: unknown };
const had = g.window;
beforeAll(() => {
  g.window = {
    denShell: {
      t: (k: string, v?: Record<string, unknown>) =>
        `[${k}${v ? `:${Object.values(v).join("|")}` : ""}]`,
    },
  };
});
afterAll(() => {
  g.window = had;
});

const item = (more: Record<string, unknown>) => ({
  kind: "gate_overrun",
  id: "cpu-1",
  slot: "cpu",
  who: "den · north · agent:coder",
  label: "full check",
  since: "2026-12-16T06:00:00.000Z",
  estimateMin: 2,
  overMin: 3,
  ...more,
});

async function rowOf(w: Record<string, unknown>): Promise<string> {
  const { bellHtml } = await import("../../../src/ui/server/public/bell.js");
  return bellHtml({ groups: [], unread: 0, waiting: [w] });
}

describe("issue 2789: the bell row for an overdue slot", () => {
  it("a padded run is worded with what was asked and the usual time", async () => {
    const h = await rowOf(item({ askedMin: 20 }));
    expect(h).toMatch(/\[bell\.go\.subUsual:[^\]|]*\|20\|2\|3\]/);
    expect(h).not.toContain("[bell.go.sub:");
  });

  it("a run that isn't padded keeps the one estimate", async () => {
    const h = await rowOf(item({ estimateMin: 12, overMin: 13 }));
    expect(h).toMatch(/\[bell\.go\.sub:[^\]|]*\|12\|12\|13\]/);
    expect(h).not.toContain("subUsual");
  });
});
