import { afterEach, describe, expect, it, jest } from "@jest/globals";
import {
  listPersonas,
  resolveAgentsDeps,
} from "../../../src/agents/agent-ops.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  ORIGINS,
  originBadge,
} from "../../../src/ui/server/public/persona-ui.js";
import { cleanupRigs, keptPersonas, rig } from "./helpers/rig.js";

jest.setTimeout(30_000);
afterEach(cleanupRigs);

describe("2474: personas copied from an earlier install", () => {
  it("are listed with the origin code kept, never builtin", async () => {
    const r = await rig();
    keptPersonas(r.stateDir);
    const rows = listPersonas(resolveAgentsDeps(r.deps), "north");
    expect(rows.find((p) => p.id === "planner")?.origin).toBe("kept");
    expect(rows.filter((p) => p.origin === "builtin")).toEqual([]);
  });

  it("are not called builtin by the CLI", async () => {
    const r = await rig();
    keptPersonas(r.stateDir);
    r.out.length = 0;
    expect(await cmdAgents(["personas"], r.deps)).toBe(0);
    const lines = r.out.join("\n").split("\n");
    const planner = lines.find((l) => l.startsWith("planner"));
    expect(planner).toBeDefined();
    expect(planner).not.toContain("builtin");
  });

  it("get their own badge on the page", () => {
    expect(ORIGINS).toContain("kept");
    const g = globalThis as unknown as Record<string, unknown>;
    g.window = {};
    try {
      expect(originBadge({ origin: "kept" })).toContain("src-kept");
    } finally {
      delete g.window;
    }
  });
});
