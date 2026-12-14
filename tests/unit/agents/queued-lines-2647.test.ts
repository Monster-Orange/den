import { afterEach, describe, expect, it } from "@jest/globals";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import { SeenDeliveries } from "../../../src/hub-link/hub-delivery.js";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop.js";
import { tellLead } from "../../../src/ui/server/lead-routing.js";
import "../../../src/shared/agents/runtimes.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(cleanupRigs);

const LINE = "Den: line-2647 for the lead";

describe("issue 2647: a one-off line waits in the same queue as a notice", () => {
  it("nothing is typed while the lead is busy, and one copy once it is idle", async () => {
    const r = await rig();
    expect(
      await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
    ).toBe(0);
    await settle();
    const d = resolveAgentsDeps(r.deps);
    const pty = r.made[0];
    pty.echo = true;
    pty.emit("\x1b[2J\x1b[H❯ ");
    await settle();
    let state: "busy" | "idle" = "busy";
    const loop = new DeliveryLoop({
      hub: {
        stream: () => {
          throw Object.assign(new Error("no Hub"), { kind: "refused" });
        },
        list: async () => [],
        ack: async () => undefined,
      },
      agents: {
        state: async () => state,
        type: (id, text) => typeIntoAgent(d, id, text, { onDraft: "refuse" }),
      },
      owner: () => null,
      seen: new SeenDeliveries(path.join(r.dir, "seen.json")),
    });
    const before = pty.writes.length;
    const typed = () =>
      pty.writes.slice(before).filter((w) => w.toString().includes("line-2647"))
        .length;
    expect(
      await tellLead("planner", LINE, {
        stateDir: r.stateDir,
        relay: (dv) => loop.takeLocal(dv),
      }),
    ).toBe(true);
    await loop.pump();
    expect(typed()).toBe(0);
    state = "idle";
    await loop.pump();
    await settle();
    await loop.pump();
    expect(typed()).toBe(1);
  }, 60_000);
});
