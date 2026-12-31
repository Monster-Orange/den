import { describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  createOutbox,
  type OutboxState,
  type Route,
  type Sender,
} from "../../../src/outbox/outbox.js";
import { recordSeenId } from "../../../src/outbox/record-reader.js";
import { sessionStartedAt } from "../../../src/outbox/session-files.js";
import { typingRoute } from "../../../src/outbox/typing-route.js";

const A = "agent-1";
const FROM: Sender = { kind: "agent", name: "den-builder" };
const CONFIRM = 1000;

const mem = () => {
  let d: OutboxState = {};
  return {
    load: () => structuredClone(d),
    save: (s: OutboxState) => void (d = structuredClone(s)),
  };
};

const idOf = (text: string) => /^\[den:([^\] ]+)/.exec(text)?.[1] as string;

const world = (hasRecord = true) => {
  const typed: string[] = [];
  const w = {
    typed,
    record: new Set<string>(),
    queued: new Set<string>(),
    held: new Set<string>(),
    back: new Set<string>(),
    interrupted: false,
    lost: null as "past" | "unlisted" | null,
    launch: "a",
    unreadable: false,
    startedAt: 0,
  };
  const route = typingRoute({
    state: async () => "idle",
    hasDraft: () => false,
    type: async (_a, text) => {
      typed.push(text);
      if (w.interrupted) throw new Error("interrupted");
      return true;
    },
    record: {
      looks: () => hasRecord,
      hasId: async (_a, id) => (w.unreadable ? null : w.record.has(id)),
      queued: async (_a, id) => w.queued.has(id),
      held: async (_a, id) => w.held.has(id),
      takenBack: async (_a, id) => w.back.has(id),
      lost: async () => w.lost,
      launch: () => w.launch,
      restarted: async (_a, sinceMs) => w.startedAt > sinceMs,
    },
  });
  return { ...w, w, route };
};

const silentSocket = () => {
  const sent: string[] = [];
  const route: Route = {
    id: "socket",
    canConfirm: true,
    ready: async () => true,
    handOver: async (_a, _id, text) => (sent.push(idOf(text)), { ok: true }),
    seen: async () => false,
  };
  return { route, sent };
};

const setup = (routes: Route[], store = mem()) => {
  const t = { t: 1_000_000 };
  let n = 0;
  const o = createOutbox({
    store,
    routes,
    now: () => t.t,
    newId: () => `m${++n}`,
    confirmMs: CONFIRM,
  });
  const later = async () => {
    t.t += CONFIRM + 1;
    await o.tick(A);
  };
  return { o, t, later, row: () => o.status(A)[0]! };
};

describe("a message Den cannot confirm ends as could-not-confirm (issue 2886)", () => {
  it("socket copy then typed copy, neither found: failed after two", async () => {
    const s = silentSocket();
    const ty = world();
    const { o, later, row } = setup([s.route, ty.route]);
    o.send(A, "hello", FROM);
    await o.tick(A);
    await later();
    expect(row()).toMatchObject({ state: "handed", handovers: 2 });
    await later();
    await later();
    expect(row()).toMatchObject({
      state: "failed",
      reason: "could-not-confirm",
      handovers: 2,
    });
    expect(s.sent).toHaveLength(1);
    expect(ty.typed).toHaveLength(1);
  });

  it("typed first and found late: delivered, one copy", async () => {
    const ty = world();
    const { o, later, row } = setup([ty.route]);
    const id = o.send(A, "hello", FROM);
    await o.tick(A);
    expect(row().state).toBe("handed");
    ty.record.add(id);
    await later();
    expect(row()).toMatchObject({ state: "delivered", handovers: 1 });
    expect(ty.typed).toHaveLength(1);
  });

  it("typed first, not found: one resend with the again note, then failed", async () => {
    const ty = world();
    const { o, later, row } = setup([ty.route]);
    const id = o.send(A, "hello", FROM);
    await o.tick(A);
    await o.tick(A);
    expect(ty.typed).toHaveLength(1);
    await later();
    expect(ty.typed[1]?.startsWith(`[den:${id} again]`)).toBe(true);
    await later();
    await later();
    expect(ty.typed).toHaveLength(2);
    expect(row()).toMatchObject({
      state: "failed",
      reason: "could-not-confirm",
    });
  });

  it.each(["queued", "held"] as const)(
    "a %s copy is not typed again",
    async (where) => {
      const ty = world();
      const { o, later, row } = setup([ty.route]);
      const id = o.send(A, "hello", FROM);
      await o.tick(A);
      ty[where].add(id);
      await later();
      expect(ty.typed).toHaveLength(1);
      expect(row().handovers).toBe(1);
    },
  );

  it("a runtime with no record still ends as sent-not-confirmed", async () => {
    const ty = world(false);
    const { o, later, row } = setup([ty.route]);
    o.send(A, "hello", FROM);
    await o.tick(A);
    await later();
    expect(row()).toMatchObject({ state: "sent-not-confirmed", handovers: 1 });
    expect(ty.typed).toHaveLength(1);
  });

  it("a restart between the two copies keeps the count", async () => {
    const ty = world();
    const store = mem();
    const first = setup([ty.route], store);
    first.o.send(A, "hello", FROM);
    await first.o.tick(A);
    await first.later();
    const second = setup([ty.route], store);
    second.t.t = first.t.t;
    await second.later();
    await second.later();
    expect(ty.typed).toHaveLength(2);
    expect(second.row()).toMatchObject({ state: "failed", handovers: 2 });
  });

  it("a record that can't be read is not 'not found'", async () => {
    const ty = world();
    const { o, later, row } = setup([ty.route]);
    const id = o.send(A, "hello", FROM);
    await o.tick(A);
    ty.w.unreadable = true;
    await later();
    await later();
    expect(row()).toMatchObject({ state: "handed", handovers: 1 });
    expect(ty.typed).toHaveLength(1);
    ty.w.unreadable = false;
    ty.record.add(id);
    await o.tick(A);
    expect(row().state).toBe("delivered");
  });

  it("reads a record it cannot open as can't-tell, and no record as not found", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-cnc-"));
    const file = path.join(dir, "t.jsonl");
    fs.writeFileSync(file, "[den:m1] hello\n");
    expect(recordSeenId(file, "m1")).toBe(true);
    expect(recordSeenId(file, "m2")).toBe(false);
    expect(recordSeenId(null, "m1")).toBe(false);
    expect(recordSeenId(path.join(dir, "gone.jsonl"), "m1")).toBeNull();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it.each<["delivered" | "failed", boolean]>([
    ["delivered", true],
    ["failed", false],
  ])(
    "queued, then the agent restarts: one resend, ends %s, the next goes out",
    async (end, arrives) => {
      const ty = world();
      const { o, t, later, row } = setup([ty.route]);
      const id = o.send(A, "hello", FROM);
      const next = o.send(A, "after", FROM);
      await o.tick(A);
      ty.queued.add(id);
      ty.w.startedAt = t.t + 1;
      await later();
      expect(ty.typed).toHaveLength(2);
      ty.queued.delete(id);
      if (arrives) ty.record.add(id);
      await later();
      await later();
      expect(row().state).toBe(end);
      expect(ty.typed.map(idOf).slice(0, 3)).toEqual([id, id, next]);
    },
  );

  it.each(["typing", "socket"] as const)(
    "%s: a record that stays unreadable ends the message and frees the queue",
    async (via) => {
      const ty = world();
      const sock: Route = { ...silentSocket().route, seen: async () => null };
      const { o, t, later } = setup([via === "socket" ? sock : ty.route]);
      o.send(A, "hello", FROM);
      ty.w.unreadable = true;
      await o.tick(A);
      await later();
      t.t += CONFIRM * 15;
      await o.tick(A);
      expect(o.status(A)[0]).toMatchObject({
        state: "failed",
        reason: "could-not-confirm",
        handovers: 1,
      });
    },
  );

  it("finds when a session started, with or without a messaging socket", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "den-cnc-"));
    const dir = path.join(home, ".claude", "sessions");
    fs.mkdirSync(dir, { recursive: true });
    for (const [pid, at] of [
      [1, 10],
      [2, 20],
    ])
      fs.writeFileSync(
        path.join(dir, `${pid}.json`),
        JSON.stringify({ pid, sessionId: "s1", startedAt: at }),
      );
    expect(sessionStartedAt(home, "s1")).toBe(20);
    expect(sessionStartedAt(home, "none")).toBe(0);
    fs.rmSync(home, { recursive: true, force: true });
  });

  it("a person's typed messages don't wait for each other", async () => {
    const ty = world();
    const person: Sender = { kind: "person" };
    const { o } = setup([ty.route]);
    o.send(A, "one", person);
    o.send(A, "two", person);
    await o.tick(A);
    await o.tick(A);
    expect(ty.typed).toEqual(["one", "two"]);
    expect(o.status(A).map((m) => m.state)).toEqual([
      "sent-not-confirmed",
      "sent-not-confirmed",
    ]);
  });

  it("an expired message is not failed by one unreadable moment", async () => {
    const ty = world();
    const { o, t, later, row } = setup([ty.route]);
    o.send(A, "hello", FROM, { expiresAt: t.t + 10 });
    await o.tick(A);
    ty.w.unreadable = true;
    t.t += 20;
    await o.tick(A);
    expect(row().state).toBe("handed");
    await later();
    expect(row()).toMatchObject({
      state: "failed",
      reason: "could-not-confirm",
    });
  });

  it.each(["queued", "unreadable"] as const)(
    "a person's message is typed past a Den copy still handed (%s)",
    async (why) => {
      const ty = world();
      const { o } = setup([ty.route]);
      const id = o.send(A, "hello", FROM);
      await o.tick(A);
      if (why === "queued") ty.queued.add(id);
      else ty.w.unreadable = true;
      const second = o.send(A, "from den again", FROM);
      o.send(A, "from the person", { kind: "person" });
      await o.tick(A);
      expect(ty.typed.slice(1)).toEqual(["from the person"]);
      expect(o.status(A).map((m) => m.state)).toEqual([
        "handed",
        "waiting",
        "sent-not-confirmed",
      ]);
      expect(o.status(A)[1]!.id).toBe(second);
    },
  );

  it("a person's message does not pass a Den copy whose typing was interrupted", async () => {
    const ty = world();
    const { o } = setup([ty.route]);
    ty.w.interrupted = true;
    o.send(A, "hello", FROM);
    await o.tick(A);
    ty.w.interrupted = false;
    o.send(A, "from the person", { kind: "person" });
    await o.tick(A);
    expect(ty.typed).toHaveLength(1);
    expect(o.status(A).map((m) => m.state)).toEqual(["handed", "waiting"]);
  });

  it("a typed copy the person took back ends taken-back and is not typed again", async () => {
    const ty = world();
    const { o, later, row } = setup([ty.route]);
    const id = o.send(A, "hello", FROM);
    await o.tick(A);
    ty.back.add(id);
    await later();
    await later();
    expect(row()).toMatchObject({
      state: "failed",
      reason: "taken-back",
      handovers: 1,
    });
    expect(ty.typed).toHaveLength(1);
  });

  it("restarted, not listed yet, then listed: the resend rules are kept", async () => {
    const ty = world();
    const { o, t, later, row } = setup([ty.route]);
    const id = o.send(A, "hello", FROM);
    await o.tick(A);
    ty.w.lost = "unlisted";
    await later();
    expect(row()).toMatchObject({ state: "handed", handovers: 1 });
    ty.w.lost = null;
    ty.w.startedAt = t.t;
    await o.tick(A);
    expect(ty.typed).toHaveLength(2);
    expect(ty.typed[1]?.startsWith(`[den:${id} again]`)).toBe(true);
    expect(row().unlistedAt).toBeUndefined();
  });

  it("not listed for a whole confirm wait: sent, not confirmed, never typed again", async () => {
    const ty = world();
    const { o, later, row } = setup([ty.route]);
    o.send(A, "hello", FROM);
    await o.tick(A);
    ty.w.lost = "unlisted";
    await later();
    await later();
    expect(row()).toMatchObject({ state: "sent-not-confirmed", handovers: 1 });
    expect(ty.typed).toHaveLength(1);
  });

  it("after /clear, waiting messages don't each wait again; a restart does", async () => {
    const ty = world();
    const { o, t, later } = setup([ty.route]);
    const states = () => o.status(A).map((m) => m.state);
    for (const n of [1, 2, 3, 4, 5]) o.send(A, `m${n}`, FROM);
    ty.w.lost = "unlisted";
    await o.tick(A);
    await later();
    expect(states()).toEqual(Array(5).fill("sent-not-confirmed"));
    expect(ty.typed).toHaveLength(5);

    ty.w.launch = "b";
    const id = o.send(A, "after the restart", FROM);
    await o.tick(A);
    t.t += CONFIRM / 2;
    await o.tick(A);
    expect(states().at(-1)).toBe("handed");
    ty.w.lost = null;
    ty.w.startedAt = t.t;
    await later();
    expect(ty.typed).toHaveLength(7);
    expect(ty.typed[6]?.startsWith(`[den:${id} again]`)).toBe(true);
  });

  it("a delivered message leaves no unlisted mark behind for the next one", async () => {
    const ty = world();
    const { o, t, later } = setup([ty.route]);
    ty.w.lost = "unlisted";
    const first = o.send(A, "one", FROM);
    await o.tick(A);
    ty.record.add(first);
    await o.tick(A);
    t.t += CONFIRM * 5;
    const second = o.send(A, "two", FROM);
    await o.tick(A);
    ty.record.add(second);
    await later();
    expect(o.status(A).map((m) => m.state)).toEqual(["delivered", "delivered"]);
  });
});
