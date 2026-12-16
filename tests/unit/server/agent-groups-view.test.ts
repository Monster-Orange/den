import { describe, expect, it } from "@jest/globals";
import { byNeed } from "../../../src/ui/server/public/agent-bands.js";
import {
  byGroupSections,
  groupsLineHtml,
  groupsOffered,
  groupsViewHtml,
  viewSwitchHtml,
} from "../../../src/ui/server/public/agent-groups.js";

const t = (k: string, v: Record<string, unknown> = {}) =>
  `${k}${
    Object.keys(v).length
      ? `(${Object.entries(v)
          .map(([a, b]) => `${a}=${b}`)
          .join(",")})`
      : ""
  }`;

const row = (agent: string, extra: Record<string, unknown> = {}) => ({
  id: `s-${agent}`,
  kind: "agent",
  agent,
  workspace: "north",
  state: "running",
  ...extra,
});

const HUB = "https://hub.example.test/acme";
const OK = {
  state: "ok",
  rule: "advise",
  hub: HUB,
  groupsUrl: `${HUB}/groups`,
  groups: [
    {
      name: "Web Delivery",
      slug: "web-delivery",
      all: "web-delivery/all",
      address: "web-delivery/lead",
      lead: {
        name: "Web Review",
        kind: "agent",
        agentId: "review",
        here: true,
      },
      members: [
        {
          role: "planner",
          address: "web-delivery/planner",
          name: "Web Planner",
          kind: "agent",
          agentId: "planner",
          here: true,
        },
        {
          role: "review",
          address: "web-delivery/review",
          name: "Web Review",
          kind: "agent",
          agentId: "review",
          here: true,
        },
        {
          role: "solo",
          address: "web-delivery/solo",
          name: "Sam's Solo",
          kind: "agent",
          agentId: "solo",
        },
        {
          role: "owner",
          address: "web-delivery/owner",
          name: "Pat Example",
          kind: "person",
        },
      ],
      open: `${HUB}/groups/web-delivery`,
      compose: `${HUB}/groups/web-delivery?compose=1`,
    },
    {
      name: "Docs",
      slug: "docs",
      all: "docs/all",
      address: "docs/lead",
      lead: { name: "Pat Example", kind: "person", login: "pat" },
      members: [],
      open: `${HUB}/groups/docs`,
      compose: `${HUB}/groups/docs?compose=1`,
    },
  ],
};

const expectNoGroupButton = (h: string) => {
  expect(h).toContain('data-by="need" aria-pressed="true"');
  expect(h).toContain('data-by="project" aria-pressed="false"');
  expect(h).not.toContain('data-by="group"');
};

describe("issue 750: without Hub's groups, one line and no group UI", () => {
  it("hub.groups off, or a Hub with no groups: no line, no By group, no group view", () => {
    const off = { state: "off" };
    expect(groupsLineHtml(off, t)).toBe("");
    expect(groupsOffered(off)).toBe(false);
    expectNoGroupButton(viewSwitchHtml(off, "group", t));
  });

  it("no Hub connected: Groups come with Den Hub, with Connect Den Hub", () => {
    const read = { state: "none" };
    expect(groupsOffered(read)).toBe(false);
    const h = groupsLineHtml(read, t);
    expect(h).toContain("ag.grp.noHub");
    expect(h).toContain('href="/settings#agents.hub"');
    expect(h).toContain("ag.grp.connect");
    expectNoGroupButton(viewSwitchHtml(read, "group", t));
  });

  it("GR-T19: 403 groups_not_in_plan: not in the plan, with Open Hub", () => {
    const h = groupsLineHtml({ state: "unavailable", hub: HUB }, t);
    expect(h).toContain("ag.grp.notInPlan");
    expect(h).toContain(`href="${HUB}" target="_blank"`);
    expect(h).toContain("ag.grp.openHub");
    expect(h).not.toContain("ag.grp.noHub");
    expectNoGroupButton(viewSwitchHtml({ state: "unavailable" }, "group", t));
  });

  it("GR-T19: any other 403: a guest, with no button", () => {
    const h = groupsLineHtml({ state: "refused" }, t);
    expect(h).toContain("ag.grp.guest");
    expect(h).not.toMatch(/<a |<button/);
    expectNoGroupButton(viewSwitchHtml({ state: "refused" }, "group", t));
  });

  it("no answer or a 5xx: Can't reach Den Hub, with Try again", () => {
    for (const state of ["unreachable", "rejected"]) {
      const h = groupsLineHtml({ state }, t);
      expect(h).toContain("ag.grp.unreachable");
      expect(h).toContain('data-act="groups-retry"');
      expect(h).toContain("ag.grp.retry");
    }
  });

  it("not read yet: nothing at all", () => {
    expect(groupsLineHtml(null, t)).toBe("");
    expectNoGroupButton(viewSwitchHtml(null, "group", t));
  });

  it("Hub's groups: no line, and the switch", () => {
    expect(groupsLineHtml(OK, t)).toBe("");
    expect(groupsOffered(OK)).toBe(true);
    const s = viewSwitchHtml(OK, "group", t);
    expect(s).toContain('data-by="need" aria-pressed="false"');
    expect(s).toContain('data-by="project" aria-pressed="false"');
    expect(s).toContain('data-by="group" aria-pressed="true"');
    expect(s).toContain("ag.by.project");
    expect(s).toContain("ag.by.group");
  });
});

describe("issue 750 (GR-T12): By group", () => {
  const rows = [
    row("planner"),
    row("review"),
    row("solo"),
    {
      id: "sh-1",
      kind: "session",
      label: "zsh",
      workspace: "north",
      state: "running",
    },
  ];

  it("this Den's own members, lead first; the rest Not in a group", () => {
    const s = byGroupSections(rows, OK.groups);
    expect(
      s.groups.map((g: { group: { slug: string }; rows: { id: string }[] }) => [
        g.group.slug,
        g.rows.map((r) => r.id),
      ]),
    ).toEqual([
      ["web-delivery", ["s-review", "s-planner"]],
      ["docs", []],
    ]);
    expect(s.none.map((r: { id: string }) => r.id)).toEqual(["s-solo", "sh-1"]);
  });

  it("the kit header per group: lead marked, opens in Hub, Message group", () => {
    const h = groupsViewHtml(rows, OK.groups, {
      t,
      rowHtml: (r: { id: string }) => `<row ${r.id}>`,
      groupsUrl: OK.groupsUrl,
    });
    expect(h).toContain('class="den-grph" data-group="web-delivery"');
    expect(h).toContain(`href="${HUB}/groups/web-delivery" target="_blank"`);
    expect(h).toContain("ag.grp.lead(name=Web Review)");
    expect(h).toContain(
      `href="${HUB}/groups/web-delivery?compose=1" target="_blank"`,
    );
    expect(h).toContain("ag.grp.message");
    const notIn = h.indexOf("ag.grp.notIn");
    expect(notIn).toBeGreaterThan(h.indexOf('data-group="docs"'));
    expect(h.indexOf("<row s-solo>")).toBeGreaterThan(notIn);
    expect(h.indexOf("<row s-review>")).toBeLessThan(
      h.indexOf("<row s-planner>"),
    );
    expect(h).not.toContain("ag.grp.noGroups");
  });

  it("Hub has no groups: No groups yet, with Open Groups in Hub", () => {
    const h = groupsViewHtml(rows, [], {
      t,
      rowHtml: (r: { id: string }) => `<row ${r.id}>`,
      groupsUrl: OK.groupsUrl,
    });
    expect(h).toContain("ag.grp.noGroups");
    expect(h).toContain(`href="${HUB}/groups" target="_blank"`);
    expect(h).toContain("ag.grp.openGroups");
    expect(h).toContain("<row s-planner>");
  });

  it("groups with no member on this Den fold under a collapsed Other groups (N)", () => {
    const h = groupsViewHtml(rows, OK.groups, {
      t,
      rowHtml: (r: { id: string }) => `<row ${r.id}>`,
      groupsUrl: OK.groupsUrl,
    });
    const other = h.indexOf("data-groups-other");
    expect(other).toBeGreaterThan(-1);
    expect(h).toContain("ag.grp.other(n=1)");
    expect(h).toContain("<details data-groups-other>");
    expect(h.indexOf('data-group="web-delivery"')).toBeLessThan(other);
    expect(h.indexOf('data-group="docs"')).toBeGreaterThan(other);
    expect(h.indexOf("data-group-none")).toBeGreaterThan(
      h.indexOf('data-group="docs"'),
    );
  });

  it("Other groups renders open once it was opened, closed otherwise", () => {
    const opts = {
      t,
      rowHtml: (r: { id: string }) => `<row ${r.id}>`,
      groupsUrl: OK.groupsUrl,
    };
    expect(
      groupsViewHtml(rows, OK.groups, { ...opts, otherOpen: true }),
    ).toContain("<details data-groups-other open>");
    expect(groupsViewHtml(rows, OK.groups, opts)).toContain(
      "<details data-groups-other>",
    );
  });

  it("no foreign groups: no Other groups control", () => {
    const h = groupsViewHtml(rows, [OK.groups[0]], {
      t,
      rowHtml: (r: { id: string }) => `<row ${r.id}>`,
      groupsUrl: OK.groupsUrl,
    });
    expect(h).not.toContain("data-groups-other");
  });
});

describe("By need, By project, By group (issues 773 and 750)", () => {
  const rows = [
    row("idle-b", { attn: "idle" }),
    row("working-a", { attn: "working" }),
    row("needs-c", { waiting: true, waitingWhy: "allow" }),
    row("done-d", { attn: "done" }),
  ];
  const ids = (xs: { id?: unknown }[]) => xs.map((r) => r.id);

  it("the switch: By need, By project, By group, in that order", () => {
    for (const by of ["need", "project", "mine", "group"]) {
      const s = viewSwitchHtml(OK, by, t);
      expect([...s.matchAll(/data-by="(\w+)"/g)].map((m) => m[1])).toEqual([
        "need",
        "project",
        "mine",
        "group",
      ]);
      expect(s).toContain(`data-by="${by}" aria-pressed="true"`);
      expect(s).toContain("ag.by.need");
    }
  });

  it("without Hub's groups, a By group choice shows By need pressed", () => {
    expectNoGroupButton(viewSwitchHtml({ state: "off" }, "group", t));
    expect(viewSwitchHtml({ state: "off" }, "project", t)).toContain(
      'data-by="project" aria-pressed="true"',
    );
  });

  it("byNeed: one list in the bands' order (needs you, done, working, idle)", () => {
    expect(ids(byNeed(rows))).toEqual([
      "s-needs-c",
      "s-done-d",
      "s-working-a",
      "s-idle-b",
    ]);
  });

  it("By group sorts each group's agents, and Not in a group, by need", () => {
    const groups = [
      {
        slug: "team",
        name: "Team",
        members: ["idle-b", "needs-c"].map((agentId) => ({
          kind: "agent",
          agentId,
          here: true,
        })),
      },
    ];
    const h = groupsViewHtml(rows, groups, {
      t,
      rowHtml: (r: { id: string }) => `<i data-row="${r.id}"></i>`,
      groupsUrl: "",
      order: (xs: never[]) => byNeed(xs),
    });
    const order = [...h.matchAll(/data-row="([^"]+)"/g)].map((m) => m[1]);
    expect(order).toEqual(["s-needs-c", "s-idle-b", "s-done-d", "s-working-a"]);
  });
});
