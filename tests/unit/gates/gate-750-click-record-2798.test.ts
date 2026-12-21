import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";

interface Click {
  urlOk: boolean;
  urlMs: number;
  rowOk: boolean;
  rowMs: number;
  url: string;
  open: boolean;
  pane: string | null;
}
interface Row {
  ok: boolean | null;
  detail: string;
  evidence: string[];
}

const HUB = "https://hub.example.test/acme";

function noneRow(lands: boolean, click?: Click): Row {
  const result = {
    tag: "chromium-1280",
    lines: {
      none: {
        note: "groups-hub",
        text: "Groups come with Den Hub.",
        link: "/settings#agents.hub",
        lands,
        groupUi: 0,
        byProject: 0,
        ...(click ? { click } : {}),
      },
      unavailable: { note: "groups-plan", link: HUB, groupUi: 0 },
      refused: { note: "groups-guest", link: null, groupUi: 0 },
    },
  };
  const js = `
    const g = await import("./gate/750.mjs");
    const rows = g.expect([{ cell: {}, result: ${JSON.stringify(result)} }]);
    process.stdout.write(JSON.stringify(rows[4]));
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

const stuck: Click = {
  urlOk: false,
  urlMs: 15003,
  rowOk: false,
  rowMs: 15001,
  url: "http://127.0.0.1:1/agents",
  open: false,
  pane: null,
};

describe("issue 2798: check 750 records what the Connect Den Hub click led to", () => {
  it("a click that never opened Settings keeps failing, and the detail carries both waits, the dialog and the pane", () => {
    const row = noneRow(false, stuck);
    expect(row.ok).toBe(false);
    expect(row.detail).toContain("urlOk=false");
    expect(row.detail).toContain("urlMs=15003");
    expect(row.detail).toContain("rowOk=false");
    expect(row.detail).toContain("rowMs=15001");
    expect(row.detail).toContain("open=false");
    expect(row.detail).toContain("pane=none");
    expect(row.detail).toContain("url=http://127.0.0.1:1/agents");
  });

  it("the evidence lists a shot taken after the click, for this cell", () => {
    expect(noneRow(false, stuck).evidence).toContain(
      "line-none-click-chromium-1280",
    );
  });

  it("a click that landed on the Hub pane passes and records the same keys", () => {
    const row = noneRow(true, {
      urlOk: true,
      urlMs: 240,
      rowOk: true,
      rowMs: 520,
      url: "http://127.0.0.1:1/?settings=hub",
      open: true,
      pane: "hub",
    });
    expect(row.ok).toBe(true);
    expect(row.detail).toContain("pane=hub");
    expect(row.detail).toContain("urlMs=240");
  });

  it("no click record (the link was missing) does not break the row", () => {
    const row = noneRow(false);
    expect(row.ok).toBe(false);
    expect(row.detail).not.toContain("urlMs=");
  });
});
