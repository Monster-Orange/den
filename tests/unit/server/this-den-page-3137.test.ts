import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { catalogOf } from "./helpers/en-catalog.js";
import { thisDenHtml } from "../../../src/ui/server/public/agent-this-den.js";
import { serverAgentView } from "../../../src/ui/server/public/server-agent-page.js";

const g = globalThis as unknown as { window?: unknown };
const had = g.window;
beforeAll(() => {
  g.window = {
    denShell: { t: (k: string) => `[${k}]` },
  };
});
afterAll(() => {
  g.window = had;
});

const never = {
  name: "Acme agent",
  id: "server",
  scope: "den-server",
  persona: "server",
  fresh: false,
  runtime: { id: "den-claude", label: "Claude Code" },
  runtimes: [
    { id: "den-claude", available: true, denTools: true, usable: true },
  ],
  state: "none",
  neverStarted: true,
  manual: [],
};

describe("3137: the Den agent's page when it was never started", () => {
  it("says so in one line with Start, and does not start by itself", () => {
    const v = serverAgentView(never);
    expect(v.autoStart).toBe(false);
    expect(v.body).toContain('data-note="never"');
    expect(v.body).toContain("sa.never");
    expect(v.body).toContain('data-act="start"');
    expect(v.terminal).toBeNull();
    expect(v.body).not.toContain('data-act="fresh"');
  });

  it("a removed Den agent is not 'never' (issue 2753)", () => {
    const v = serverAgentView({ ...never, neverStarted: false });
    expect(v.body).toContain('data-note="idle"');
    expect(v.body).not.toContain('data-note="never"');
    expect(v.autoStart).toBe(false);
    const row = thisDenHtml({
      den: null,
      status: { state: "none", neverStarted: false, name: "Acme agent" },
      worth: 0,
      t: (k: string) => k,
      esc: (x: string) => x,
      rowHtml: () => "",
    });
    expect(row).toBe("");
  });

  it("a stopped Den agent that ran before is not 'never'", () => {
    const v = serverAgentView({ ...never, state: "stopped" });
    expect(v.body).not.toContain('data-note="never"');
    expect(v.body).toContain('data-act="fresh"');
  });
});

describe("3137: the never-started row in Agents", () => {
  it("names the agent, says it never started, what it does, and Start", () => {
    const html = thisDenHtml({
      den: null,
      status: { state: "none", neverStarted: true, name: "Acme agent" },
      worth: 0,
      t: (k: string) => `[${k}]`,
      esc: (x: string) => x,
      rowHtml: () => "",
    });
    for (const part of [
      "Acme agent",
      "[ag.thisDen.neverState]",
      "[ag.thisDen.what]",
      'data-act="start-this-den"',
    ])
      expect(html).toContain(part);
  });
});

describe("3137: the words are keys in en, es and ja", () => {
  const KEYS = [
    "ag.band.thisDen",
    "ag.thisDen.coach",
    "ag.thisDen.neverState",
    "ag.thisDen.what",
    "ag.thisDen.start",
    "sa.never",
  ];
  for (const l of ["en", "es", "ja"])
    it(`${l} has every key`, () => {
      const cat = catalogOf(l);
      expect(KEYS.filter((k) => cat[k] === undefined)).toEqual([]);
    });
});
