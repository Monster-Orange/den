import { describe, expect, it } from "@jest/globals";
import {
  AGAIN_RULE,
  createOutbox,
  type LedgerLine,
  type OutboxState,
  type Route,
  type Sender,
} from "../../../src/outbox/outbox.js";

const A = "agent-1";
const SENT_TEXT = "body";
const FROM: Sender = { kind: "agent", name: "den-builder" };
const CONFIRM = 1000;
const DAY = 86_400_000;
const mem = <T extends object>() => {
  let d = {} as T;
  return {
    load: () => structuredClone(d),
    save: (s: T) => void (d = structuredClone(s)),
  };
};
const sentTexts = (
  into: string[],
  id: string,
  canConfirm: boolean,
  seen: () => boolean,
): Route => ({
  id,
  canConfirm,
  ready: async () => true,
  handOver: async (_a, _i, text) => (into.push(text), { ok: true }),
  seen: async () => seen(),
});
const setup = (routes: Route[], extra: Record<string, unknown> = {}) => {
  const t = { t: 1_000_000 };
  let n = 0;
  const o = createOutbox({
    store: mem<OutboxState>(),
    ledger: mem<Record<string, LedgerLine[]>>(),
    routes,
    now: () => t.t,
    newId: () => `m${++n}`,
    confirmMs: CONFIRM,
    ...extra,
  });
  return { o, t };
};

describe("a second copy says it is a second copy (issue 2886)", () => {
  it("the first copy carries [den:id], the second [den:id again]; both are found by the record check", async () => {
    const socketText: string[] = [];
    const typedText: string[] = [];
    const { o, t } = setup([
      sentTexts(socketText, "socket", true, () => false),
      sentTexts(typedText, "typing", false, () => false),
    ]);
    const id = o.send(A, "do it", FROM);
    await o.tick(A);
    t.t += CONFIRM + 1;
    await o.tick(A);
    expect(socketText[0].startsWith(`[den:${id}] `)).toBe(true);
    expect(typedText[0].startsWith(`[den:${id} again] `)).toBe(true);
  });
  it("the second copy carries the rule for the agent: a repeat, do nothing if already done", async () => {
    const texts: string[] = [];
    const { o, t } = setup([
      sentTexts([], "socket", true, () => false),
      sentTexts(texts, "typing", false, () => false),
    ]);
    o.send(A, SENT_TEXT, FROM);
    await o.tick(A);
    t.t += CONFIRM + 1;
    await o.tick(A);
    expect(texts[0]).toContain(AGAIN_RULE);
    expect(texts[0].split("\n").at(-1)).toBe(SENT_TEXT);
  });
  it("the first copy does not carry the rule", async () => {
    const texts: string[] = [];
    const { o } = setup([sentTexts(texts, "socket", true, () => false)]);
    o.send(A, "do it", FROM);
    await o.tick(A);
    expect(texts[0]).not.toContain(AGAIN_RULE);
  });
  it("with one route, the same route's second copy is marked again as well", async () => {
    const texts: string[] = [];
    const { o, t } = setup([sentTexts(texts, "socket", true, () => false)]);
    const id = o.send(A, "do it", FROM);
    await o.tick(A);
    t.t += CONFIRM + 1;
    await o.tick(A);
    expect(texts[1].startsWith(`[den:${id} again] `)).toBe(true);
  });
});

describe("the daily counts (issue 2886)", () => {
  it("counts sent, delivered, second copies and falls back to typing", async () => {
    let seen = false;
    const { o, t } = setup([
      sentTexts([], "socket", true, () => seen),
      sentTexts([], "typing", false, () => false),
    ]);
    o.send(A, "one", FROM);
    await o.tick(A);
    seen = true;
    await o.tick(A);
    seen = false;
    o.send(A, "two", FROM);
    await o.tick(A);
    t.t += CONFIRM + 1;
    await o.tick(A);
    expect(o.counts(t.t - DAY)).toEqual({
      sent: 2,
      delivered: 1,
      secondCopies: 1,
      fellBackToTyping: 1,
      failed: 0,
      deliveredTwice: 0,
    });
  });
  it("counts still hold after the messages are pruned to the ledger, and ignore older ones", async () => {
    const { o, t } = setup([sentTexts([], "socket", true, () => true)], {
      keepSettledMs: 1000,
    });
    o.send(A, "one", FROM);
    await o.tick(A);
    await o.tick(A);
    t.t += 2000;
    o.send(A, "two", FROM);
    await o.tick(A);
    await o.tick(A);
    expect(o.counts(0)).toMatchObject({ sent: 2, delivered: 2 });
    expect(o.counts(t.t - 1500)).toMatchObject({ sent: 1, delivered: 1 });
  });
});

describe("a late first copy after the second was typed is noticed (issue 2886, trial late-copy)", () => {
  const withRecord = () => {
    const copies = { n: 0 };
    const socket: Route = {
      id: "socket",
      canConfirm: true,
      ready: async () => true,
      handOver: async () => ({ ok: true }),
      seen: async () => copies.n > 0,
      copies: async () => copies.n,
    };
    const typing: Route = {
      id: "typing",
      canConfirm: false,
      ready: async () => true,
      handOver: async () => ({ ok: true }),
      seen: async () => false,
    };
    return { copies, ...setup([socket, typing]) };
  };
  it("the message settles as sent-not-confirmed, then a second copy in the record is marked and counted", async () => {
    const { o, t, copies } = withRecord();
    o.send(A, "do it", FROM);
    await o.tick(A);
    t.t += CONFIRM + 1;
    await o.tick(A);
    expect(o.status(A)[0]).toMatchObject({
      state: "sent-not-confirmed",
      handovers: 2,
    });
    copies.n = 2;
    t.t += 5000;
    await o.tick(A);
    expect(o.status(A)[0]).toMatchObject({ state: "delivered", copies: 2 });
    expect(o.counts(0)).toMatchObject({
      delivered: 1,
      deliveredTwice: 1,
      secondCopies: 1,
    });
  });
  it("one copy in the record is delivered once, and keeps being looked at until the window ends", async () => {
    const { o, t, copies } = withRecord();
    o.send(A, "do it", FROM);
    await o.tick(A);
    t.t += CONFIRM + 1;
    await o.tick(A);
    copies.n = 1;
    t.t += 5000;
    await o.tick(A);
    expect(o.status(A)[0]).toMatchObject({ state: "delivered", copies: 1 });
    copies.n = 2;
    t.t += 5000;
    await o.tick(A);
    expect(o.status(A)[0]).toMatchObject({ copies: 2 });
    copies.n = 3;
    t.t += 11 * 60_000;
    await o.tick(A);
    expect(o.status(A)[0]).toMatchObject({ copies: 2 });
  });
  it("three late lines in a row for different ids each get their own copies=2", async () => {
    const n: Record<string, number> = {};
    const socket: Route = {
      id: "socket",
      canConfirm: true,
      ready: async () => true,
      handOver: async () => ({ ok: true }),
      seen: async () => false,
      copies: async (_a, id) => n[id] ?? 0,
    };
    const typing: Route = {
      id: "typing",
      canConfirm: false,
      ready: async () => true,
      handOver: async () => ({ ok: true }),
      seen: async () => false,
    };
    const { o, t } = setup([socket, typing], { unconfirmedBrokenMs: 0 });
    const ids = ["one", "two", "three"].map((x) => o.send(A, x, FROM));
    for (let i = 0; i < 3; i++) {
      await o.tick(A);
      t.t += CONFIRM + 1;
      await o.tick(A);
    }
    for (const id of ids) n[id] = 2;
    t.t += 5000;
    await o.tick(A);
    expect(o.status(A).map((m) => m.copies)).toEqual([2, 2, 2]);
    expect(o.counts(0)).toMatchObject({ deliveredTwice: 3 });
  });
  it("a message sent once is not looked at again after it is delivered", async () => {
    let looks = 0;
    const r: Route = {
      id: "socket",
      canConfirm: true,
      ready: async () => true,
      handOver: async () => ({ ok: true }),
      seen: async () => true,
      copies: async () => (looks++, 1),
    };
    const { o } = setup([r]);
    o.send(A, "x", FROM);
    await o.tick(A);
    await o.tick(A);
    await o.tick(A);
    expect(looks).toBe(0);
  });
});

describe("an id the agent took into its own queue is not a failure of the route (issue 2886, trial busy)", () => {
  const busy = () => {
    const taken = { v: true };
    const read = { v: false };
    const sent: string[] = [];
    const typed: string[] = [];
    const socket: Route = {
      id: "socket",
      canConfirm: true,
      ready: async () => true,
      handOver: async (_a, id) => (sent.push(id), { ok: true }),
      seen: async () => read.v,
      queued: async () => taken.v,
    };
    const typing: Route = {
      id: "typing",
      canConfirm: false,
      ready: async () => true,
      handOver: async (_a, id) => (typed.push(id), { ok: true }),
      seen: async () => false,
    };
    return { taken, read, sent, typed, ...setup([socket, typing]) };
  };
  it("past the confirm time it is not sent again, the socket stays in, and the message stays handed", async () => {
    const { o, t, sent, typed } = busy();
    const id = o.send(A, "one", FROM);
    await o.tick(A);
    t.t += CONFIRM * 5;
    await o.tick(A);
    expect(o.status(A)[0]).toMatchObject({
      state: "handed",
      handovers: 1,
      route: "socket",
    });
    expect(typed).toEqual([]);
    expect(o.brokenRoutes(A)).toEqual([]);
    expect(sent).toHaveLength(1);
    expect(id).toBeTruthy();
  });
  it("the next messages go by the socket too, and each is delivered when the agent reads them", async () => {
    const { o, t, sent, typed, read } = busy();
    o.send(A, "one", FROM);
    await o.tick(A);
    t.t += CONFIRM * 5;
    await o.tick(A);
    o.send(A, "two", FROM);
    await o.tick(A);
    expect(sent).toHaveLength(1);
    read.v = true;
    await o.tick(A);
    await o.tick(A);
    expect(o.status(A).map((m) => m.state)).toEqual(["delivered", "delivered"]);
    expect(sent).toHaveLength(2);
    expect(typed).toEqual([]);
  });
  it("an id Claude Code removed from its queue is not taken: after the confirm time the second copy goes", async () => {
    const { o, t, typed, taken } = busy();
    o.send(A, "one", FROM);
    await o.tick(A);
    t.t += CONFIRM * 5;
    await o.tick(A);
    expect(typed).toEqual([]);
    taken.v = false;
    t.t += CONFIRM * 5;
    await o.tick(A);
    expect(typed).toHaveLength(1);
    expect(o.status(A)[0]).toMatchObject({ handovers: 2 });
  });
  it("an id that is not even in the agent's queue after the confirm time still goes by the next route", async () => {
    const { o, t, typed, taken } = busy();
    taken.v = false;
    o.send(A, "one", FROM);
    await o.tick(A);
    t.t += CONFIRM + 1;
    await o.tick(A);
    expect(typed).toHaveLength(1);
  });
});

describe("every message that waits shows why (issue 2886, trial dialog-stuck)", () => {
  it("the ones behind the first carry the same detail, and lose it when the first is placed", async () => {
    let why: string | undefined = "agent-waiting-on-person";
    const typing: Route = {
      id: "typing",
      canConfirm: false,
      ready: async () => !why,
      blocked: async () => why,
      handOver: async () => ({ ok: true }),
      seen: async () => false,
    };
    const { o } = setup([typing]);
    o.send(A, "one", FROM);
    o.send(A, "two", FROM);
    o.send(A, "three", FROM);
    await o.tick(A);
    expect(o.status(A).map((m) => m.detail)).toEqual([
      "agent-waiting-on-person",
      "agent-waiting-on-person",
      "agent-waiting-on-person",
    ]);
    why = undefined;
    await o.tick(A);
    expect(o.status(A).map((m) => m.detail)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});
