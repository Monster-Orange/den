import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  embedDelivery,
  SeenDeliveries,
} from "../../../src/hub-link/hub-delivery";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop";
import { createOutbox, type OutboxState } from "../../../src/outbox/outbox";
import { seenFor, throughOutbox } from "../../../src/outbox/send";

let mockBox: unknown;
jest.mock("../../../src/outbox/shared.js", () => ({
  sharedOutbox: async () => mockBox,
}));

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

type Turn = "busy" | "idle";
type Route = "socket" | "typing";

function rig(turn: Turn, route: Route, seenAfterMs: number) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "past-unseen-busy-"));
  dirs.push(dir);
  let now = Date.parse("2026-12-31T12:00:00Z");
  let saved: OutboxState = {};
  const handed: string[] = [];
  const at = new Map<string, number>();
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
          handed.push(/n=(\d)/.exec(text)![1]!);
          at.set(id, now);
          return { ok: true };
        },
        queued: async (_a: string, id: string) =>
          at.has(id) && now - at.get(id)! < seenAfterMs,
        seen: async (_a: string, id: string) =>
          at.has(id) && now - at.get(id)! >= seenAfterMs,
      },
    ],
  });
  mockBox = box;
  const d = { stateDir: () => dir } as never;
  const type = throughOutbox(
    async () => true,
    () => true,
    async () => box,
  );
  const loop = new DeliveryLoop({
    hub: {
      stream: () => {
        throw Object.assign(new Error("no stream"), { kind: "refused" });
      },
      list: async () => [],
      ack: async () => undefined,
    } as never,
    agents: {
      state: async () => "idle",
      turnState: async () => turn,
      type: async (_a: string, text: string) =>
        (await type(d, "ag-1", text, { sender: { kind: "hub" } })) === true,
      ...seenFor(d),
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
    await pass(5);
  };
  return { handed, send, pass };
}

describe.each(["busy", "idle"] as const)(
  "issue 2886: messages to an agent whose turn is %s, the first not seen for 5 minutes",
  (turn) => {
    it("the second goes at once over the socket", async () => {
      const r = rig(turn, "socket", 300_000);
      await r.send(1);
      await r.send(2);
      expect(r.handed).toEqual(["1", "2"]);
    });

    it("five in a row each go once, in order", async () => {
      const r = rig(turn, "socket", 300_000);
      for (const n of [1, 2, 3, 4, 5]) await r.send(n);
      expect(r.handed).toEqual(["1", "2", "3", "4", "5"]);
      await r.pass(400);
      expect(r.handed).toEqual(["1", "2", "3", "4", "5"]);
    });
  },
);
