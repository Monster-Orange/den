import { afterEach, describe, expect, it } from "@jest/globals";
import * as path from "path";
import {
  agentInputState,
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import { runAgentRestart } from "../../../src/agents/agent-restart-cli.js";
import {
  embedDelivery,
  SeenDeliveries,
} from "../../../src/hub-link/hub-delivery.js";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { cleanupRigs, settle } from "./helpers/rig.js";
import { agents, turn } from "./helpers/stop-rig.js";

afterEach(cleanupRigs);

const MESSAGE = "relayed: please summarize the open tickets";

describe("issue 3156: a message waiting when an agent restarts", () => {
  it("is typed once, into the restarted agent", async () => {
    const { r, ids } = await agents(1);
    const id = ids[0];
    const token = readRecord(r.stateDir, id)!.resumeToken!;
    turn(r, token, false);
    const d = resolveAgentsDeps(r.deps);
    const loop = new DeliveryLoop({
      hub: {
        stream: () => {
          throw Object.assign(new Error("no Hub"), { kind: "refused" });
        },
        list: async () => [],
        ack: async () => undefined,
      },
      agents: {
        state: (a) => agentInputState(d, a, new Set()),
        type: (a, text) => typeIntoAgent(d, a, text),
      },
      owner: () => null,
      seen: new SeenDeliveries(path.join(r.dir, "seen.json")),
    });
    const message = () =>
      embedDelivery({
        id: "m1",
        agent: id,
        project: "north",
        origin: "den",
        text: MESSAGE,
        at: Date.now(),
      });
    const copies = () =>
      r.made.map(
        (p) => Buffer.concat(p.writes).toString().split(MESSAGE).length - 1,
      );

    await loop.takeLocal(message());
    await loop.pump();
    expect(copies()).toEqual([0]);

    let late!: (restarted: string[]) => void;
    const back = new Promise<string[]>((go) => (late = go));
    const out = await runAgentRestart(
      d,
      { agents: [{ agent: id, project: "north", reason: "tools" }] },
      { pollMs: 20, onLate: (x) => late(x.restarted) },
    );
    expect(out.afterTurn).toEqual([id]);
    turn(r, token, true);
    expect(await back).toEqual([id]);
    await settle();
    r.made[1].emit(`\x1b[2J\x1b[H${"─".repeat(40)}\r\n❯ \r\n${"─".repeat(40)}`);
    await settle();

    for (let i = 0; i < 3; i++) {
      await loop.takeLocal(message());
      await loop.pump();
      await settle();
    }
    expect(copies()).toEqual([0, 1]);
  }, 60_000);
});
