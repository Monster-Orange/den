import { describe, expect, it } from "@jest/globals";
import {
  createOutbox,
  type OutboxState,
  type Route,
  type Sender,
} from "../../../src/outbox/outbox.js";
import {
  typingRoute,
  type TypingDeps,
} from "../../../src/outbox/typing-route.js";
import { waitingOnPersonKind } from "../../../src/outbox/waiting-on-person.js";

const A = "agent-1";
const FROM: Sender = { kind: "agent", name: "den-builder" };
const RT = "den-claude";

const accountScreen =
  "This session belongs to another account, so nothing was sent. Send a message to choose which account to use.";
const heldBoxScreen =
  "Another Claude session sent a message: from den-builder\nDeliver this message to Claude\n 1. Yes\n 2. No";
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
  it("a question quoted above an empty input box waits on nobody", () => {
    const quoted = `${permissionScreen}\n\n${promptScreen}`;
    expect(waitingOnPersonKind(RT, quoted)).toBeNull();
  });
  it("a held box quoted above an empty input box waits on nobody", () => {
    const quoted = `${heldBoxScreen}\n\n${promptScreen}`;
    expect(waitingOnPersonKind(RT, quoted)).toBeNull();
  });
  it("an account notice above a live input box still waits", () => {
    const shown = `${accountScreen}\n\n${promptScreen}`;
    expect(waitingOnPersonKind(RT, shown)).toBe("account-switch");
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
  return {
    load: () => structuredClone(s),
    save: (x: OutboxState) => void (s = structuredClone(x)),
  };
};

describe("typing never types while a box waits on a person, and the sender can see why", () => {
  it.each(["account-switch", "held-box", "prompt"] as const)(
    "%s: nothing is typed, the message stays waiting with the code",
    async (kind) => {
      const { d, typed } = deps(kind);
      const o = createOutbox({
        store: memStore(),
        routes: [typingRoute(d)],
        newId: () => "m1",
      });
      o.send(A, "hello", FROM);
      await o.tick(A);
      expect(typed).toEqual([]);
      expect(o.status(A)[0]).toMatchObject({
        state: "waiting",
        detail: "agent-waiting-on-person",
      });
    },
  );
  it("once the person has answered, the message is typed once and the code is gone", async () => {
    let kind: "held-box" | null = "held-box";
    const typed: string[] = [];
    const d: TypingDeps = {
      state: async () => "idle",
      hasDraft: () => false,
      waitingOnPerson: async () => kind,
      type: async (_a, t) => (typed.push(t), true),
    };
    const o = createOutbox({
      store: memStore(),
      routes: [typingRoute(d)],
      newId: () => "m1",
    });
    o.send(A, "hello", FROM);
    await o.tick(A);
    kind = null;
    await o.tick(A);
    expect(typed).toEqual(["[den:m1] hello"]);
    expect(o.status(A)[0].detail).toBeUndefined();
  });
  it("the check is made again right before typing, not only when the route is asked if it is ready", async () => {
    let calls = 0;
    const typed: string[] = [];
    const d: TypingDeps = {
      state: async () => "idle",
      hasDraft: () => false,
      waitingOnPerson: async () => (++calls === 1 ? null : "held-box"),
      type: async (_a, t) => (typed.push(t), true),
    };
    const o = createOutbox({
      store: memStore(),
      routes: [typingRoute(d)],
      newId: () => "m1",
    });
    o.send(A, "hello", FROM);
    await o.tick(A);
    expect(typed).toEqual([]);
    expect(o.status(A)[0].state).toBe("waiting");
  });
});

describe("handed but not read: the sender sees why (issue 2886, trial dialog-stuck)", () => {
  it("while the agent waits on a person, a handed message says so, then clears when it is read", async () => {
    let read = false;
    let waiting: string | undefined = "agent-waiting-on-person";
    const socket: Route = {
      id: "socket",
      canConfirm: true,
      ready: async () => true,
      handOver: async () => ({ ok: true }),
      seen: async () => read,
    };
    const typing: Route = {
      id: "typing",
      canConfirm: false,
      ready: async () => !waiting,
      blocked: async () => waiting,
      handOver: async () => ({ ok: true }),
      seen: async () => false,
    };
    const t = { t: 1_000_000 };
    let n = 0;
    let d: OutboxState = {};
    const o = createOutbox({
      store: {
        load: () => structuredClone(d),
        save: (s) => void (d = structuredClone(s)),
      },
      routes: [socket, typing],
      now: () => t.t,
      newId: () => `m${++n}`,
      confirmMs: 1000,
    });
    o.send("a", "hi", { kind: "den" });
    await o.tick("a");
    t.t += 5;
    await o.tick("a");
    expect(o.status("a")[0]).toMatchObject({
      state: "handed",
      detail: "agent-waiting-on-person",
    });
    waiting = undefined;
    read = true;
    await o.tick("a");
    expect(o.status("a")[0].state).toBe("delivered");
    expect(o.status("a")[0].detail).toBeUndefined();
  });
});
