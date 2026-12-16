import { describe, expect, it } from "@jest/globals";
import { createOutbox, type LedgerLine, type OutboxState, type Route, type Sender } from "../../../src/outbox/outbox.js";

const A = "agent-1";
const FROM: Sender = { kind: "agent", name: "den-builder" };
const CONFIRM = 1000;
const DAY = 86_400_000;
const mem = <T extends object>() => {
  let d = {} as T;
  return { load: () => structuredClone(d), save: (s: T) => void (d = structuredClone(s)) };
};
const sentTexts = (into: string[], id: string, canConfirm: boolean, seen: () => boolean): Route => ({
  id, canConfirm, ready: async () => true,
  handOver: async (_a, _i, text) => (into.push(text), { ok: true }), seen: async () => seen(),
});
const setup = (routes: Route[], extra: Record<string, unknown> = {}) => {
  const t = { t: 1_000_000 }; let n = 0;
  const o = createOutbox({ store: mem<OutboxState>(), ledger: mem<Record<string, LedgerLine[]>>(), routes, now: () => t.t, newId: () => `m${++n}`, confirmMs: CONFIRM, ...extra });
  return { o, t };
};

describe("a second copy says it is a second copy (issue 2886)", () => {
  it("the first copy carries [den:id], the second [den:id again]; both are found by the record check", async () => {
    const socketText: string[] = []; const typedText: string[] = [];
    const { o, t } = setup([sentTexts(socketText, "socket", true, () => false), sentTexts(typedText, "typing", false, () => false)]);
    const id = o.send(A, "do it", FROM); await o.tick(A);
    t.t += CONFIRM + 1; await o.tick(A);
    expect(socketText[0].startsWith(`[den:${id}] `)).toBe(true);
    expect(typedText[0].startsWith(`[den:${id} again] `)).toBe(true);
  });
  it("with one route, the same route's second copy is marked again as well", async () => {
    const texts: string[] = [];
    const { o, t } = setup([sentTexts(texts, "socket", true, () => false)]);
    const id = o.send(A, "do it", FROM); await o.tick(A);
    t.t += CONFIRM + 1; await o.tick(A);
    expect(texts[1].startsWith(`[den:${id} again] `)).toBe(true);
  });
});

describe("the daily counts (issue 2886)", () => {
  it("counts sent, delivered, second copies and falls back to typing", async () => {
    let seen = false;
    const { o, t } = setup([sentTexts([], "socket", true, () => seen), sentTexts([], "typing", false, () => false)]);
    o.send(A, "one", FROM); await o.tick(A); seen = true; await o.tick(A);
    seen = false;
    o.send(A, "two", FROM); await o.tick(A); t.t += CONFIRM + 1; await o.tick(A);
    expect(o.counts(t.t - DAY)).toEqual({ sent: 2, delivered: 1, secondCopies: 1, fellBackToTyping: 1, failed: 0 });
  });
  it("counts still hold after the messages are pruned to the ledger, and ignore older ones", async () => {
    const { o, t } = setup([sentTexts([], "socket", true, () => true)], { keepSettledMs: 1000 });
    o.send(A, "one", FROM); await o.tick(A); await o.tick(A);
    t.t += 2000; o.send(A, "two", FROM); await o.tick(A); await o.tick(A);
    expect(o.counts(0)).toMatchObject({ sent: 2, delivered: 2 });
    expect(o.counts(t.t - 1500)).toMatchObject({ sent: 1, delivered: 1 });
  });
});
