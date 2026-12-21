import { describe, expect, it, jest } from "@jest/globals";
import {
  createOutbox,
  type OutboxMsg,
  type OutboxState,
  type Route,
  type Sender,
} from "../../../src/outbox/outbox.js";
import { failureNotice, noticeSender } from "../../../src/outbox/notice.js";

const A = "agent-1";
const BUILDER: Sender = { kind: "agent", name: "den-builder" };
const mem = () => {
  let d: OutboxState = {};
  return {
    load: () => structuredClone(d),
    save: (s: OutboxState) => void (d = structuredClone(s)),
  };
};

describe("a failed message is told to its sender once, whatever the reason (issue 2886)", () => {
  const build = (route: Partial<Route>) => {
    const failed: [string, OutboxMsg][] = [];
    const r: Route = {
      id: "socket",
      canConfirm: true,
      ready: async () => true,
      handOver: async () => ({ ok: true }),
      seen: async () => false,
      ...route,
    };
    const t = { t: 1_000_000 };
    const o = createOutbox({
      store: mem(),
      routes: [r],
      now: () => t.t,
      newId: () => "m1",
      confirmMs: 1000,
      onFailed: (agent, msg) => void failed.push([agent, msg]),
    });
    return { o, t, failed };
  };
  it("taken back by the person: the sender hears reason taken-back, once, however many ticks follow", async () => {
    const { o, t, failed } = build({ takenBack: async () => true });
    o.send(A, "do it", BUILDER);
    await o.tick(A);
    t.t += 10;
    await o.tick(A);
    await o.tick(A);
    await o.tick(A);
    expect(failed).toHaveLength(1);
    expect(failed[0][0]).toBe(A);
    expect(failed[0][1]).toMatchObject({
      id: "m1",
      state: "failed",
      reason: "taken-back",
      sender: BUILDER,
    });
  });
  it("no route at all: the sender hears it too", async () => {
    const { o, failed } = build({
      handOver: async () => ({ ok: false, reason: "agent-removed" }),
    });
    o.send(A, "do it", BUILDER);
    await o.tick(A);
    expect(failed.map(([, m]) => m.reason)).toEqual(["no-route"]);
  });
  it("a delivered message is not announced as failed", async () => {
    const { o, failed } = build({ seen: async () => true });
    o.send(A, "do it", BUILDER);
    await o.tick(A);
    await o.tick(A);
    expect(failed).toEqual([]);
  });
  it("a failing notice hook does not stop the outbox", async () => {
    const r: Route = {
      id: "socket",
      canConfirm: true,
      ready: async () => true,
      handOver: async () => ({ ok: false, reason: "x" }),
      seen: async () => false,
    };
    const o = createOutbox({
      store: mem(),
      routes: [r],
      newId: () => "m1",
      onFailed: () => {
        throw new Error("boom");
      },
    });
    o.send(A, "do it", BUILDER);
    await expect(o.tick(A)).resolves.toBeUndefined();
    expect(o.status(A)[0].state).toBe("failed");
  });
});

describe("the notice to an agent that sent it (issue 2886)", () => {
  const msg = (sender: Sender): OutboxMsg => ({
    id: "m1",
    text: "t",
    sender,
    state: "failed",
    reason: "declined",
    handovers: 1,
    createdAt: 1,
  });
  it("names the id, the receiver and the reason code", () => {
    const text = failureNotice(A, msg(BUILDER));
    expect(text).toContain("m1");
    expect(text).toContain(A);
    expect(text).toContain("declined");
  });
  it("goes to an agent sender, by the plain typing, with that text", () => {
    const type = jest.fn(async () => true);
    noticeSender(type)(A, msg(BUILDER));
    expect(type).toHaveBeenCalledWith(
      "den-builder",
      failureNotice(A, msg(BUILDER)),
    );
  });
  it("is not typed to a person, Hub or Den sender", () => {
    const type = jest.fn(async () => true);
    for (const s of [
      { kind: "person" },
      { kind: "hub" },
      { kind: "den" },
    ] as Sender[])
      noticeSender(type)(A, msg(s));
    expect(type).not.toHaveBeenCalled();
  });
  it("a typing that fails is swallowed", () => {
    const type = jest.fn(async () => {
      throw new Error("no agent");
    });
    expect(() => noticeSender(type)(A, msg(BUILDER))).not.toThrow();
  });
});
