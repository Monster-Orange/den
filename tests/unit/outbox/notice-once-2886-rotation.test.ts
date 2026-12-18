import { describe, expect, it } from "@jest/globals";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";
import { createOutbox, type OutboxState } from "../../../src/outbox/outbox.js";
import { outboxRoutes } from "../../../src/outbox/routes.js";
import { throughOutbox } from "../../../src/outbox/send.js";
import { typingRoute } from "../../../src/outbox/typing-route.js";

const mem = () => {
  let d: OutboxState = {};
  return {
    load: () => structuredClone(d),
    save: (s: OutboxState) => void (d = structuredClone(s)),
  };
};

describe("a busy agent with no socket gets the notice once, after it reaches its prompt (issue 2886)", () => {
  it("nothing is typed while it is busy; one typing when it goes idle; none after", async () => {
    let state: "busy" | "idle" = "busy";
    const typed: string[] = [];
    const routes = outboxRoutes({
      socketOn: () => true,
      socket: {
        locate: () => null,
        hasId: async () => false,
        running: async () => true,
      },
      typing: typingRoute({
        state: async () => state,
        hasDraft: () => false,
        type: async (_a, text) => (typed.push(text), true),
      }),
    });
    const outbox = createOutbox({ store: mem(), routes });
    const send = throughOutbox(
      (async () => true) as never,
      () => true,
      (async () => outbox) as never,
    );
    await send({} as AgentsResolved, "agent-1", "rotation notice");
    await outbox.tick("agent-1");
    await outbox.tick("agent-1");
    expect(typed).toEqual([]);
    expect(outbox.status("agent-1")[0]).toMatchObject({ state: "waiting" });
    state = "idle";
    await outbox.tick("agent-1");
    expect(typed).toHaveLength(1);
    expect(typed[0]).toContain("rotation notice");
    await outbox.tick("agent-1");
    await outbox.tick("agent-1");
    expect(typed).toHaveLength(1);
  });
});
