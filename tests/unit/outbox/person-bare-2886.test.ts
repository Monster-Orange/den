import { describe, expect, it } from "@jest/globals";
import {
  createOutbox,
  type OutboxState,
  type Route,
  type Sender,
} from "../../../src/outbox/outbox.js";

const mem = () => {
  let d: OutboxState = {};
  return {
    load: () => structuredClone(d),
    save: (s: OutboxState) => void (d = structuredClone(s)),
  };
};

const rig = () => {
  let t = 1_000_000;
  const clock = { now: () => t, advance: (ms: number) => void (t += ms) };
  const transcript: { text: string; at: number }[] = [];
  const socketGot: string[] = [];
  const typedGot: string[] = [];
  const socket: Route = {
    id: "socket",
    canConfirm: true,
    available: async () => true,
    ready: async () => true,
    handOver: async (_a, _i, text) => (socketGot.push(text), { ok: true }),
    seen: async () => false,
    seenText: async (_a, text, afterMs, nth) =>
      transcript.filter((l) => l.text === text && l.at >= afterMs).length >=
      nth + 1,
  };
  const typing: Route = {
    id: "typing",
    canConfirm: false,
    ready: async () => true,
    handOver: async (_a, _i, text) => (typedGot.push(text), { ok: true }),
    seen: async () => false,
  };
  let n = 0;
  const outbox = createOutbox({
    store: mem(),
    routes: [socket, typing],
    now: clock.now,
    newId: () => `m${++n}`,
  });
  const send = (text: string, sender: Sender = { kind: "person" }) =>
    outbox.send("agent-1", text, sender);
  const stateOf = (id: string) =>
    outbox.status("agent-1").find((m) => m.id === id);
  return { clock, transcript, socketGot, typedGot, outbox, send, stateOf };
};

describe("a person's words arrive as typed, with no marker (issue 2886)", () => {
  it("a slash command goes by the typing route only, byte for byte", async () => {
    const r = rig();
    r.send("/help");
    await r.outbox.tick("agent-1");
    expect(r.typedGot).toEqual(["/help"]);
    expect(r.socketGot).toEqual([]);
  });

  it("a plain line goes over the socket bare, once, and is delivered when its text is in the record", async () => {
    const r = rig();
    const id = r.send("hello there");
    await r.outbox.tick("agent-1");
    expect(r.socketGot).toEqual(["hello there"]);
    expect(r.stateOf(id)?.state).toBe("handed");
    r.transcript.push({ text: "hello there", at: r.clock.now() + 50 });
    r.clock.advance(1000);
    await r.outbox.tick("agent-1");
    expect(r.stateOf(id)?.state).toBe("delivered");
    expect(r.socketGot).toEqual(["hello there"]);
  });

  it("two identical lines back to back are each delivered once, matched in order", async () => {
    const r = rig();
    const a = r.send("same words");
    const b = r.send("same words");
    await r.outbox.tick("agent-1");
    r.transcript.push({ text: "same words", at: r.clock.now() + 10 });
    r.clock.advance(500);
    await r.outbox.tick("agent-1");
    expect([r.stateOf(a)?.state, r.stateOf(b)?.state]).toEqual([
      "delivered",
      "handed",
    ]);
    r.transcript.push({ text: "same words", at: r.clock.now() + 10 });
    r.clock.advance(500);
    await r.outbox.tick("agent-1");
    expect([r.stateOf(a)?.state, r.stateOf(b)?.state]).toEqual([
      "delivered",
      "delivered",
    ]);
    expect(r.socketGot).toEqual(["same words", "same words"]);
  });

  it("a slash command is accepted once, needs no record line, is never retried, and is delivered", async () => {
    const r = rig();
    const id = r.send("/clear");
    await r.outbox.tick("agent-1");
    for (let i = 0; i < 6; i++) {
      r.clock.advance(60_000);
      await r.outbox.tick("agent-1");
    }
    expect(r.typedGot).toEqual(["/clear"]);
    expect(r.socketGot).toEqual([]);
    expect(r.stateOf(id)?.state).toBe("delivered");
  });

  it("Den's own notice still carries the marker", async () => {
    const r = rig();
    r.send("notice", { kind: "den" });
    await r.outbox.tick("agent-1");
    expect(r.socketGot[0]).toMatch(/^\[den:m1\] notice$/);
  });
});
