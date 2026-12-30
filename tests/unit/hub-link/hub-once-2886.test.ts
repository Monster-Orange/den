import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SeenDeliveries } from "../../../src/hub-link/hub-delivery.js";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop.js";
import { typeFor } from "../../../src/hub-link/hub-delivery-service.js";
import { createOutbox, type Route } from "../../../src/outbox/outbox.js";
import { fileStore } from "../../../src/outbox/outbox-file-store.js";
import { throughOutbox } from "../../../src/outbox/send.js";

const A = "ag-1";
let dir = "";
let record: { id: string; text: string }[];

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-once2886-"));
  record = [];
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const dv = (id: string, body = `body-${id}`) => ({
  id,
  agent: A,
  project: "web",
  thread: { kind: "comment", id: "th_1", url: "https://hub.example.test/a" },
  author: {
    id: "u_me",
    login: "pat",
    name: "Pat",
    kind: "person",
    verified: "hub_session",
  },
  body,
  createdAt: "2026-12-30T09:59:00Z",
});

function den(o: { dies?: boolean } = {}) {
  const route: Route = {
    id: "r",
    canConfirm: true,
    ready: async () => true,
    handOver: async (_a, id, text) => {
      record.push({ id, text });
      if (o.dies) await new Promise(() => undefined);
      return { ok: true };
    },
    seen: async (_a, id) => record.some((r) => r.id === id),
  };
  const outbox = createOutbox({
    store: fileStore(path.join(dir, "outbox.json")),
    routes: [route],
  });
  const type = throughOutbox(
    async () => false,
    () => true,
    async () => outbox,
  );
  const loop = new DeliveryLoop({
    hub: {
      stream: () => {
        throw Object.assign(new Error("no stream"), { kind: "refused" });
      },
      list: async () => [],
      ack: async () => undefined,
    },
    agents: {
      state: async () => "idle",
      turnEnded: async () => true,
      type: typeFor({ typeIntoAgent: type as never }, {} as never),
    },
    owner: () => ({ ownerId: "u_me" }),
    seen: new SeenDeliveries(path.join(dir, "seen.json")),
  });
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await loop.pump();
      await outbox.tick(A);
    }
  };
  return { loop, settle };
}

const times = (body: string) =>
  record.reduce((n, r) => n + r.text.split(body).length - 1, 0);

async function killedAfterHandOver() {
  void den({ dies: true }).loop.take(dv("d1"));
  for (let i = 0; i < 200 && !record.length; i++)
    await new Promise((r) => setTimeout(r, 5));
  expect(record).toHaveLength(1);
}

describe("issue 2886: Den killed after a Hub message was handed over", () => {
  it("is in the record once, under one id, after the restart", async () => {
    await killedAfterHandOver();
    const again = den();
    await again.settle();
    expect(record).toHaveLength(1);
    expect(times("body-d1")).toBe(1);
  });

  it("stays once when another message is waiting before the first try after the restart", async () => {
    await killedAfterHandOver();
    const again = den();
    await again.loop.take(dv("d2"));
    await again.settle();
    expect([times("body-d1"), times("body-d2")]).toEqual([1, 1]);
  });

  it.each([
    ["a new version", "d1-v2", "body-new"],
    ["a repeat Hub sends on purpose", "d1-again", "body-d1"],
  ])("still delivers %s", async (_, id, body) => {
    await killedAfterHandOver();
    const again = den();
    await again.settle();
    await again.loop.take(dv(id, body));
    await again.settle();
    expect(record).toHaveLength(2);
    expect(new Set(record.map((r) => r.id)).size).toBe(2);
    expect(record[1].text).toContain(body);
  });
});
