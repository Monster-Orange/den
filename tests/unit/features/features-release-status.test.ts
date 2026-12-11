import { describe, expect, it } from "@jest/globals";

import { READ_TOOLS } from "../../../src/mcp/read-tools.js";

const asked: string[] = [];
const api = {
  get: async (p: string) => {
    asked.push(p);
    if (p === "/api/server-agent/update")
      return { update: { state: "good", doctor: {}, pin: {} } };
    return {};
  },
};

const status = async (releases: boolean, scope?: object) => {
  asked.length = 0;
  const tool = READ_TOOLS.find((t) => t.name === "status")!;
  const cfg = { features: { verify: false, releases } };
  return (await tool.run({}, { api, scope, cfg } as never)) as Record<
    string,
    unknown
  >;
};

describe("issue 2486: Den's last update with Releases off", () => {
  it("off: status carries denUpdate for the whole Den", async () => {
    const r = await status(false);
    expect(r.denUpdate).toMatchObject({ state: "good" });
    expect(asked).toContain("/api/server-agent/update");
  });

  it("on: status leaves it to release_status", async () => {
    expect(await status(true)).not.toHaveProperty("denUpdate");
    expect(asked).not.toContain("/api/server-agent/update");
  });

  it("a project's agent never gets denUpdate", async () => {
    const r = await status(false, { workspace: "north", actor: "agent:x" });
    expect(r).not.toHaveProperty("denUpdate");
    expect(asked).not.toContain("/api/server-agent/update");
  });
});
