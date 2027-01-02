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

function rig(
  start: Turn,
  fate: (n: string, handover: number) => boolean,
  route: "socket" | "typing" = "socket",
) {
  let turn = start;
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
        id: route,
        canConfirm: route === "socket",
        together: route === "socket",
        ready: async () => true,
        available: async () => true,
        restarted: async () => false,
        handOver: async (_a: string, id: string, text: string) => {
          const n = /n=(\d)/.exec(text)![1]!;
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
      type: async (_a: string, text: string) =>
        (await type(d, "ag-1", text, { sender: { kind: "hub" } })) === true,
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
        text: `n=${n}`,
        at: now,
      }),
    );
    await pass(2);
  };
  const ends = () => void (turn = "idle");
  const begins = () => void (turn = "busy");
  return { got, send, pass, ends, begins };
}

describe.each(["busy", "idle"] as const)(
  "issue 2886: a later message and a lost one, agent %s, when Den can't tell that the lost one was handed over",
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

describe("issue 2886: a turn that ends while the first is still lost", () => {
  it("keeps the later one waiting for it", async () => {
    const r = rig("busy", (n, k) => n !== "1" || k > 1);
    await r.send(1);
    await r.send(2);
    r.ends();
    await r.pass(10);
    expect(r.got).toEqual([]);
    await r.pass(600);
    expect(r.got).toEqual(["1", "2"]);
  });
});

describe("issue 2886: an agent on the typing route", () => {
  it("still finishes its turn and gets the next one", async () => {
    const r = rig("busy", () => true, "typing");
    await r.send(1);
    r.ends();
    await r.send(2);
    await r.pass(600);
    expect(r.got).toEqual(["1", "2"]);
  });
});

describe("issue 2886: the second message sent after the turn ended", () => {
  it("waits behind a lost first", async () => {
    const r = rig("busy", (n, k) => n !== "1" || k > 1);
    await r.send(1);
    await r.pass(8);
    r.ends();
    await r.send(2);
    expect(r.got).toEqual([]);
    await r.pass(600);
    expect(r.got).toEqual(["1", "2"]);
  });

  it("goes at once after a seen first", async () => {
    const r = rig("busy", () => true);
    await r.send(1);
    await r.pass(8);
    r.ends();
    await r.send(2);
    expect(r.got).toEqual(["1", "2"]);
  });

  it("waits behind a first lost while idle, across another turn", async () => {
    const r = rig("idle", (n, k) => n !== "1" || k > 1);
    await r.send(1);
    r.begins();
    await r.pass(5);
    r.ends();
    await r.send(2);
    expect(r.got).toEqual([]);
    await r.pass(600);
    expect(r.got).toEqual(["1", "2"]);
  });
});
