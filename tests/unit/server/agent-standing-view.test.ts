import { describe, expect, it } from "@jest/globals";
import {
  standingOffered,
  standingViewHtml,
  whyKeys,
} from "../../../src/ui/server/public/agent-standing.js";

const t = (key: string) => `[${key}]`;
const rowHtml = (r: { agent: string }) => `<button data-id="${r.agent}"></button>`;
const agent = (id: string, more: object = {}) => ({
  kind: "agent",
  agent: id,
  workspace: "north",
  ...more,
});
const rows = [
  agent("rev", { standing: true, sessionNo: 7 }),
  agent("worker-214"),
  agent("lead", { standing: true, sessionNo: 4, poc: true }),
];
const groups = [
  {
    name: "Delivery",
    lead: { kind: "agent", agentId: "lead", here: true },
    members: [{ kind: "agent", agentId: "rev", here: true, role: "reviewer" }],
  },
];
const ids = (html: string, section: string) => {
  const part = html.split(`data-standing-section="`).find((p) =>
    p.startsWith(`${section}"`),
  );
  return [...(part ?? "").matchAll(/data-id="([^"]+)"/g)].map((m) => m[1]);
};

describe("issue 2435: the Standing view of the Agents list", () => {
  it("is offered only when an agent here is standing", () => {
    expect(standingOffered(rows)).toBe(true);
    expect(standingOffered([agent("worker-214")])).toBe(false);
  });

  it("puts standing agents apart from workers, the point of contact first", () => {
    const html = standingViewHtml(rows, { t, rowHtml, groups });
    expect(ids(html, "standing")).toEqual(["lead", "rev"]);
    expect(ids(html, "workers")).toEqual(["worker-214"]);
    expect(html).toContain('data-sessions="4"');
  });

  it("says why each one stays", () => {
    expect(whyKeys(rows[2]!, groups)).toEqual([
      ["ag.why.poc"],
      ["ag.why.lead", { group: "Delivery" }],
    ]);
    expect(whyKeys(rows[0]!, groups)).toEqual([
      ["ag.why.member", { role: "reviewer" }],
    ]);
    expect(whyKeys(agent("design"), undefined)).toEqual([["ag.why.persona"]]);
  });

  it("opens an agent's earlier sessions, newest first, with why each ended", () => {
    const closed = standingViewHtml(rows, { t, rowHtml, groups });
    expect(closed).not.toContain("data-session-n");
    const html = standingViewHtml(rows, {
      t,
      rowHtml,
      groups,
      open: new Set(["north/lead"]),
      history: {
        "north/lead": [
          { n: 1, why: "compactions" },
          { n: 2, why: "daily" },
          { n: 3 },
        ],
      },
    });
    expect(
      [...html.matchAll(/data-session-n="(\d+)" data-end="([^"]*)"/g)].map(
        (m) => [m[1], m[2]],
      ),
    ).toEqual([
      ["3", ""],
      ["2", "daily"],
      ["1", "compactions"],
    ]);
  });
});
