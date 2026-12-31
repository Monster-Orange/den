import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  embedDelivery,
  SeenDeliveries,
} from "../../../src/hub-link/hub-delivery.js";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop.js";
import { createOutbox, type OutboxState } from "../../../src/outbox/outbox.js";
import { awaitingSeen, throughOutbox } from "../../../src/outbox/send.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

type Turn = "busy" | "idle";

function rig(turn: Turn, fate: (n: string, handover: number) => boolean) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mid-turn-2886-"));
  dirs.push(dir);
  let now = Date.parse("2026-12-30T12:00:00Z");
  let saved: OutboxState = {};
  const got: string[] = [];
  const seen = new Set<string>();
  const handovers = new Map<string, number>();
  const box = createOutbox({
    store: {
      load: () => structuredClone(saved),
      save: (s: OutboxState) => void (saved = structuredClone(s)),
    },
    now: () => now,
    routes: [
      {
        id: "socket",
        canConfirm: true,
        together: true,
        ready: async () => true,
        available: async () => true,
        restarted: async () => false,
        handOver: async (_a: string, id: string, text: string) => {
          const n = /notice number (\d)/.exec(text)![1]!;
          handovers.set(n, (handovers.get(n) ?? 0) + 1);
          if (fate(n, handovers.get(n)!)) {
            got.push(n);
            seen.add(id);
          }
          return { ok: true };
        },
        seen: async (_a: string, id: string) => seen.has(id),
      },
    ],
  });
  const d = { stateDir: () => dir } as never;
  const type = throughOutbox(
    async () => true,
    () => true,
    async () => box,
  );
  const loop = new DeliveryLoop({
    hub: {
      stream: () => {
        throw Object.assign(new Error("x"), { kind: "refused" });
      },
      list: async () => [],
      ack: async () => undefined,
    } as never,
    agents: {
      state: async () => "idle",
      turnState: async () => turn,
      type: (_a: string, text: string) =>
        type(d, "ag-1", text, { sender: { kind: "hub" } }),
      awaitingSeen: (id: string) => awaitingSeen(d, id, async () => box),
      turnEnded: async () => false,
    },
    now: () => now,
    owner: () => null,
    seen: new SeenDeliveries(path.join(dir, "seen.json")),
  });
  const pass = async (seconds: number) => {
    for (let i = 0; i < seconds; i++) {
      await loop.pump();
      await box.tick("ag-1");
      now += 1000;
    }
  };
  const send = async (n: number) => {
    await loop.takeLocal(
      embedDelivery({
        id: `watch-${n}`,
        agent: "ag-1",
        project: "web",
        origin: "Den GitHub watch",
        text: `notice number ${n} is ready`,
        at: now,
      }),
    );
    await pass(2);
  };
  return { got, send, pass };
}

describe.each(["busy", "idle"] as const)(
  "issue 2886: a later message and a lost one, agent %s",
  (turn) => {
    it("waits until the lost one has arrived", async () => {
      const r = rig(turn, (n, k) => n !== "1" || k > 1);
      await r.send(1);
      await r.send(2);
      expect(r.got).toEqual([]);
      await r.pass(600);
      expect(r.got).toEqual(["1", "2"]);
    });

    it("goes on once the earlier one has ended unseen", async () => {
      const r = rig(turn, (n) => n !== "1");
      await r.send(1);
      await r.send(2);
      expect(r.got).toEqual([]);
      await r.pass(1500);
      expect(r.got).toEqual(["2"]);
    });
  },
);

describe("issue 2886: a later message and a seen one, mid-turn", () => {
  it("goes at once", async () => {
    const r = rig("busy", () => true);
    await r.send(1);
    await r.send(2);
    expect(r.got).toEqual(["1", "2"]);
  });
});
