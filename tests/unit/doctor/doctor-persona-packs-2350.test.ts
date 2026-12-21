import { describe, expect, it } from "@jest/globals";
import { personaPacksRow } from "../../../src/doctor/doctor-persona-packs.js";

const cfg = (agents: unknown) => ({ environments: [], agents }) as never;

describe("2350: doctor says agents.persona_packs is deprecated", () => {
  it("names the path, the missing default pack and Hub starters, with a link", () => {
    const r = personaPacksRow(
      cfg({ persona_packs: ["personas", { path: "more", hooks: true }] }),
    );
    expect(r.checks).toHaveLength(1);
    const c = r.checks[0]!;
    expect(c.id).toBe("persona-packs");
    expect(c.code).toBe("persona_packs_deprecated");
    expect(c.status).toBe("warn");
    expect(c.settings).toBe("/settings?q=hub");
    expect(c.detail).toContain("personas");
    expect(c.detail).toContain("more");
    expect(r.lines.join("\n")).toContain("/settings?q=hub");
  });

  it("is absent with no persona_packs, an empty list or no config", () => {
    for (const c of [cfg({}), cfg({ persona_packs: [] }), cfg(undefined), null])
      expect(personaPacksRow(c)).toEqual({ checks: [], lines: [] });
  });

  it("is absent when persona_packs is not a list (the config check names that)", () => {
    expect(personaPacksRow(cfg({ persona_packs: "personas" }))).toEqual({
      checks: [],
      lines: [],
    });
  });
});
