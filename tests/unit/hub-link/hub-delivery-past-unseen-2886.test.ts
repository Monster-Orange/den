import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  embedDelivery,
  SeenDeliveries,
} from "../../../src/hub-link/hub-delivery";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop";
import { handedUnseen } from "../../../src/outbox/send";

let mockRows: { state: string; route?: string }[] = [];
jest.mock("../../../src/outbox/shared.js", () => ({
  sharedOutbox: async () => ({ status: () => mockRows }),
}));

let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-past-unseen-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

async function secondGoes(unseen: boolean): Promise<boolean> {
  let clock = Date.parse("2026-12-30T12:00:00Z");
  const typed: string[] = [];
  const loop = new DeliveryLoop({
    hub: {
      stream: () => {
        throw Object.assign(new Error("no stream"), { kind: "refused" });
      },
      list: async () => [],
      ack: async () => undefined,
    },
    agents: {
      state: async () => "idle" as const,
      type: async (_a, text) => !!typed.push(text),
      turnEnded: async () => false,
      unseen: async () => unseen,
    },
    now: () => clock,
    owner: () => null,
    seen: new SeenDeliveries(path.join(dir, "seen.json")),
  });
  for (const n of [1, 2]) {
    await loop.takeLocal(
      embedDelivery({
        id: `watch-${n}`,
        agent: "ag-1",
        project: "web",
        origin: "Den GitHub watch",
        text: `notice number ${n} is ready`,
        at: clock,
      }),
    );
    for (let i = 0; i < 2; i++) {
      clock += 1000;
      await loop.pump();
    }
  }
  return typed.length === 2;
}

describe("issue 2886: a message handed over and not yet seen", () => {
  it("lets the next one go", async () => {
    expect(await secondGoes(true)).toBe(true);
  });

  it("otherwise the next one waits for the turn", async () => {
    expect(await secondGoes(false)).toBe(false);
  });

  it.each([
    [[{ state: "handed", route: "socket" }], true],
    [
      [
        { state: "delivered", route: "socket" },
        { state: "handed", route: "socket" },
      ],
      true,
    ],
    [[{ state: "delivered", route: "socket" }], false],
    [[{ state: "handed", route: "typing" }], false],
    [
      [
        { state: "handed", route: "socket" },
        { state: "waiting" },
      ],
      false,
    ],
    [[], false],
  ])("is read from the agent's outbox: %j", async (rows, past) => {
    mockRows = rows;
    expect(await handedUnseen({} as never, "ag-1")).toBe(past);
  });
});
