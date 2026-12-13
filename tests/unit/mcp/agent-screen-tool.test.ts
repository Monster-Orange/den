import { describe, expect, it } from "@jest/globals";
import { assertAllowedRequest, type DenApi } from "../../../src/ui/mcp/api.js";
import { callTool, toolsFor } from "../../../src/mcp/tools.js";

const cfg = {
  actions: [],
  runTestsEnvs: ["local" as const],
  logsRemote: false,
  approvals: true,
};

describe("issue 2583: the agent_screen tool", () => {
  it("is a read tool that only reads", async () => {
    expect(toolsFor(cfg).map((t) => t.name)).toContain("agent_screen");
    const asked: string[] = [];
    const api: DenApi = {
      baseUrl: "http://localhost:7777",
      async get(path, query = {}, method = "GET") {
        assertAllowedRequest(method, path, query);
        asked.push(`${method} ${path}?agent=${String(query.agent)}`);
        return { ok: true };
      },
      async stream() {
        throw new Error("no stream here");
      },
    };
    const res = await callTool(
      "agent_screen",
      { agent: "scout" },
      {
        api,
        cfg,
        cli: "acme",
      },
    );
    expect(res.isError).toBe(false);
    expect(asked).toEqual(["GET /api/agents/screen?agent=scout"]);
    expect(() =>
      assertAllowedRequest("POST", "/api/agents/screen", {}),
    ).toThrow();
  });
});
