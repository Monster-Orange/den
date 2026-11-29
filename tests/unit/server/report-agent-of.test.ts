import { describe, expect, it } from "@jest/globals";
import { reportAgentOf } from "../../../src/ui/server/report-routes.js";

describe("who a report comes from", () => {
  it("an agent's token: its bare id, the one its drafts are saved under", () => {
    expect(
      reportAgentOf(
        {
          kind: "agent",
          actor: "agent:be-dev",
          workspace: "north",
          grants: [],
          session: { name: "be-dev" },
        },
        null,
      ),
    ).toBe("be-dev");
  });

  it("a claim with no agent token (the fixture person): never the person, never an object", () => {
    const v = reportAgentOf(null, {
      kind: "agent",
      client: "fixture",
      clientVersion: "-",
      mcpPid: null,
      session: "",
      unverified: true,
    });
    expect(typeof v).toBe("string");
    expect(v).not.toMatch(/object/);
    expect(v).toBeTruthy();
  });

  it("nobody but the person: null", () => {
    expect(reportAgentOf(null, null)).toBeNull();
  });
});
