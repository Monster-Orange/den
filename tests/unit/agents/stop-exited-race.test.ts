import { afterEach, describe, expect, it } from "@jest/globals";
import { readRecord } from "../../../src/shared/agents/records.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { resolveAgentsDeps, stopAgent } from "../../../src/agents/agent-ops.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

function exitBeforeKill(r: Rig): void {
  const connect = r.deps.connect!;
  r.deps.connect = async () => {
    const c = await connect();
    const kill = c.kill.bind(c);
    c.kill = async (...args: Parameters<typeof c.kill>) => {
      for (const p of r.made) p.exit(0);
      await settle(50);
      return kill(...args);
    };
    return c;
  };
}

describe("stop: the agent exits between Den's look and its kill", () => {
  it("is a success: the record says stopped, and nothing throws", async () => {
    const r = await rig();
    expect(
      await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
    ).toBe(0);
    exitBeforeKill(r);
    const d = resolveAgentsDeps(r.deps);
    const out = await stopAgent(d, "planner", "north", { wait: true });
    expect(out.stillStopping).toBeUndefined();
    expect(readRecord(r.stateDir, "planner")?.stoppedAt).toEqual(
      expect.any(String),
    );
  });
});
