import { afterAll, describe, expect, it, jest } from "@jest/globals";

const refresh = jest.fn(async () => ({
  did: "no_update",
  plan: [] as unknown[],
}));
jest.mock("../../../src/agents/update-refresh.js", () => ({
  refreshAfterUpdate: refresh,
  skippedAudit: (
    jest.requireActual("../../../src/agents/restart-stale-support.js") as {
      skippedAudit: unknown;
    }
  ).skippedAudit,
}));
const CMD = "npm run dev";
const recorded: { detail?: string; outcome?: string; reason?: string }[] = [];
jest.mock("../../../src/logs-audit/audit.js", () => ({
  ...(jest.requireActual("../../../src/logs-audit/audit.js") as object),
  recordAction: (_a: unknown, x: (typeof recorded)[number]) =>
    void recorded.push(x),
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

  it("agents the refresh left to the person leave a refused audit line", async () => {
    refresh.mockClear();
    recorded.length = 0;
    refresh.mockResolvedValueOnce({
      did: "ran",
      plan: [
        {
          id: "ana",
          workspace: "north",
          state: "job",
          job: { command: CMD, minutes: 12 },
        },
      ],
    });
    const r = await rig();
    startAgentUpkeep(() => undefined, { agents: r.deps, delayMs: 0 });
    const end = Date.now() + 15_000;
    while (!recorded.some((x) => x.outcome === "refused") && Date.now() < end)
      await new Promise((x) => setTimeout(x, 50));
    const line = recorded.find((x) => x.outcome === "refused");
    expect(line?.detail?.includes("ana")).toBe(true);
    expect(line?.reason?.includes(CMD)).toBe(true);
  }, 20_000);
});
