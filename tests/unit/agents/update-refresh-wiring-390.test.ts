import { afterAll, describe, expect, it, jest } from "@jest/globals";

const refresh = jest.fn(async () => ({ did: "no_update", plan: [] }));
jest.mock("../../../src/agents/update-refresh.js", () => ({
  refreshAfterUpdate: refresh,
  skippedAudit: () => [],
}));

import { startAgentUpkeep } from "../../../src/agents/agent-upkeep.js";
import { cleanupRigs, rig } from "./helpers/rig.js";

afterAll(cleanupRigs);

describe("issue 390: Den's start runs the refresh", () => {
  it("startAgentUpkeep calls it once the agents are back", async () => {
    const r = await rig();
    startAgentUpkeep(() => undefined, { agents: r.deps, delayMs: 0 });
    const end = Date.now() + 15_000;
    while (!refresh.mock.calls.length && Date.now() < end)
      await new Promise((x) => setTimeout(x, 50));
    expect(refresh).toHaveBeenCalledTimes(1);
  }, 20_000);
});
