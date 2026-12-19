import { describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  createOutbox,
  type OutboxState,
  type OutboxStore,
  type Route,
  type Sender,
} from "../../../src/outbox/outbox.js";
import {
  recordHasId,
  recordHeldId,
  recordQueuedId,
} from "../../../src/outbox/record-reader.js";
import {
  locateSession,
  locateSessionById,
} from "../../../src/outbox/session-files.js";
import { socketRoute } from "../../../src/outbox/socket-route.js";

const DEN = { kind: "den" } as const;
const PERSON = { kind: "person" } as const;
const AGENT = "hub-worker-1";

const memoryStore = (): OutboxStore => {
  let data: OutboxState = {};
  return {
    load: () => structuredClone(data),
    save: (s) => void (data = structuredClone(s)),
  };
};

const setup = (o: { typing?: boolean } = {}) => {
  const clock = { t: 1_000_000 };
  const world = {
    started: 0,
    transcript: path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), "stuck-")),
      "t.jsonl",
    ),
    sent: [] as { id: string; text: string }[],
    typed: [] as string[],
    throwNext: false,
  };
  fs.writeFileSync(world.transcript, "");
  const route: Route = {
    ...socketRoute({
      locate: () => ({ path: "/x.sock", key: "k", startedAt: world.started }),
      running: async () => true,
      hasId: async (_a, id) => recordHasId(world.transcript, id),
      queued: async (_a, id, sinceMs) =>
        recordQueuedId(world.transcript, id, sinceMs),
      held: async (_a, id, sinceMs) =>
        recordHeldId(world.transcript, id, sinceMs),
    }),
    handOver: async (_a, id, text) => {
      if (world.throwNext) {
        world.throwNext = false;
        throw new Error("den stopped");
      }
      world.sent.push({ id, text });
      return { ok: true };
    },
  };
  let n = 0;
  const outbox = createOutbox({
    store: memoryStore(),
    routes: o.typing
      ? [
          route,
          {
            id: "typing",
            canConfirm: false,
            ready: async () => true,
            handOver: async (_a: string, id: string) => {
              world.typed.push(id);
              return { ok: true as const };
            },
            seen: async () => false,
          },
        ]
      : [route],
    now: () => clock.t,
    newId: () => `m${++n}`,
    confirmMs: 120_000,
  });
  const append = (o: object) =>
    fs.appendFileSync(world.transcript, `${JSON.stringify(o)}\n`);
  const enqueue = (id: string) =>
    append({
      type: "queue-operation",
      operation: "enqueue",
      timestamp: new Date(clock.t).toISOString(),
      content: `[den:${id}] hello`,
    });
  const restart = () => {
    clock.t += 55_000;
    world.started = clock.t;
  };
  const row = (id: string) => outbox.status(AGENT).find((m) => m.id === id);
  const send = (text: string, sender: Sender = DEN) =>
    outbox.send(AGENT, text, sender);
  return { outbox, clock, world, append, enqueue, restart, row, send };
};

const handThenRestart = async (o: { typing?: boolean } = {}) => {
  const t = setup(o);
  const first = t.send("first");
  await t.outbox.tick(AGENT);
  t.enqueue(first);
  t.restart();
  const second = t.send("second");
  return { ...t, first, second };
};

describe("a row handed to a session that ended (issue 2886)", () => {
  it("stays queued while that session is alive, however long it takes", async () => {
    const t = setup();
    const first = t.send("first");
    await t.outbox.tick(AGENT);
    t.enqueue(first);
    t.clock.t += 3_600_000;
    await t.outbox.tick(AGENT);
    expect([t.row(first)?.state, t.world.sent.length]).toEqual(["handed", 1]);
  });

  it("is not sent again in the first two minutes after the handover", async () => {
    const t = await handThenRestart();
    await t.outbox.tick(AGENT);
    expect(t.world.sent.map((s) => s.id)).toEqual([t.first]);
  });

  it("only queued, never read: sent again once, then the row behind goes out", async () => {
    const t = await handThenRestart();
    t.clock.t += 120_000;
    await t.outbox.tick(AGENT);
    expect(t.world.sent.map((s) => s.id)).toEqual([t.first, t.first, t.second]);
    t.append({ type: "user", message: { content: t.world.sent[1]!.text } });
    await t.outbox.tick(AGENT);
    expect(t.row(t.first)?.state).toBe("delivered");
    expect(t.world.sent.map((s) => s.id)).toEqual([t.first, t.first, t.second]);
  });

  it("killed between being taken off the queue and being read: sent once more", async () => {
    const t = setup();
    const first = t.send("first");
    await t.outbox.tick(AGENT);
    t.enqueue(first);
    t.append({ type: "queue-operation", operation: "dequeue" });
    t.enqueue(first);
    t.restart();
    t.clock.t += 120_000;
    await t.outbox.tick(AGENT);
    expect(t.world.sent.map((s) => s.id)).toEqual([first, first]);
  });

  it("read by the agent before it ended: settles once, no second copy, the row behind goes out", async () => {
    const t = await handThenRestart();
    t.append({ type: "queue-operation", operation: "dequeue" });
    t.append({ type: "user", message: { content: `[den:${t.first}] first` } });
    await t.outbox.tick(AGENT);
    expect(t.row(t.first)?.state).toBe("delivered");
    expect(t.world.sent.map((s) => s.id)).toEqual([t.first, t.second]);
  });

  it("restarted before every copy is read: sent four times, then the row ends and does not block", async () => {
    const t = await handThenRestart();
    for (let i = 0; i < 3; i++) {
      t.clock.t += 120_000;
      await t.outbox.tick(AGENT);
      expect(t.row(t.first)?.state).toBe("handed");
      t.restart();
    }
    t.clock.t += 120_000;
    await t.outbox.tick(AGENT);
    expect(t.row(t.first)?.state).toBe("failed");
    expect(t.world.sent.filter((m) => m.id === t.first)).toHaveLength(4);
    expect(t.row(t.second)?.state).toBe("handed");
  });

  it("a second copy lost without a trace does not block: the old enqueue line no longer counts", async () => {
    const t = await handThenRestart();
    t.clock.t += 120_000;
    t.world.throwNext = true;
    await t.outbox.tick(AGENT);
    t.clock.t += 120_000;
    await t.outbox.tick(AGENT);
    expect(t.row(t.first)?.state).toBe("failed");
    expect(t.world.sent.map((s) => s.id)).toEqual([t.first, t.second]);
  });

  it("a held mark from before this handover no longer counts", async () => {
    const t = await handThenRestart();
    t.append({
      type: "system",
      subtype: "informational",
      timestamp: new Date(t.clock.t - 60_000).toISOString(),
      content: `held «den:${t.first} x»`,
    });
    expect(recordHeldId(t.world.transcript, t.first, t.clock.t)).toBe(false);
    expect(recordHeldId(t.world.transcript, t.first, t.clock.t - 120_000)).toBe(
      true,
    );
  });

  it("an old held mark and a lost second copy: the row does not stay blocked", async () => {
    const t = await handThenRestart();
    t.append({
      type: "system",
      subtype: "informational",
      timestamp: new Date(t.clock.t - 55_000).toISOString(),
      content: `held «den:${t.first} x»`,
    });
    t.clock.t += 120_000;
    t.world.throwNext = true;
    await t.outbox.tick(AGENT);
    t.clock.t += 120_000;
    await t.outbox.tick(AGENT);
    expect([t.row(t.first)?.state, t.row(t.first)?.reason]).toEqual([
      "failed",
      "could-not-confirm",
    ]);
    expect(t.world.sent.map((s) => s.id)).toEqual([t.first, t.second]);
  });

  it("a mark stamped a little before the handover still counts", async () => {
    const t = setup();
    const id = t.send("first");
    t.enqueue(id);
    t.append({
      type: "system",
      subtype: "informational",
      timestamp: new Date(t.clock.t).toISOString(),
      content: `held «den:${id} x»`,
    });
    expect(recordQueuedId(t.world.transcript, id, t.clock.t + 2_000)).toBe(
      true,
    );
    expect(recordHeldId(t.world.transcript, id, t.clock.t + 2_000)).toBe(true);
    expect(recordQueuedId(t.world.transcript, id, t.clock.t + 60_000)).toBe(
      false,
    );
  });

  it("with both routes the second copy stays on the socket", async () => {
    const t = await handThenRestart({ typing: true });
    t.clock.t += 120_000;
    await t.outbox.tick(AGENT);
    expect([t.world.sent.map((s) => s.id), t.world.typed]).toEqual([
      [t.first, t.first, t.second],
      [],
    ]);
  });

  it("a person's / line is never sent again by the socket", async () => {
    const t = setup();
    const id = t.send("/compact", PERSON);
    await t.outbox.tick(AGENT);
    t.restart();
    t.clock.t += 120_000;
    await t.outbox.tick(AGENT);
    expect(t.world.sent.filter((s) => s.id === id)).toEqual([]);
  });
});

describe("the session file says when its process started (issue 2886)", () => {
  it("carries startedAt", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "home-"));
    const dir = path.join(home, ".claude", "sessions");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "7.json"),
      JSON.stringify({ messagingSocketPath: "/a.sock", startedAt: 42 }),
    );
    fs.writeFileSync(path.join(dir, "7.x.key"), "k");
    expect(locateSession(home, 7)).toEqual({
      path: "/a.sock",
      key: "k",
      startedAt: 42,
    });
  });

  it("takes the latest process when two files carry the same session id", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "home-"));
    const dir = path.join(home, ".claude", "sessions");
    fs.mkdirSync(dir, { recursive: true });
    for (const [pid, at] of [
      [3, 10],
      [5, 30],
      [9, 20],
    ] as const) {
      fs.writeFileSync(
        path.join(dir, `${pid}.json`),
        JSON.stringify({
          pid,
          sessionId: "s",
          messagingSocketPath: `/${pid}.sock`,
          startedAt: at,
        }),
      );
      fs.writeFileSync(path.join(dir, `${pid}.x.key`), "k");
    }
    expect(locateSessionById(home, "s")?.startedAt).toBe(30);
  });
});
