import { afterEach, describe, expect, it } from "@jest/globals";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import { SeenDeliveries } from "../../../src/hub-link/hub-delivery.js";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop.js";
import { tellBack } from "../../../src/updates/server-restart.js";
import { tellLead } from "../../../src/ui/server/lead-routing.js";
import "../../../src/shared/agents/runtimes.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(cleanupRigs);

const LINE = "Den: line-2647 for the lead";

describe("issue 2647: a one-off line waits in the same queue as a notice", () => {
  it("nothing is typed while the lead is busy, and one copy once it is idle, after a restart too", async () => {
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
    const started = () =>
      new DeliveryLoop({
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
    const loop = started();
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
    const restarted = started();
    state = "idle";
    await restarted.pump();
    await settle();
    await restarted.pump();
    expect(typed()).toBe(1);
  }, 60_000);
});

describe("issue 2647: a restart line is never typed into a busy agent", () => {
  async function run(queued: boolean[], states: string[]) {
    let clock = 0;
    const typed: string[] = [];
    const handed: string[] = [];
    const told = await tellBack("line-2647", {
      state: async () => (states.shift() ?? "busy") as never,
      type: async (t) => {
        typed.push(t);
        return true;
      },
      queue: async (t) => {
        handed.push(t);
        return queued.shift() ?? false;
      },
      waitMs: 2000,
      pollMs: 1000,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    });
    return { told, typed, handed };
  }

  it("still busy when the wait ends: handed to the queue, not typed", async () => {
    expect(await run([true], [])).toEqual({
      told: "told",
      typed: [],
      handed: ["line-2647"],
    });
  });

  it("no queue can take it: it waits for idle", async () => {
    expect(await run([], ["busy", "busy", "busy", "idle"])).toMatchObject({
      told: "told",
      typed: ["line-2647"],
    });
  });
});
