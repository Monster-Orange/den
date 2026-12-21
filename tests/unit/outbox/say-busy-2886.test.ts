import { describe, expect, it, jest } from "@jest/globals";
import {
  createOutbox,
  type OutboxState,
  type Route,
} from "../../../src/outbox/outbox.js";
import { throughOutbox } from "../../../src/outbox/send.js";
import { typeMessage } from "../../../src/ui/server/agent-say.js";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";
import type { AgentRecord } from "../../../src/shared/agents/records.js";

const D = {} as AgentsResolved;
const mem = () => {
  let d: OutboxState = {};
  return {
    load: () => structuredClone(d),
    save: (s: OutboxState) => void (d = structuredClone(s)),
  };
};

describe("a Say message to a busy agent with a socket (issue 2886, bypass 1)", () => {
  it("goes over the socket as a person's message and is never typed", async () => {
    const socketSent: string[] = [];
    const typed: string[] = [];
    const socket: Route = {
      id: "socket",
      canConfirm: true,
      available: async () => true,
      ready: async () => true,
      handOver: async (_a, _i, t) => (socketSent.push(t), { ok: true }),
      seen: async () => false,
    };
    const typing: Route = {
      id: "typing",
      canConfirm: false,
      ready: async () => false,
      handOver: async (_a, _i, t) => (typed.push(t), { ok: true }),
      seen: async () => false,
    };
    const outbox = createOutbox({ store: mem(), routes: [socket, typing] });
    const raw = jest.fn(async () => true as boolean | "not-ready");
    const send = throughOutbox(
      raw as never,
      () => true,
      (async () => outbox) as never,
    );
    const rec = {
      id: "agent-1",
      session: { id: "s1" },
      runtime: "claude",
    } as unknown as AgentRecord;
    await typeMessage(
      D,
      rec,
      "hello there",
      send as never,
      (async () => null) as never,
    );
    expect(socketSent).toHaveLength(1);
    expect(typed).toHaveLength(0);
    expect(raw).not.toHaveBeenCalled();
    expect(outbox.status("agent-1")[0]).toMatchObject({
      route: "socket",
      sender: { kind: "person" },
    });
  });
});
