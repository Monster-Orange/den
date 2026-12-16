import { describe, expect, it } from "@jest/globals";
import { createOutbox, type OutboxState, type Sender } from "../../../src/outbox/outbox.js";
import { typingRoute, type TypingDeps } from "../../../src/outbox/typing-route.js";
import { waitingOnPersonKind } from "../../../src/outbox/waiting-on-person.js";

const A = "agent-1";
const FROM: Sender = { kind: "agent", name: "den-builder" };
const RT = "den-claude";

const accountScreen = "This session belongs to another account, so nothing was sent. Send a message to choose which account to use.";
const heldBoxScreen = "Another Claude session sent a message: from den-builder\nDeliver this message to Claude\n 1. Yes\n 2. No";
const permissionScreen = "Do you want to create x.txt?\n ❯ 1. Yes\n   2. No";
const promptScreen = "──────────\n❯ \n──────────\n  ⏵⏵ auto mode on";

describe("which box a person has to answer, from the screen", () => {
  it.each([
    ["account-switch", accountScreen],
    ["held-box", heldBoxScreen],
    ["prompt", permissionScreen],
  ])("%s is recognised", (kind, screen) => {
    expect(waitingOnPersonKind(RT, screen)).toBe(kind);
  });
  it("a plain prompt waits on nobody", () => {
    expect(waitingOnPersonKind(RT, promptScreen)).toBeNull();
  });
  it("an empty screen waits on nobody", () => {
    expect(waitingOnPersonKind(RT, "")).toBeNull();
  });
});

const deps = (kind: "account-switch" | "held-box" | "prompt" | null) => {
  const typed: string[] = [];
  const d: TypingDeps = {
    state: async () => "idle",
    hasDraft: () => false,
    waitingOnPerson: async () => kind,
    type: async (_a, text) => (typed.push(text), true),
  };
  return { d, typed };
};
const memStore = () => {
  let s: OutboxState = {};
  return { load: () => structuredClone(s), save: (x: OutboxState) => void (s = structuredClone(x)) };
};

describe("typing never types while a box waits on a person, and the sender can see why", () => {
  it.each(["account-switch", "held-box", "prompt"] as const)("%s: nothing is typed, the message stays waiting with the code", async (kind) => {
    const { d, typed } = deps(kind);
    const o = createOutbox({ store: memStore(), routes: [typingRoute(d)], newId: () => "m1" });
    o.send(A, "hello", FROM);
    await o.tick(A);
    expect(typed).toEqual([]);
    expect(o.status(A)[0]).toMatchObject({ state: "waiting", detail: "agent-waiting-on-person" });
  });
  it("once the person has answered, the message is typed once and the code is gone", async () => {
    let kind: "held-box" | null = "held-box";
    const typed: string[] = [];
    const d: TypingDeps = { state: async () => "idle", hasDraft: () => false, waitingOnPerson: async () => kind, type: async (_a, t) => (typed.push(t), true) };
    const o = createOutbox({ store: memStore(), routes: [typingRoute(d)], newId: () => "m1" });
    o.send(A, "hello", FROM); await o.tick(A);
    kind = null; await o.tick(A);
    expect(typed).toEqual(["[den:m1] hello"]);
    expect(o.status(A)[0].detail).toBeUndefined();
  });
  it("the check is made again right before typing, not only when the route is asked if it is ready", async () => {
    let calls = 0; const typed: string[] = [];
    const d: TypingDeps = {
      state: async () => "idle", hasDraft: () => false,
      waitingOnPerson: async () => (++calls === 1 ? null : "held-box"),
      type: async (_a, t) => (typed.push(t), true),
    };
    const o = createOutbox({ store: memStore(), routes: [typingRoute(d)], newId: () => "m1" });
    o.send(A, "hello", FROM); await o.tick(A);
    expect(typed).toEqual([]);
    expect(o.status(A)[0].state).toBe("waiting");
  });
});
