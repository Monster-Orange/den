import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";

interface Row {
  clause: string;
  ok: boolean | null;
}

function gate(result: unknown): { rows: Row[]; groupUi: string } {
  const js = `
    const g = await import("./gate/750.mjs");
    const rows = g.expect([{ cell: {}, result: ${JSON.stringify(result)} }]);
    process.stdout.write(JSON.stringify({ rows: rows.slice(0, 6), groupUi: g.GROUP_UI }));
  `;
  const r = spawnSync("node", ["--input-type=module", "-e", js], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    cwd: process.cwd(),
    encoding: "utf-8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
}

const HUB = "https://hub.example.test/acme";
const FIVE = [
  ["need", "false"],
  ["project", "false"],
  ["mine", "false"],
  ["group", "true"],
];
const groups = (sw: string[][]) => ({
  switch: sw,
  lead: "★Lead: Gate Member",
  leadMark: true,
  nameHref: `${HUB}/groups/g750-group`,
  nameTarget: "_blank",
  sideScroll: false,
});
const lines = (groupUi: number) => ({
  none: {
    note: "groups-hub",
    link: "/settings#agents.hub",
    lands: true,
    groupUi,
  },
  unavailable: { note: "groups-plan", link: HUB, groupUi },
  refused: { note: "groups-guest", link: null, groupUi },
});

describe("issue 750: the agents page's view switch has more views than project and group", () => {
  it("By group pressed with By project beside it passes, whatever other views the switch has", () => {
    const { rows } = gate({ tag: "chromium-1280", groups: groups(FIVE) });
    expect(rows[0].ok).toBe(true);
  });

  it("no By project beside By group fails", () => {
    const sw = FIVE.filter(([k]) => k !== "project");
    expect(gate({ tag: "chromium-1280", groups: groups(sw) }).rows[0].ok).toBe(
      false,
    );
  });

  it("By group not pressed fails", () => {
    const sw = FIVE.map(([k]) => [k, String(k === "need")]);
    expect(gate({ tag: "chromium-1280", groups: groups(sw) }).rows[0].ok).toBe(
      false,
    );
  });

  it("group UI is the By group button and group sections, never the view switch itself", () => {
    const { groupUi } = gate({ tag: "chromium-1280" });
    const parts = groupUi.split(",").map((s) => s.trim());
    expect(parts).toEqual(
      expect.arrayContaining([
        '[data-by-switch] [data-by="group"]',
        "[data-group]",
        "[data-group-none]",
      ]),
    );
    expect(parts).not.toContain("[data-by-switch]");
  });

  it("the no-Hub, plan and guest lines pass with no group UI, and fail with any", () => {
    const ok = gate({ tag: "chromium-1280", lines: lines(0) }).rows;
    expect([ok[4].ok, ok[5].ok]).toEqual([true, true]);
    const bad = gate({ tag: "chromium-1280", lines: lines(1) }).rows;
    expect([bad[4].ok, bad[5].ok]).toEqual([false, false]);
  });
});
