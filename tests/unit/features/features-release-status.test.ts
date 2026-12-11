import { describe, expect, it, jest } from "@jest/globals";

import { READ_TOOLS } from "../../../src/mcp/read-tools.js";

let mockReleases = false;
jest.mock("../../../src/shared/den-config.js", () => ({
  ...(jest.requireActual("../../../src/shared/den-config.js") as object),
  readFeatures: () => ({ verify: false, releases: mockReleases }),
}));

const asked: string[] = [];
const api = {
  get: async (p: string) => {
    asked.push(p);
    if (p === "/api/server-agent/update")
      return { update: { state: "good", doctor: {}, pin: {} } };
    return { rows: [p] };
  },
};

const run = async (on: boolean, scope?: object) => {
  mockReleases = on;
  asked.length = 0;
  const tool = READ_TOOLS.find((t) => t.name === "release_status")!;
  return (await tool.run({ env: "beta" }, { api, scope, cfg: {} } as never)) as Record<
    string,
    unknown
  >;
};

describe("issue 2486: release_status", () => {
  it("off: only denUpdate, and no release route is asked", async () => {
    const r = await run(false);
    expect(Object.keys(r)).toEqual(["denUpdate"]);
    expect(r.denUpdate).toMatchObject({ state: "good" });
    expect(asked).toEqual(["/api/server-agent/update"]);
  });

  it("on: the runs, the version table and denUpdate", async () => {
    const r = await run(true);
    expect(Object.keys(r).sort()).toEqual(["denUpdate", "runs", "status"]);
  });

  it("a project's agent never gets denUpdate", async () => {
    expect(await run(false, { project: "north" })).toEqual({});
    expect(Object.keys(await run(true, { project: "north" })).sort()).toEqual([
      "runs",
      "status",
    ]);
  });
});
