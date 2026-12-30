import { afterEach, describe, expect, it } from "@jest/globals";
import { resolveAgentsDeps } from "../../../src/agents/agent-ops.js";
import { agentRestartAction } from "../../../src/agents/agent-restart-held.js";
import { policyFor } from "../../../src/approvals/approval-policy.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { cleanupRigs } from "../agents/helpers/rig.js";
import { agents, turn } from "../agents/helpers/stop-rig.js";
import { closeHeld, held } from "./helpers/held-roundtrip.js";

afterEach(async () => {
  await closeHeld();
  await cleanupRigs();
});

async function den(kind: "auto" | "ask") {
  const { r, ids } = await agents(2);
  for (const id of ids) turn(r, readRecord(r.stateDir, id)!.resumeToken!, true);
  const told: string[] = [];
  const h = await held(
    {
      agent_restart: agentRestartAction({
        deps: () => resolveAgentsDeps(r.deps),
        tell: (agent) => void told.push(agent),
      }),
    },
    r.stateDir,
    "north",
    {
      policy: (action) =>
        policyFor(action, {
          mode: "strict",
          install: { writes: { [action]: kind } },
        }),
    },
  );
  const args = { agents: ids.map((agent) => ({ agent, reason: "tools" })) };
  const started = r.made.length;
  return { r, ids, h, args, started };
}

describe("issue 3156: agent_restart through the approval queue", () => {
  it("ask: nothing restarts before the Allow, and one Allow covers the batch", async () => {
    const { r, ids, h, args, started } = await den("ask");
    const a = await h.ask("lead", "agent_restart", args);
    expect(a.state).toBe("pending");
    expect(h.queue.pending()).toHaveLength(1);
    expect(r.made.length).toBe(started);
    await h.allow(a.id);
    expect(h.queue.get(a.id)?.result).toEqual({
      ok: true,
      restarted: ids,
      afterTurn: [],
      notBack: [],
    });
    expect(r.made.length).toBe(started + 2);
  });

  it("auto: the batch restarts with no Allow", async () => {
    const { r, h, args, started } = await den("auto");
    const a = await h.ask("lead", "agent_restart", args);
    expect(a.state).toBe("done");
    expect(r.made.length).toBe(started + 2);
  });

  it("is a routine write, so a setting can lower it", () => {
    expect(policyFor("agent_restart", { mode: "strict" }).from).not.toContain(
      "CRITICAL",
    );
  });
});
