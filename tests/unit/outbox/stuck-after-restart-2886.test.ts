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
import { recordHasId, recordQueuedId } from "../../../src/outbox/record-reader.js";
import { locateSession } from "../../../src/outbox/session-files.js";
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

const setup = () => {
  const clock = { t: 1_000_000 };
  const world = {
    started: 0,
    transcript: path.join(fs.mkdtempSync(path.join(os.tmpdir(), "stuck-")), "t.jsonl"),
    sent: [] as { id: string; text: string }[],
  };
  fs.writeFileSync(world.transcript, "");
  const route: Route = {
    ...socketRoute({
      locate: () => ({ path: "/x.sock", key: "k", startedAt: world.started }),
      running: async () => true,
      hasId: async (_a, id) => recordHasId(world.transcript, id),
      queued: async (_a, id) => recordQueuedId(world.transcript, id),
    }),
    handOver: async (_a, id, text) => {
      world.sent.push({ id, text });
      return { ok: true };
    },
  };
  let n = 0;
  const outbox = createOutbox({
    store: memoryStore(),
    routes: [route],
    now: () => clock.t,
    newId: () => `m${++n}`,
    confirmMs: 120_000,
  });
  const append = (o: object) => fs.appendFileSync(world.transcript, `${JSON.stringify(o)}\n`);
  const enqueue = (id: string) =>
    append({ type: "queue-operation", operation: "enqueue", content: `[den:${id}] hello` });
  const restart = () => {
    clock.t += 55_000;
    world.started = clock.t;
  };
  const row = (id: string) => outbox.status(AGENT).find((m) => m.id === id);
  const send = (text: string, sender: Sender = DEN) => outbox.send(AGENT, text, sender);
  return { outbox, clock, world, append, enqueue, restart, row, send };
};

const handThenRestart = async () => {
  const t = setup();
  const first = t.send("first");
  const second = t.send("second");
  await t.outbox.tick(AGENT);
  t.enqueue(first);
  t.restart();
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
    expect(t.world.sent.map((s) => s.id)).toEqual([t.first, t.first]);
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

  it("restarted again before the second copy was read: the row ends and does not block", async () => {
    const t = await handThenRestart();
    t.clock.t += 120_000;
    await t.outbox.tick(AGENT);
    t.restart();
    t.clock.t += 120_000;
    await t.outbox.tick(AGENT);
    expect(t.row(t.first)?.state).toBe("failed");
    expect(t.world.sent.map((s) => s.id)).toEqual([t.first, t.first, t.second]);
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
    fs.writeFileSync(path.join(dir, "7.json"), JSON.stringify({ messagingSocketPath: "/a.sock", startedAt: 42 }));
    fs.writeFileSync(path.join(dir, "7.x.key"), "k");
    expect(locateSession(home, 7)).toEqual({ path: "/a.sock", key: "k", startedAt: 42 });
  });
});
