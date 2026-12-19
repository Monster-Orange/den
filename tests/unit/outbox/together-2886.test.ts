import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  recordCountText,
  recordHasId,
} from "../../../src/outbox/record-reader.js";
import { describe, expect, it } from "@jest/globals";
import {
  createOutbox,
  type OutboxState,
  type OutboxStore,
  type Route,
  type Sender,
} from "../../../src/outbox/outbox.js";
import { socketRoute } from "../../../src/outbox/socket-route.js";

const DEN = { kind: "den" } as const;
const PERSON = { kind: "person" } as const;
const AGENT = "den-worker-1";
const CONFIRM_MS = 120_000;

const memoryStore = (): OutboxStore => {
  let data: OutboxState = {};
  return {
    load: () => structuredClone(data),
    save: (s) => void (data = structuredClone(s)),
  };
};

type Reads = {
  countText?: (text: string, after: number) => number;
  hasId?: (id: string) => boolean;
};

const rig = (reads: Reads = {}) => {
  const clock = { t: 1_000_000 };
  const world = {
    started: 0,
    queued: new Set<string>(),
    read: new Set<string>(),
    lines: [] as string[],
    sent: [] as { id: string; text: string }[],
    typed: [] as string[],
    all: [] as string[],
    fail: new Set<string>(),
    stopDuring: new Set<string>(),
  };
  const socket: Route = {
    ...socketRoute({
      locate: () => ({ path: "/x.sock", key: "k", startedAt: world.started }),
      running: async () => true,
      hasId: async (_a, id) => reads.hasId?.(id) ?? world.read.has(id),
      queued: async (_a, id) => world.queued.has(id),
      countText: async (_a, text, after) =>
        reads.countText?.(text, after) ??
        world.lines.filter((l) => l === text).length,
    }),
    handOver: async (_a, id, text) => {
      if (world.stopDuring.delete(id)) throw new Error("den stopped");
      if (world.fail.has(id))
        return { ok: false, reason: "socket-unreachable" };
      world.sent.push({ id, text });
      world.all.push(id);
      world.queued.add(id);
      return { ok: true };
    },
  };
  const typing: Route = {
    id: "typing",
    canConfirm: false,
    ready: async () => true,
    handOver: async (_a, id) => (
      world.typed.push(id),
      world.all.push(id),
      { ok: true }
    ),
    seen: async () => false,
  };
  const store = memoryStore();
  let n = 0;
  const boot = () =>
    createOutbox({
      store,
      routes: [socket, typing],
      now: () => clock.t,
      newId: () => `m${++n}`,
      confirmMs: CONFIRM_MS,
    });
  const outbox = boot();
  const send = (text: string, sender: Sender = DEN) =>
    outbox.send(AGENT, text, sender);
  const tick = () => outbox.tick(AGENT);
  const stateOf = (id: string) =>
    outbox.status(AGENT).find((m) => m.id === id)?.state;
  const ids = () => world.sent.map((s) => s.id);
  const readIt = (id: string) => {
    world.queued.delete(id);
    world.read.add(id);
  };
  const restartAgent = () => {
    clock.t += 1000;
    world.started = clock.t;
    world.queued.clear();
  };
  return { clock, world, boot, send, tick, stateOf, ids, readIt, restartAgent };
};

const five = (r: ReturnType<typeof rig>) =>
  ["one", "two", "three", "four", "five"].map((t) => r.send(t));

const later = async (r: ReturnType<typeof rig>, n: number) => {
  for (let i = 0; i < n; i++) {
    r.clock.t += CONFIRM_MS + 1000;
    await r.tick();
  }
};

describe("issue 2886: a busy agent is handed every waiting message", () => {
  it("in one pass, in order, each its own message with its own id", async () => {
    const r = rig();
    const all = five(r);
    await r.tick();
    expect(r.ids()).toEqual(all);
    r.world.sent.forEach((s, i) => expect(s.text).toContain(`[den:${all[i]}]`));
    expect(all.map(r.stateOf)).toEqual(Array(5).fill("handed"));
    expect(r.world.typed).toEqual([]);
  });

  it("sends none a second time while they are queued, and each is delivered once read", async () => {
    const r = rig();
    const all = five(r);
    await r.tick();
    r.clock.t += CONFIRM_MS * 3;
    await r.tick();
    expect(r.ids()).toEqual(all);
    all.forEach(r.readIt);
    await r.tick();
    expect(all.map(r.stateOf)).toEqual(Array(5).fill("delivered"));
    expect(r.ids()).toEqual(all);
  });

  it("hands a later one over while an earlier one is not read", async () => {
    const r = rig();
    const a = r.send("one");
    await r.tick();
    const b = r.send("two");
    await r.tick();
    expect(r.ids()).toEqual([a, b]);
  });

  it("after the agent restarts, sends the unread ones again, in order, before any newer one", async () => {
    const r = rig();
    const a = r.send("one");
    await r.tick();
    r.clock.t += 2000;
    const b = r.send("two");
    await r.tick();
    r.restartAgent();
    const c = r.send("three");
    await r.tick();
    expect(r.ids()).toEqual([a, b]);
    r.clock.t += CONFIRM_MS - 2000;
    await r.tick();
    expect(r.ids()).toEqual([a, b, a]);
    expect(r.stateOf(c)).toBe("waiting");
    r.clock.t += CONFIRM_MS;
    r.world.typed.length = 0;
    await r.tick();
    expect(r.ids()).toEqual([a, b, a, b, c]);
    expect(r.world.typed).toEqual([]);
  });

  it("after Den restarts, sends nothing twice and hands the newer ones over", async () => {
    const r = rig();
    const a = r.send("one");
    await r.tick();
    const again = r.boot();
    const b = r.send("two");
    await again.tick(AGENT);
    expect(r.ids()).toEqual([a, b]);
  });

  it("holds the ones behind a handover Den stopped in the middle of", async () => {
    const r = rig();
    const a = r.send("one");
    const b = r.send("two");
    r.world.stopDuring.add(a);
    await r.tick();
    await r.boot().tick(AGENT);
    expect(r.world.all).toEqual([]);
    r.clock.t += CONFIRM_MS;
    await r.boot().tick(AGENT);
    expect(r.world.all).toEqual([a, b]);
  });

  it("keeps the typed route one at a time: a command waits for what is ahead, and holds what is behind", async () => {
    const r = rig();
    const a = r.send("one");
    const cmd = r.send("/help", PERSON);
    const b = r.send("two");
    await r.tick();
    expect(r.ids()).toEqual([a]);
    expect(r.world.typed).toEqual([]);
    r.readIt(a);
    await r.tick();
    expect(r.world.typed).toEqual([cmd]);
    expect(r.ids()).toEqual([a, b]);
  });

  it("does not type a later one ahead of one the socket still holds", async () => {
    const r = rig();
    const a = r.send("one");
    const b = r.send("two");
    r.world.fail.add(b);
    await r.tick();
    expect(r.ids()).toEqual([a]);
    expect(r.world.typed).toEqual([]);
    expect(r.stateOf(b)).toBe("waiting");
    r.readIt(a);
    await r.tick();
    expect(r.world.typed).toEqual([b]);
  });

  it("hands a person's words over only when nothing ahead is unread, bare", async () => {
    const r = rig();
    const a = r.send("one");
    const p = r.send("go on", PERSON);
    const b = r.send("two");
    await r.tick();
    expect(r.ids()).toEqual([a]);
    expect(r.stateOf(p)).toBe("waiting");
    r.readIt(a);
    await r.tick();
    expect(r.ids()).toEqual([a, p, b]);
    expect(r.world.sent.map((s) => s.text.startsWith("[den:"))).toEqual([
      true,
      false,
      true,
    ]);
  });

  it("keeps the person's words behind another message across a restart", async () => {
    const r = rig();
    r.send("one");
    const p = r.send("please stop", PERSON);
    await r.tick();
    r.restartAgent();
    const before = r.world.sent.length;
    for (let i = 0; i < 5; i++) {
      r.clock.t += CONFIRM_MS + 1000;
      await r.tick();
      for (const s of r.world.sent.slice(before)) r.readIt(s.id);
    }
    expect(r.ids().slice(before)).toContain(p);
  });

  it("two restarts before anything is read lose none", async () => {
    const r = rig();
    const all = five(r);
    await r.tick();
    for (let i = 0; i < 2; i++) {
      r.restartAgent();
      r.clock.t += CONFIRM_MS + 1000;
      await r.tick();
    }
    r.clock.t += CONFIRM_MS + 1000;
    await r.tick();
    expect(all.map(r.stateOf)).toEqual(Array(5).fill("handed"));
    all.forEach(r.readIt);
    await r.tick();
    expect(all.map(r.stateOf)).toEqual(Array(5).fill("delivered"));
  });

  it("never resends a person's message the agent read in a wrapped record, over two restarts", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2886-"));
    const file = path.join(dir, "t.jsonl");
    const r = rig({
      countText: (text, after) => recordCountText(file, text, after),
    });
    const p = r.send("please stop", PERSON);
    await r.tick();
    r.world.queued.delete(p);
    fs.writeFileSync(
      file,
      `${JSON.stringify({
        type: "user",
        timestamp: new Date(r.clock.t).toISOString(),
        message: {
          role: "user",
          content:
            "Another Claude session sent a message:\nplease stop\n\nnote",
        },
      })}\n`,
    );
    for (let i = 0; i < 2; i++) {
      r.restartAgent();
      r.clock.t += CONFIRM_MS + 1000;
      await r.tick();
    }
    await later(r, 3);
    expect(r.world.all).toEqual([p]);
    expect(r.stateOf(p)).toBe("sent-not-confirmed");
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it.each([
    ["Den", { kind: "den" } as const, "user"],
    ["another agent", { kind: "agent", name: "den-worker-2" } as const, "user"],
    ["Den, mid-turn", { kind: "den" } as const, "attachment"],
  ])(
    "finds a message from %s in a wrapped record and never resends it",
    async (_name, sender, type) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2886-"));
      const file = path.join(dir, "t.jsonl");
      fs.writeFileSync(file, "");
      const r = rig({ hasId: (id) => recordHasId(file, id) });
      const m = r.send("status please", sender);
      await r.tick();
      r.world.queued.delete(m);
      const wrapped = `Another Claude session sent a message:\n${r.world.sent[0]!.text}\n\nnote`;
      fs.writeFileSync(
        file,
        `${JSON.stringify(
          type === "user"
            ? { type, message: { role: "user", content: wrapped } }
            : { type, attachment: { type: "queued_command", prompt: wrapped } },
        )}\n`,
      );
      for (let i = 0; i < 2; i++) {
        r.restartAgent();
        r.clock.t += CONFIRM_MS + 1000;
        await r.tick();
      }
      await later(r, 3);
      expect(r.world.all).toEqual([m]);
      expect(r.stateOf(m)).toBe("delivered");
      fs.rmSync(dir, { recursive: true, force: true });
    },
  );
});
