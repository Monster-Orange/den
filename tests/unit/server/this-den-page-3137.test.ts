import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { catalogOf } from "./helpers/en-catalog.js";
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
  });

  it("a stopped Den agent that ran before is not 'never'", () => {
    const v = serverAgentView({ ...never, state: "stopped" });
    expect(v.body).not.toContain('data-note="never"');
  });
});

describe("3137: the words are keys in en, es and ja", () => {
  const KEYS = [
    "ag.band.thisDen",
    "ag.thisDen.coach",
    "ag.thisDen.never",
    "ag.thisDen.start",
    "sa.never",
  ];
  for (const l of ["en", "es", "ja"])
    it(`${l} has every key`, () => {
      const cat = catalogOf(l);
      expect(KEYS.filter((k) => cat[k] === undefined)).toEqual([]);
    });
});
