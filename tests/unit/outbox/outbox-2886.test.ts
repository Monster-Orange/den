import { describe, expect, it } from "@jest/globals";
import {
  createOutbox,
  type OutboxState,
  type OutboxStore,
  type Route,
} from "../../../src/outbox/outbox.js";

const DEN = { kind: "den" } as const;
const AGENT = "den-worker-1";
const CONFIRM_MS = 120_000;

const memoryStore = (
  initial: OutboxState = {},
): OutboxStore & { data: OutboxState } => {
  const box = { data: structuredClone(initial) } as OutboxStore & {
    data: OutboxState;
  };
  box.load = () => structuredClone(box.data);
  box.save = (s) => {
    box.data = structuredClone(s);
  };
  return box;
};

type Fake = Route & {
  sent: { id: string; text: string }[];
  seenIds: Set<string>;
  readyNow: boolean;
  failWith: string | null;
};

const fakeRoute = (id: string, canConfirm = true): Fake => {
  const r: Fake = {
    id,
    canConfirm,
    sent: [],
    seenIds: new Set(),
    readyNow: true,
    failWith: null,
    ready: async () => r.readyNow,
    handOver: async (_agent, msgId, text) => {
      if (r.failWith) return { ok: false, reason: r.failWith };
      r.sent.push({ id: msgId, text });
      return { ok: true };
    },
    seen: async (_agent, msgId) => r.seenIds.has(msgId),
  };
  return r;
};

const setup = (routes: Route[], store = memoryStore()) => {
  const clock = { t: 1_000_000 };
  let n = 0;
  const outbox = createOutbox({
    store,
    routes,
    now: () => clock.t,
    newId: () => `m${++n}`,
    confirmMs: CONFIRM_MS,
  });
  return { outbox, clock, store };
};

const stateOf = (o: ReturnType<typeof setup>["outbox"], id: string) =>
  o.status(AGENT).find((m) => m.id === id)?.state;

describe("outbox: one route, one queue, one state per message (issue 2886)", () => {
  it("starts as waiting, and the id travels inside the text handed over", async () => {
    const route = fakeRoute("hook");
    const { outbox } = setup([route]);
    const id = outbox.send(AGENT, "hello", DEN);
    expect(stateOf(outbox, id)).toBe("waiting");
    await outbox.tick(AGENT);
    expect(route.sent).toHaveLength(1);
    expect(route.sent[0].text).toContain(id);
    expect(stateOf(outbox, id)).toBe("handed");
  });

  it("is delivered only when the id is seen in the agent's record", async () => {
    const route = fakeRoute("hook");
    const { outbox } = setup([route]);
    const id = outbox.send(AGENT, "hello", DEN);
    await outbox.tick(AGENT);
    expect(stateOf(outbox, id)).toBe("handed");
    route.seenIds.add(id);
    await outbox.tick(AGENT);
    expect(stateOf(outbox, id)).toBe("delivered");
  });

  it("a route that cannot see the record ends as sent-not-confirmed, never delivered", async () => {
    const typing = fakeRoute("typing", false);
    const { outbox } = setup([typing]);
    const id = outbox.send(AGENT, "hello", DEN);
    await outbox.tick(AGENT);
    expect(stateOf(outbox, id)).toBe("sent-not-confirmed");
    await outbox.tick(AGENT);
    expect(stateOf(outbox, id)).toBe("sent-not-confirmed");
    expect(typing.sent).toHaveLength(1);
  });

  it("keeps order: the next message waits until the one before is settled", async () => {
    const route = fakeRoute("hook");
    const { outbox } = setup([route]);
    const a = outbox.send(AGENT, "one", DEN);
    const b = outbox.send(AGENT, "two", DEN);
    await outbox.tick(AGENT);
    expect(route.sent.map((s) => s.id)).toEqual([a]);
    expect(stateOf(outbox, b)).toBe("waiting");
    route.seenIds.add(a);
    await outbox.tick(AGENT);
    await outbox.tick(AGENT);
    expect(route.sent.map((s) => s.id)).toEqual([a, b]);
  });

  it("queues are per agent: a stuck agent does not hold another", async () => {
    const route = fakeRoute("hook");
    const { outbox } = setup([route]);
    const a = outbox.send(AGENT, "one", DEN);
    const other = outbox.send("den-worker-2", "two", DEN);
    await outbox.tick(AGENT);
    await outbox.tick("den-worker-2");
    expect(route.sent.map((s) => s.id).sort()).toEqual([a, other].sort());
  });

  it("stays waiting, without failing, while the route says the agent is not ready", async () => {
    const route = fakeRoute("hook");
    route.readyNow = false;
    const { outbox, clock } = setup([route]);
    const id = outbox.send(AGENT, "hello", DEN);
    clock.t += 10 * CONFIRM_MS;
    await outbox.tick(AGENT);
    expect(route.sent).toHaveLength(0);
    expect(stateOf(outbox, id)).toBe("waiting");
    route.readyNow = true;
    await outbox.tick(AGENT);
    expect(stateOf(outbox, id)).toBe("handed");
  });

  it("a route that fails is marked broken for that agent and the next route is used at once", async () => {
    const socket = fakeRoute("socket");
    const typing = fakeRoute("typing", false);
    socket.failWith = "socket-refused";
    const { outbox } = setup([socket, typing]);
    const a = outbox.send(AGENT, "one", DEN);
    await outbox.tick(AGENT);
    expect(typing.sent.map((s) => s.id)).toEqual([a]);
    expect(outbox.brokenRoutes(AGENT)).toEqual([
      { route: "socket", reason: "socket-refused" },
    ]);
    socket.failWith = null;
    const b = outbox.send(AGENT, "two", DEN);
    await outbox.tick(AGENT);
    expect(socket.sent).toHaveLength(0);
    expect(typing.sent.map((s) => s.id)).toEqual([a, b]);
  });

  it("with no route left the message fails with a reason code", async () => {
    const socket = fakeRoute("socket");
    socket.failWith = "socket-refused";
    const { outbox } = setup([socket]);
    const id = outbox.send(AGENT, "hello", DEN);
    await outbox.tick(AGENT);
    const m = outbox.status(AGENT).find((x) => x.id === id);
    expect(m?.state).toBe("failed");
    expect(m?.reason).toBe("no-route");
  });

  it("an unconfirmed message is sent once more with the same id, never a third time", async () => {
    const route = fakeRoute("hook");
    const { outbox, clock } = setup([route]);
    const id = outbox.send(AGENT, "hello", DEN);
    await outbox.tick(AGENT);
    clock.t += CONFIRM_MS + 1;
    await outbox.tick(AGENT);
    expect(route.sent.map((s) => s.id)).toEqual([id, id]);
    clock.t += CONFIRM_MS + 1;
    await outbox.tick(AGENT);
    clock.t += CONFIRM_MS + 1;
    await outbox.tick(AGENT);
    expect(route.sent).toHaveLength(2);
    const m = outbox.status(AGENT).find((x) => x.id === id);
    expect(m?.state).toBe("failed");
    expect(m?.reason).toBe("could-not-confirm");
  });

  it("a route that says it handed over but whose id never shows in the record loses nothing: the message stays, is sent once more, and is never counted delivered", async () => {
    const route = fakeRoute("hook");
    const { outbox, clock } = setup([route]);
    const id = outbox.send(AGENT, "hello", DEN);
    await outbox.tick(AGENT);
    expect(route.sent).toHaveLength(1);
    expect(outbox.status(AGENT).map((m) => [m.id, m.state])).toEqual([
      [id, "handed"],
    ]);
    clock.t += CONFIRM_MS - 1;
    await outbox.tick(AGENT);
    expect(outbox.status(AGENT).map((m) => m.id)).toEqual([id]);
    expect(route.sent).toHaveLength(1);
    clock.t += 2;
    await outbox.tick(AGENT);
    expect(route.sent.map((x) => x.id)).toEqual([id, id]);
    expect(stateOf(outbox, id)).toBe("handed");
    expect(stateOf(outbox, id)).not.toBe("delivered");
  });

  it("an id that shows up after the second hand-over still ends as delivered, once", async () => {
    const route = fakeRoute("hook");
    const { outbox, clock } = setup([route]);
    const id = outbox.send(AGENT, "hello", DEN);
    await outbox.tick(AGENT);
    clock.t += CONFIRM_MS + 1;
    await outbox.tick(AGENT);
    route.seenIds.add(id);
    await outbox.tick(AGENT);
    expect(stateOf(outbox, id)).toBe("delivered");
    expect(route.sent).toHaveLength(2);
  });

  it("after a crash between hand-over and confirmation, the record is checked before anything is sent again", async () => {
    const route = fakeRoute("hook");
    const first = setup([route]);
    const id = first.outbox.send(AGENT, "hello", DEN);
    await first.outbox.tick(AGENT);
    route.seenIds.add(id);

    const second = setup(
      [route],
      first.store as ReturnType<typeof memoryStore>,
    );
    await second.outbox.tick(AGENT);
    expect(stateOf(second.outbox, id)).toBe("delivered");
    expect(route.sent).toHaveLength(1);
  });

  it("waiting messages survive a restart and are handed over once", async () => {
    const route = fakeRoute("hook");
    const first = setup([route]);
    const id = first.outbox.send(AGENT, "hello", DEN);
    const second = setup(
      [route],
      first.store as ReturnType<typeof memoryStore>,
    );
    await second.outbox.tick(AGENT);
    await second.outbox.tick(AGENT);
    expect(route.sent.map((s) => s.id)).toEqual([id]);
  });

  it("the state file holds codes and ids, so a failed message shows its reason code", async () => {
    const socket = fakeRoute("socket");
    socket.failWith = "socket-refused";
    const first = setup([socket]);
    const id = first.outbox.send(AGENT, "hello", DEN);
    await first.outbox.tick(AGENT);
    const saved = first.store.load()[AGENT];
    expect(saved.find((m) => m.id === id)).toMatchObject({
      state: "failed",
      reason: "no-route",
    });
  });
});

describe("outbox: a broken route is tried again after a while (issue 2886)", () => {
  it("is skipped until brokenMs has passed, then used again", async () => {
    const socket = fakeRoute("socket");
    const typing = fakeRoute("typing", false);
    socket.failWith = "socket-refused";
    const clock = { t: 1_000_000 };
    let n = 0;
    const outbox = createOutbox({
      store: memoryStore(),
      routes: [socket, typing],
      now: () => clock.t,
      newId: () => `m${++n}`,
      brokenMs: 60_000,
    });
    outbox.send(AGENT, "one", DEN);
    await outbox.tick(AGENT);
    expect(outbox.brokenRoutes(AGENT)).toHaveLength(1);
    socket.failWith = null;
    clock.t += 30_000;
    outbox.send(AGENT, "two", DEN);
    await outbox.tick(AGENT);
    expect(socket.sent).toHaveLength(0);
    clock.t += 31_000;
    outbox.send(AGENT, "three", DEN);
    await outbox.tick(AGENT);
    expect(socket.sent.map((s) => s.id)).toEqual(["m3"]);
    expect(outbox.brokenRoutes(AGENT)).toEqual([]);
  });
});
