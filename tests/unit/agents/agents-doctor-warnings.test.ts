import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { clearVersionCache } from "../../../src/shared/agents/runtime-search.js";
import { runtimeWarnings } from "../../../src/agents/runtime-rows.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

afterEach(async () => {
  clearVersionCache();
  await cleanupRigs();
});

const rows = async (r: Rig) => {
  const sessionTmpBase = path.join(r.dir, "tmp");
  fs.mkdirSync(sessionTmpBase, { recursive: true });
  await cmdAgents(["doctor", "--json"], {
    sessionTmpBase,
    ...r.deps,
    loginPath: async () => {},
    apiOnly: () => ({ services: [] }),
  });
  return (
    JSON.parse(r.out.join("\n")) as {
      runtimes: { id: string; warnings?: unknown }[];
    }
  ).runtimes;
};

describe("agents doctor --json: each runtime row's warnings", () => {
  it("every row has a warnings list, empty for an available runtime", async () => {
    const r = await rig();
    const list = await rows(r);
    expect(list.length).toBeGreaterThan(0);
    for (const row of list) expect(Array.isArray(row.warnings)).toBe(true);
    expect(list.find((x) => x.id === "den-claude")?.warnings).toEqual([]);
  });

  it("an unavailable runtime warns unavailable", async () => {
    const r = await rig();
    r.deps.env = { PATH: "/usr/bin:/bin", HOME: "/home/someone" };
    const list = await rows(r);
    expect(list.find((x) => x.id === "den-claude")?.warnings).toEqual([
      "unavailable",
    ]);
  });

  it("a quarantined chosen copy warns quarantined", () => {
    expect(runtimeWarnings({ available: true, quarantined: true })).toEqual([
      "quarantined",
    ]);
    expect(runtimeWarnings({ available: true })).toEqual([]);
    expect(runtimeWarnings({ available: false })).toEqual(["unavailable"]);
  });
});
