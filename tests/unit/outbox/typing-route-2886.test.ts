import { describe, expect, it } from "@jest/globals";
import { createOutbox, type OutboxState } from "../../../src/outbox/outbox.js";
import { typingRoute, type TypingDeps } from "../../../src/outbox/typing-route.js";

const AGENT = "den-worker-1";

const deps = (over: Partial<TypingDeps> = {}) => {
  const typed: string[] = [];
  const d: TypingDeps = {
    state: async () => "idle",
    hasDraft: () => false,
    type: async (_agent, text) => {
      typed.push(text);
      return true;
    },
    ...over,
  };
  return { d, typed };
};

describe("typing route: the first plug-in of the outbox (issue 2886)", () => {
  it("cannot confirm, so it never claims delivery", () => {
    expect(typingRoute(deps().d).canConfirm).toBe(false);
    return expect(typingRoute(deps().d).seen(AGENT, "m1")).resolves.toBe(false);
  });

  it("is not ready while the agent is busy", async () => {
    const r = typingRoute(deps({ state: async () => "busy" }).d);
    expect(await r.ready(AGENT)).toBe(false);
  });

  it("is not ready while a person has a draft in the box", async () => {
    const r = typingRoute(deps({ hasDraft: () => true }).d);
    expect(await r.ready(AGENT)).toBe(false);
  });

  it("is ready when the agent is idle and nobody is typing", async () => {
    expect(await typingRoute(deps().d).ready(AGENT)).toBe(true);
  });

  it("hands over by typing exactly the text it is given", async () => {
    const { d, typed } = deps();
    const res = await typingRoute(d).handOver(AGENT, "m1", "[den:m1] hello");
    expect(res).toEqual({ ok: true });
    expect(typed).toEqual(["[den:m1] hello"]);
  });

  it("types nothing and reports agent-not-running for a missing or stopped agent", async () => {
    for (const s of ["missing", "stopped"] as const) {
      const { d, typed } = deps({ state: async () => s });
      const res = await typingRoute(d).handOver(AGENT, "m1", "x");
      expect(res).toEqual({ ok: false, reason: "agent-not-running" });
      expect(typed).toEqual([]);
    }
  });

  it("reports typing-refused when the typing code says no", async () => {
    const { d } = deps({ type: async () => false });
    const res = await typingRoute(d).handOver(AGENT, "m1", "x");
    expect(res).toEqual({ ok: false, reason: "typing-refused" });
  });

  it("through the outbox: one message is typed once and ends as sent-not-confirmed", async () => {
    const { d, typed } = deps();
    let data: OutboxState = {};
    const outbox = createOutbox({
      store: { load: () => structuredClone(data), save: (s) => void (data = structuredClone(s)) },
      routes: [typingRoute(d)],
      newId: () => "m1",
    });
    outbox.send(AGENT, "hello");
    await outbox.tick(AGENT);
    await outbox.tick(AGENT);
    expect(typed).toEqual(["[den:m1] hello"]);
    expect(outbox.status(AGENT)[0].state).toBe("sent-not-confirmed");
  });

  it("through the outbox: a stopped agent fails with a reason, then recovers when it runs again", async () => {
    let state: "stopped" | "idle" = "stopped";
    const { d, typed } = deps({ state: async () => state });
    let data: OutboxState = {};
    const clock = { t: 0 };
    let n = 0;
    const outbox = createOutbox({
      store: { load: () => structuredClone(data), save: (s) => void (data = structuredClone(s)) },
      routes: [typingRoute(d)],
      newId: () => `m${++n}`,
      now: () => clock.t,
      brokenMs: 60_000,
    });
    const a = outbox.send(AGENT, "one");
    await outbox.tick(AGENT);
    expect(outbox.status(AGENT).find((m) => m.id === a)).toMatchObject({ state: "failed", reason: "no-route" });
    state = "idle";
    clock.t += 60_001;
    const b = outbox.send(AGENT, "two");
    await outbox.tick(AGENT);
    expect(typed).toEqual(["[den:m2] two"]);
    expect(outbox.status(AGENT).find((m) => m.id === b)?.state).toBe("sent-not-confirmed");
  });
});
