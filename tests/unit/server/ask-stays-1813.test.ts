import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import {
  NotificationStore,
  bellPrefs,
  bellView,
} from "../../../src/notifications/notifications";
import { Attention } from "../../../src/notifications/attention";
import { typeMessage } from "../../../src/ui/server/agent-say";
import { notificationDeps } from "../../../src/notifications/notification-service";
import { sendsLine } from "../../../src/sessions/sends-line";

const FIRST = "A or B?";
const SECOND = "Pick a colour?";
let dir = "";
let clock = Date.parse("2026-01-02T03:04:05.000Z");
let marks = "m";
let ended = new Map<string, "stopped" | "exited">();

function mk(hooked = true) {
  const store = new NotificationStore(dir, () => new Date(clock));
  const a = new Attention({
    store,
    outputMark: async () => marks,
    nameOf: () => "Builder",
    now: () => clock,
    hooked: () => hooked,
    ended: async () => ended,
  });
  return { store, a };
}

const ask = async (a: Attention) => {
  await a.event("ag-1", "web", {
    event: "waiting",
    why: "asked",
    text: FIRST,
  });
  clock += 20_000;
};

const openAsks = (store: NotificationStore) =>
  bellView(store.list(), bellPrefs(null), clock).recent.filter(
    (n) => n.subject === "agent:ag-1" && n.msg?.key === "bell.m.asked",
  );

const prompt = (a: Attention) =>
  a.event("ag-1", "web", { event: "resumed", from: "prompt" });
const tool = (a: Attention) =>
  a.event("ag-1", "web", { event: "resumed", from: "tool", what: "Bash" });
const permission = (a: Attention) =>
  a.event("ag-1", "web", {
    event: "waiting",
    why: "permission",
    hooked: true,
    what: "Bash",
  });
const finished = (a: Attention) =>
  a.event("ag-1", "web", { event: "finished" });

function kept(a: Attention, store: NotificationStore) {
  expect(a.waitingNow().get("ag-1")).toBe("asked");
  expect(openAsks(store)).toHaveLength(1);
}

function gone(a: Attention, store: NotificationStore) {
  expect(a.waitingNow().has("ag-1")).toBe(false);
  expect(openAsks(store)).toHaveLength(0);
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-ask-stays-"));
  clock = Date.parse("2026-01-02T03:04:05.000Z");
  marks = "m";
  ended = new Map();
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("an ask_human question stays until it is answered", () => {
  it("another agent's message starts two more turns", async () => {
    const { store, a } = mk();
    await ask(a);
    for (let turn = 0; turn < 2; turn++) {
      await prompt(a);
      await tool(a);
      await finished(a);
      clock += 60_000;
    }
    kept(a, store);
  });

  it("more tool calls in the same turn, then the turn ends", async () => {
    const { store, a } = mk();
    await ask(a);
    await tool(a);
    await tool(a);
    await finished(a);
    kept(a, store);
  });

  it("a permission prompt comes and goes after it", async () => {
    const { store, a } = mk();
    await ask(a);
    await permission(a);
    expect(a.waitingNow().get("ag-1")).toBe("permission");
    expect(openAsks(store)).toHaveLength(1);
    clock += 5_000;
    await tool(a);
    kept(a, store);
  });

  it("the person answers a permission prompt in the terminal", async () => {
    const { store, a } = mk();
    await ask(a);
    await permission(a);
    a.typed("ag-1", true);
    kept(a, store);
  });

  it("the person only presses keys, without sending", async () => {
    const { store, a } = mk();
    await ask(a);
    a.typed("ag-1", false);
    kept(a, store);
  });

  it("output moves in an agent without hooks", async () => {
    const { store, a } = mk(false);
    await ask(a);
    marks = "moved";
    await a.check();
    marks = "moved again";
    await a.check();
    kept(a, store);
  });

  it("Den restarts after the person opened the bell", async () => {
    const first = mk();
    await ask(first.a);
    first.store.markRead({ all: true });
    const { store, a } = mk();
    await a.check();
    await prompt(a);
    kept(a, store);
  });

  it("the agent restarts", async () => {
    const { store, a } = mk();
    await ask(a);
    ended = new Map([["ag-1", "exited"]]);
    await a.check();
    ended = new Map();
    await a.event("ag-1", "web", { event: "resumed", from: "session" });
    await prompt(a);
    kept(a, store);
  });
});

describe("what does end a question", () => {
  it("the person sends an answer in the terminal", async () => {
    const { store, a } = mk();
    await ask(a);
    await prompt(a);
    a.typed("ag-1", true);
    gone(a, store);
  });

  it("the person answers from Hub, even during a permission prompt", async () => {
    const { store, a } = mk();
    await ask(a);
    await permission(a);
    a.answered("ag-1");
    expect(openAsks(store)).toHaveLength(0);
  });

  it("the agent withdraws it", async () => {
    const { store, a } = mk();
    await ask(a);
    const id = openAsks(store)[0].id;
    a.settle("ag-1", id, { reason: "done another way", by: "agent" });
    expect(a.waitingNow().has("ag-1")).toBe(false);
    expect(openAsks(store).filter((n) => !n.settled)).toHaveLength(0);
  });

  it("the person dismisses it by hand, after answering where Den can't see", async () => {
    const { store, a } = mk();
    await ask(a);
    await prompt(a);
    kept(a, store);
    store.markRead({ subject: "agent:ag-1" });
    store.clearRead({ subject: "agent:ag-1" });
    await a.check();
    gone(a, store);
  });

  it("dismissed, then the turn ends before the next sweep: it is a finish", async () => {
    const { store, a } = mk();
    await ask(a);
    store.markRead({ subject: "agent:ag-1" });
    store.clearRead({ subject: "agent:ag-1" });
    await finished(a);
    expect(store.list().map((n) => n.kind)).toContain("finished");
    gone(a, store);
  });

  it("the agent stops after an answer Den couldn't see", async () => {
    const { store, a } = mk();
    await ask(a);
    await prompt(a);
    a.gone("ag-1");
    gone(a, store);
  });

  it("the agent stops", async () => {
    const { store, a } = mk();
    await ask(a);
    a.gone("ag-1");
    gone(a, store);
  });

  it("the agent is found stopped", async () => {
    const { store, a } = mk();
    await ask(a);
    ended = new Map([["ag-1", "stopped"]]);
    await a.check();
    gone(a, store);
  });
});

describe("what the reviewers found", () => {
  const dialog = (a: Attention) =>
    a.event("ag-1", "web", {
      event: "waiting",
      why: "asked",
      text: SECOND,
      dialog: true,
      hooked: true,
    });

  it("a question dialog later doesn't overwrite it; its answer ends only the dialog", async () => {
    const { store, a } = mk();
    await ask(a);
    await dialog(a);
    expect(
      openAsks(store)
        .map((n) => n.msg?.vars.text)
        .sort(),
    ).toEqual([FIRST, SECOND]);
    clock += 5_000;
    await tool(a);
    kept(a, store);
    expect(openAsks(store)[0].msg?.vars.text).toBe(FIRST);
  });

  it("after a Den restart, dismissing it clears the waiting mark", async () => {
    const first = mk();
    await ask(first.a);
    const { store, a } = mk();
    await a.check();
    store.markRead({ subject: "agent:ag-1" });
    store.clearRead({ subject: "agent:ag-1" });
    await a.check();
    gone(a, store);
  });

  it("arrow then Enter on a permission prompt leaves the question", async () => {
    const { store, a } = mk();
    await ask(a);
    await permission(a);
    a.typed("ag-1", false, true);
    a.typed("ag-1", true);
    kept(a, store);
    await tool(a);
    a.typed("ag-1", true);
    gone(a, store);
  });

  it("a turn that ends while it is open is still reported ended", async () => {
    const turns: string[] = [];
    const store = new NotificationStore(dir, () => new Date(clock));
    const a = new Attention({
      store,
      outputMark: async () => marks,
      nameOf: () => "Builder",
      now: () => clock,
      hooked: () => true,
      turnEnded: (agent) => turns.push(agent),
    });
    await ask(a);
    await finished(a);
    expect(turns).toEqual(["ag-1"]);
  });

  it("a message from Den's message box answers it", async () => {
    const answered: string[] = [];
    const attention = notificationDeps().attention;
    const real = attention.answered.bind(attention);
    attention.answered = (agent: string) => void answered.push(agent);
    try {
      await typeMessage(
        {} as never,
        { id: "ag-1" } as never,
        "A",
        async () => true,
        async () => null,
      );
    } finally {
      attention.answered = real;
    }
    expect(answered).toEqual(["ag-1"]);
  });

  it("pasting several lines isn't sending them", () => {
    expect(sendsLine(Buffer.from("\u001b[200~a\rb\r\u001b[201~"))).toBe(false);
    expect(sendsLine(Buffer.from("\u001b\r"))).toBe(false);
    expect(sendsLine(Buffer.from("\r"))).toBe(true);
  });
});

describe("a later question still alerts the person", () => {
  it("alerts for each new question or dialog, once for a repeat", async () => {
    const alerts: string[] = [];
    const store = new NotificationStore(dir, () => new Date(clock));
    const a = new Attention({
      store,
      outputMark: async () => marks,
      nameOf: () => "Builder",
      now: () => clock,
      hooked: () => true,
      alert: (n) => alerts.push(n.why),
    });
    const say = async (text: string, dialog?: boolean) => {
      await a.event("ag-1", "web", {
        event: "waiting",
        why: "asked",
        text,
        ...(dialog ? { dialog } : {}),
      });
      clock += 3_600_000;
    };
    await say(FIRST);
    await say(FIRST);
    expect(alerts).toHaveLength(1);
    await say(SECOND);
    await say("third", true);
    expect(alerts).toHaveLength(3);
  });
});
