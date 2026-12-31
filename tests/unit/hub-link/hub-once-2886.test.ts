import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  embedDelivery,
  SeenDeliveries,
  type Delivery,
} from "../../../src/hub-link/hub-delivery.js";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop.js";
import {
  typeFor,
  typingFor,
} from "../../../src/hub-link/hub-delivery-service.js";
import { holdsIn, onceFor } from "../../../src/hub-link/hub-once.js";
import { createOutbox, type Route } from "../../../src/outbox/outbox.js";
import { fileStore } from "../../../src/outbox/outbox-file-store.js";
import { throughOutbox } from "../../../src/outbox/send.js";

const A = "ag-1";
let dir = "";
let record: { id: string; text: string }[];
let acks: { id: string; state: unknown }[];
let clock: number;
let handingOver: boolean;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-once2886-"));
  record = [];
  acks = [];
  handingOver = false;
  clock = Date.parse("2026-12-30T10:00:00Z");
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

type Box = {
  dies?: boolean;
  unseen?: boolean;
  refuses?: number;
  state?: () => "idle" | "busy";
  hubTools?: boolean;
  owns?: (project: string) => boolean;
  killed?: "before-send" | "after-send";
  ack?: (id: string, body: Record<string, unknown>) => Promise<void>;
};

function den(o: Box = {}) {
  const route: Route = {
    id: "r",
    canConfirm: true,
    ready: async () => true,
    handOver: async (_a, id, text) => {
      if (o.refuses && o.refuses-- > 0) return { ok: false, reason: "down" };
      record.push({ id, text });
      if (o.dies) await new Promise(() => undefined);
      return { ok: true };
    },
    seen: async (_a, id) => !o.unseen && record.some((r) => r.id === id),
  };
  const outbox = createOutbox({
    store: fileStore(path.join(dir, "outbox.json")),
    routes: [route],
    now: () => clock,
    confirmMs: 1000,
    brokenMs: 0,
  });
  const type = throughOutbox(
    async () => false,
    () => true,
    async () => outbox,
  );
  const real = typeFor({ typeIntoAgent: type as never }, {} as never);
  const killed: typeof real = async (...a) => {
    if (o.killed === "after-send") await real(...a);
    handingOver = true;
    return new Promise<boolean>(() => undefined);
  };
  const loop = new DeliveryLoop({
    hub: {
      stream: () => {
        throw Object.assign(new Error("no stream"), { kind: "refused" });
      },
      list: async () => [],
      ack: async (id, body) => {
        acks.push({ id, state: body.state });
        await o.ack?.(id, body);
      },
    },
    agents: {
      state: async () => o.state?.() ?? "idle",
      hubTools: () => o.hubTools ?? true,
      owns: async (_a, project) => o.owns?.(project) ?? true,
      turnEnded: async () => true,
      type: o.killed ? killed : real,
      holds: holdsIn(async () => outbox),
    },
    owner: () => ({ ownerId: "u_me" }),
    seen: new SeenDeliveries(path.join(dir, "seen.json")),
  });
  const tick = async (ms: number) => {
    clock += ms;
    await outbox.tick(A);
  };
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await loop.pump();
      await outbox.tick(A);
    }
  };
  return { loop, settle, tick };
}

const inProject = (id: string, project: string) => ({ ...dv(id), project });

const local = (id: string) =>
  embedDelivery({
    id,
    agent: A,
    project: "web",
    origin: "Den",
    text: `body-${id}`,
    at: clock,
  });

async function killedWithBatch(first: unknown, second: Delivery | object) {
  let state: "idle" | "busy" = "busy";
  const d = den({ dies: true, state: () => state });
  await d.loop.take(first);
  if ("text" in second) await d.loop.takeLocal(second as Delivery);
  else await d.loop.take(second);
  state = "idle";
  void d.loop.pump();
  await handedOver();
}

async function killedMidSend(
  killed: "before-send" | "after-send",
  meanwhile?: (d: ReturnType<typeof den>) => Promise<void>,
) {
  let state: "idle" | "busy" = "busy";
  const d = den({ killed, refuses: 1, state: () => state });
  await d.loop.take(dv("d1"));
  await d.loop.takeLocal(local("n1") as Delivery);
  state = "idle";
  void d.loop.pump();
  for (let i = 0; i < 200 && !handingOver; i++)
    await new Promise((r) => setTimeout(r, 5));
  expect([handingOver, record.length]).toEqual([true, 0]);
  await meanwhile?.(d);
}

async function handedOver() {
  for (let i = 0; i < 200 && !record.length; i++)
    await new Promise((r) => setTimeout(r, 5));
  expect(record).toHaveLength(1);
}

const times = (body: string) =>
  record.reduce((n, r) => n + r.text.split(body).length - 1, 0);

async function killedAfterHandOver() {
  void den({ dies: true }).loop.take(dv("d1"));
  await handedOver();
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

describe("issue 2886: two hand-overs at most", () => {
  it("ends as failed, and Hub is told, when both are spent before the retry", async () => {
    await killedAfterHandOver();
    let state: "idle" | "busy" = "busy";
    const again = den({ unseen: true, state: () => state });
    await again.tick(2000);
    await again.tick(2000);
    state = "idle";
    await again.settle();
    await again.settle();
    expect(record).toHaveLength(2);
    expect(new Set(record.map((r) => r.id)).size).toBe(1);
    expect(acks.filter((a) => a.id === "d1").at(-1)?.state).toBe("failed");
  });

  it("still retries a message that failed before any hand-over", async () => {
    const d = den({ refuses: 1 });
    await d.loop.take(dv("d1"));
    await d.settle();
    expect(record).toHaveLength(1);
    expect(acks.map((a) => a.state)).not.toContain("failed");
  });
});

describe("issue 2886: a saved batch that shrinks keeps its id", () => {
  it("when a member is stale after the restart", async () => {
    await killedWithBatch(dv("d1"), inProject("d2", "moved"));
    const again = den({ owns: (p) => p !== "moved" });
    await again.settle();
    expect(record).toHaveLength(1);
    expect(times("body-d1")).toBe(1);
  });

  it("when Hub's tools are missing and only Den's own notice goes", async () => {
    await killedWithBatch(dv("d1"), local("n1"));
    const without = den({ hubTools: false });
    await without.settle();
    const back = den();
    await back.settle();
    expect(record).toHaveLength(1);
    expect([times("body-d1"), times("body-n1")]).toEqual([1, 1]);
  });

  it.each([
    ["the outbox never got it", "before-send" as const],
    ["it failed before any hand-over", "after-send" as const],
  ])(
    "a member left out of a group sent anew is still sent: %s",
    async (_, when) => {
      await killedMidSend(when);
      const without = den({ hubTools: false });
      await without.settle();
      const back = den();
      await back.settle();
      expect([times("body-d1"), times("body-n1")]).toEqual([1, 1]);
    },
  );
});

describe("issue 2886: every waiting message withdrawn during a claim", () => {
  it("still finishes the delivery it had started", async () => {
    let state: "stopped" | "idle" = "stopped";
    const d = den({
      state: () => state as "idle",
      ack: async (_id, body) => {
        if (state !== "idle") return;
        if (body.code === "claim") return void (await d.loop.take(dv("d1")));
        if (body.state === "queued")
          throw Object.assign(new Error("gone"), {
            status: 410,
            body: { superseded_by: "withdrawn" },
          });
      },
    });
    await d.loop.take(dv("d1"));
    state = "idle";
    await d.loop.pump();
    expect(times("body-d1")).toBe(1);
  });
});

describe("issue 2886: a saved group is never taken into another batch", () => {
  it("a notice handed over before the kill, a held comment sent after", async () => {
    let state: "idle" | "busy" = "busy";
    const d = den({ dies: true, hubTools: false, state: () => state });
    await d.loop.take(dv("d1"));
    await d.loop.takeLocal(local("n1") as Delivery);
    state = "idle";
    void d.loop.pump();
    await handedOver();
    const back = den();
    await back.settle();
    expect([times("body-d1"), times("body-n1")]).toEqual([1, 1]);
  });

  it("a group whose typing failed is batched afresh", async () => {
    const d = den({ refuses: 1 });
    await d.loop.take(dv("d1"));
    await d.loop.take(dv("d2"));
    await d.settle();
    expect(record).toHaveLength(1);
    expect([times("body-d1"), times("body-d2")]).toEqual([1, 1]);
  });
});

describe("issue 2886: the service asks the real outbox what it holds", () => {
  it.each([
    ["handed over", "handed", 1, true],
    ["failed before any hand-over", "failed", 0, false],
  ])("a group %s", async (_, state, handovers, held) => {
    fs.writeFileSync(
      path.join(dir, "outbox.json"),
      JSON.stringify({
        [A]: [{ id: onceFor("d1|d2"), state, handovers, createdAt: clock }],
      }),
    );
    const agents = typingFor(
      {} as never,
      { stateDir: () => dir } as never,
    );
    expect(await agents.holds!(A, "d1|d2")).toBe(held);
    expect(await agents.holds!(A, "d3")).toBe(false);
  });
});

describe("issue 2886: killed while a message is being typed", () => {
  it("still has it after the restart, though Den saved state meanwhile", async () => {
    await killedMidSend("before-send", async (d) => {
      await d.loop.pump();
    });
    const back = den();
    await back.settle();
    expect([times("body-d1"), times("body-n1")]).toEqual([1, 1]);
  });
});
