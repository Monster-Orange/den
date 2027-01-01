import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { waitingBell } from "../../../src/outbox/bell.js";
import {
  createOutbox,
  type OutboxMsg,
  type OutboxState,
} from "../../../src/outbox/outbox.js";
import { typingRoute } from "../../../src/outbox/typing-route.js";
import type { AgentRecord } from "../../../src/shared/agents/records.js";

let dir = "";
const clock = 1_000_000;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "r2886-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function rig() {
  const screen = { state: "idle" as "idle" | "busy", takes: false };
  const told: OutboxMsg[][] = [];
  let saved: OutboxState = {};
  const outbox = createOutbox({
    store: {
      load: () => structuredClone(saved),
      save: (x) => void (saved = structuredClone(x)),
    },
    now: () => clock,
    onRefused: (_agent, waiting) => void told.push(waiting),
    routes: [
      typingRoute({
        state: async () => screen.state,
        hasDraft: () => false,
        type: async () => screen.takes,
      }),
    ],
  });
  outbox.send("s8", "hello", { kind: "person" });
  const message = () => outbox.status("s8")[0]!;
  return { outbox, screen, told, message };
}

describe("issue 2886: a message the typing route refuses", () => {
  it("records why, and keeps it while the words sit in the box", async () => {
    const t = rig();
    await t.outbox.tick("s8");
    expect([t.message().state, t.message().detail]).toEqual([
      "waiting",
      "not_at_prompt",
    ]);
    t.screen.state = "busy";
    await t.outbox.tick("s8");
    expect(t.message().detail).toBe("not_at_prompt");
    expect(t.told.at(-1)!.map((m) => m.id)).toEqual([t.message().id]);
  });

  it("drops the reason once the message is handed over", async () => {
    const t = rig();
    await t.outbox.tick("s8");
    t.screen.takes = true;
    await t.outbox.tick("s8");
    expect(t.message().detail).toBeUndefined();
    expect(t.told.at(-1)).toEqual([]);
  });
});

describe("issue 2886: a bell hook that throws", () => {
  const throwing = (keepSettledMs?: number) => {
    let saved: OutboxState = {};
    const outbox = createOutbox({
      store: {
        load: () => structuredClone(saved),
        save: (x) => void (saved = structuredClone(x)),
      },
      now: () => clock,
      ...(keepSettledMs === undefined ? {} : { keepSettledMs }),
      onRefused: () => {
        throw new Error("hub.url");
      },
      routes: [
        typingRoute({
          state: async () => "idle",
          hasDraft: () => false,
          type: async () => true,
        }),
      ],
    });
    outbox.send("s8", "hello", { kind: "person" });
    return outbox;
  };

  it("leaves a handed over message handed over", async () => {
    const outbox = throwing();
    await expect(outbox.tick("s8")).resolves.toBeUndefined();
    expect(outbox.status("s8")[0]!.state).toBe("sent-not-confirmed");
  });

  it("still lets the settled message be pruned", async () => {
    const outbox = throwing(0);
    await outbox.tick("s8").catch(() => undefined);
    expect(outbox.status("s8")).toEqual([]);
  });
});

describe("issue 2886: the bell for a refused message", () => {
  const waiting = (createdAt: number) =>
    [{ id: "m1", createdAt }] as unknown as OutboxMsg[];
  const bell = (store: NotificationStore, list: OutboxMsg[]) =>
    waitingBell("s8", list, {
      store,
      recOf: () => ({ id: "s8", workspace: "north" }) as unknown as AgentRecord,
      now: clock,
      afterMs: 60_000,
    });
  const keys = (store: NotificationStore) =>
    store.list().map((n) => [n.msg?.key, n.subject]);

  it("rings after the usual wait, and goes once nothing waits", () => {
    const store = new NotificationStore(dir, () => new Date(clock));
    bell(store, waiting(clock - 59_000));
    expect(keys(store)).toEqual([]);
    bell(store, waiting(clock - 61_000));
    expect(keys(store)).toEqual([
      ["bell.m.notAtPrompt", "record:message-waiting:s8"],
    ]);
    bell(store, []);
    expect(keys(store)).toEqual([]);
  });

  it("stays silent while the agent works or is stopped", () => {
    const store = new NotificationStore(dir, () => new Date(clock));
    const ring = (quiet: boolean) =>
      waitingBell("s9", waiting(clock - 61_000), {
        store,
        recOf: () =>
          ({ id: "s9", workspace: "north" }) as unknown as AgentRecord,
        now: clock,
        afterMs: 60_000,
        quiet,
      });
    ring(true);
    expect(keys(store)).toEqual([]);
    ring(false);
    expect(keys(store)).toEqual([
      ["bell.m.notAtPrompt", "record:message-waiting:s9"],
    ]);
  });

  it("looks for a bell to remove once, not on every tick", () => {
    let removals = 0;
    const store = {
      add: () => null,
      withdraw: () => (removals++, false),
    };
    for (let i = 0; i < 3; i++)
      waitingBell("s10", [], {
        store,
        recOf: () => null,
        now: clock,
        afterMs: 0,
      });
    expect(removals).toBe(1);
  });
});
