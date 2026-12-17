import { describe, expect, it } from "@jest/globals";
import { QueueAge } from "../../../src/hub-link/hub-delivery-work.js";
import { typeFor } from "../../../src/hub-link/hub-delivery-service.js";
import { typingRoute, type TypingDeps } from "../../../src/outbox/typing-route.js";

describe("issue 2802: the delivery id reaches the typing on every route", () => {
  it("the outbox hands its message id to deps.type", async () => {
    const calls: unknown[][] = [];
    const d: TypingDeps = {
      state: async () => "idle",
      hasDraft: () => false,
      type: async (...a) => (calls.push(a), true),
    };
    await typingRoute(d).handOver("agent-1", "m-1", "the text", "inc-1");
    expect(calls).toEqual([["agent-1", "the text", "inc-1", "m-1"]]);
  });

  it("a Hub batch of two deliveries reaches agents.type with both ids", async () => {
    const calls: unknown[][] = [];
    const agents = { type: async (...a: unknown[]) => (calls.push(a), true) };
    const age = new QueueAge(() => Date.now());
    await age.type(agents as never, "agent-1", [{ id: "id1" }, { id: "id2" }] as never, "batch");
    expect(calls.map((c) => c[3])).toEqual(["id1|id2"]);
  });

  it("typeFor hands the delivery id to ops.typeIntoAgent", async () => {
    const calls: { opts: unknown }[] = [];
    const ops = {
      typeIntoAgent: async (_d: unknown, _id: string, _text: string, opts?: unknown) => (calls.push({ opts }), true),
    };
    await typeFor(ops as never, {} as never)("agent-1", "hello", undefined, "id1|id2");
    expect(calls[0].opts).toMatchObject({ deliveryId: "id1|id2" });
  });
});
