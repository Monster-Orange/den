import { afterEach, describe, expect, it } from "@jest/globals";
import { resolveAgentsDeps } from "../../../src/agents/agent-ops.js";
import { agentStopAction } from "../../../src/agents/agent-stop-held.js";
import type { ApprovalQueue } from "../../../src/approvals/approvals.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { cleanupRigs } from "../agents/helpers/rig.js";
import { agents, turn } from "../agents/helpers/stop-rig.js";
import { closeHeld, held } from "./helpers/held-roundtrip.js";

afterEach(async () => {
  await closeHeld();
  await cleanupRigs();
});

async function den(n: number) {
  const { r, ids } = await agents(n);
  for (const id of ids) turn(r, readRecord(r.stateDir, id)!.resumeToken!, true);
  const holder: { queue?: ApprovalQueue } = {};
  const den = await held(
    {
      agent_stop: agentStopAction(
        () => holder.queue,
        () => resolveAgentsDeps(r.deps),
      ),
    },
    r.stateDir,
    "north",
  );
  holder.queue = den.queue;
  const ask = (asker: string, args: Record<string, unknown>) =>
    den.ask(asker, "agent_stop", args);
  return { r, ids, queue: den.queue, ask, allow: den.allow };
}

describe("issue 2340: agent_stop from the ask, through the Allow, to the run", () => {
  for (const remove of [false, true])
    it(`an allowed batch of two stops both (remove: ${remove})`, async () => {
      const { r, ids, queue, ask, allow } = await den(2);
      const held = await ask("lead", {
        agents: ids.map((agent) => ({ agent, reason: "merged" })),
        remove,
      });
      expect(held.state).toBe("pending");
      await allow(held.id);
      expect(queue.get(held.id)?.result).toEqual({
        ok: true,
        stopped: ids,
        removed: remove ? ids : [],
        afterTurn: [],
        failed: [],
      });
      for (const id of ids) {
        const rec = readRecord(r.stateDir, id);
        if (remove) expect(rec).toBeNull();
        else expect(rec?.stoppedAt).toBeTruthy();
      }
    });

  it("a worker naming only itself is stopped and removed with no Allow", async () => {
    const { r, ids, queue, ask } = await den(1);
    const done = await ask(ids[0], {
      agents: [{ agent: ids[0], reason: "merged" }],
      remove: true,
    });
    expect(done.state).toBe("done");
    expect(queue.get(done.id)?.result).toMatchObject({
      ok: true,
      removed: ids,
      failed: [],
    });
    expect(readRecord(r.stateDir, ids[0])).toBeNull();
  });
});
