import { describe, expect, it } from "@jest/globals";
import {
  createOutbox,
  type OutboxState,
  type Route,
  type Sender,
} from "../../../src/outbox/outbox.js";

const A = "agent-1";
const PERSON: Sender = { kind: "agent", name: "den-builder" };
const CONFIRM = 1000;
const mem = () => {
  let d: OutboxState = {};
  return {
    load: () => structuredClone(d),
    save: (s: OutboxState) => void (d = structuredClone(s)),
  };
};
const idOf = (text: string) => /^\[den:([^\] ]+)/.exec(text)?.[1] as string;

const socket = (over: Partial<Route> & { silent?: boolean } = {}) => {
  const sent: string[] = [];
  const record = new Set<string>();
  const r: Route = {
    id: "socket",
    canConfirm: true,
    ready: async () => true,
    handOver: async (_a, _id, text) => {
      sent.push(idOf(text));
      if (!over.silent) record.add(idOf(text));
      return { ok: true };
    },
    seen: async (_a, id) => record.has(id),
    ...over,
  };
  return { r, sent, record };
};
const typing = () => {
  const typed: string[] = [];
  const r: Route = {
    id: "typing",
    canConfirm: false,
    ready: async () => true,
    handOver: async (_a, _i, text) => (typed.push(idOf(text)), { ok: true }),
    seen: async () => false,
  };
  return { r, typed };
};
const setup = (routes: Route[], extra: Record<string, unknown> = {}) => {
  const t = { t: 1_000_000 };
  let n = 0;
  const o = createOutbox({
    store: mem(),
    routes,
    now: () => t.t,
    newId: () => `m${++n}`,
    confirmMs: CONFIRM,
    ...extra,
  });
  return { o, t };
};

describe("a route whose message never shows in the record is dropped for the next one (issue 2886)", () => {
  it("the second copy goes by the next route, not again by the silent one", async () => {
    const s = socket({ silent: true });
    const ty = typing();
    const { o, t } = setup([s.r, ty.r]);
    const id = o.send(A, "hello", PERSON);
    await o.tick(A);
    expect(s.sent).toEqual([id]);
    t.t += CONFIRM + 1;
    await o.tick(A);
    expect(s.sent).toEqual([id]);
    expect(ty.typed).toEqual([id]);
    expect(o.status(A)[0]).toMatchObject({
      state: "sent-not-confirmed",
      route: "typing",
      handovers: 2,
    });
  });
  it("the next message goes straight to the next route while the silent one is out", async () => {
    const s = socket({ silent: true });
    const ty = typing();
    const { o, t } = setup([s.r, ty.r]);
    o.send(A, "one", PERSON);
    await o.tick(A);
    t.t += CONFIRM + 1;
    await o.tick(A);
    const second = o.send(A, "two", PERSON);
    await o.tick(A);
    expect(s.sent).toHaveLength(1);
    expect(ty.typed).toContain(second);
    expect(o.brokenRoutes(A).map((b) => b.route)).toEqual(["socket"]);
  });
  it("the silent route is tried again after the unconfirmed time", async () => {
    const s = socket({ silent: true });
    const ty = typing();
    const { o, t } = setup([s.r, ty.r], { unconfirmedBrokenMs: 600_000 });
    o.send(A, "one", PERSON);
    await o.tick(A);
    t.t += CONFIRM + 1;
    await o.tick(A);
    t.t += 601_000;
    o.send(A, "two", PERSON);
    await o.tick(A);
    expect(s.sent).toHaveLength(2);
  });
  it("with only one route the second copy goes by it, as before, and the route is not put out", async () => {
    const s = socket({ silent: true });
    const { o, t } = setup([s.r]);
    const id = o.send(A, "one", PERSON);
    await o.tick(A);
    t.t += CONFIRM + 1;
    await o.tick(A);
    expect(s.sent).toEqual([id, id]);
    expect(o.brokenRoutes(A)).toEqual([]);
  });
  it("a route that says it is not available is skipped at once", async () => {
    const s = socket({ available: async () => false });
    const ty = typing();
    const { o } = setup([s.r, ty.r]);
    const id = o.send(A, "one", PERSON);
    await o.tick(A);
    expect(s.sent).toEqual([]);
    expect(ty.typed).toEqual([id]);
  });
  it("ten messages while the route goes silent after the fourth: none lost, none sent more than twice", async () => {
    const s = socket();
    const ty = typing();
    const { o, t } = setup([s.r, ty.r]);
    const ids: string[] = [];
    for (let i = 1; i <= 10; i++) {
      if (i === 5)
        s.r.handOver = async (_a, _i, text) => (
          s.sent.push(idOf(text)),
          { ok: true }
        );
      ids.push(o.send(A, `msg ${i}`, PERSON));
      for (let k = 0; k < 4; k++) {
        await o.tick(A);
        t.t += CONFIRM + 1;
      }
    }
    for (const id of ids) {
      const times =
        s.sent.filter((x) => x === id).length +
        ty.typed.filter((x) => x === id).length;
      expect(times).toBeGreaterThanOrEqual(1);
      expect(times).toBeLessThanOrEqual(2);
    }
    expect(
      o
        .status(A)
        .every(
          (m) => m.state === "delivered" || m.state === "sent-not-confirmed",
        ),
    ).toBe(true);
  });
});

describe("a second copy that is told later does not use up a hand-over (Reviewer C, pull request 2898)", () => {
  it("the count goes back down, so the real second copy is still allowed", async () => {
    const sent: string[] = [];
    let answer: "later" | "ok" = "later";
    const r: Route = {
      id: "socket",
      canConfirm: true,
      ready: async () => true,
      seen: async () => false,
      handOver: async (_a, _i, text) => {
        if (answer === "later")
          return { ok: false, reason: "agent-stopped", later: true };
        sent.push(idOf(text));
        return { ok: true };
      },
    };
    const first: string[] = [];
    const wrapped: Route = {
      ...r,
      handOver: async (a, i, t) => {
        if (first.length === 0) {
          first.push(i);
          sent.push(idOf(t));
          return { ok: true };
        }
        return r.handOver(a, i, t);
      },
    };
    const { o, t } = setup([wrapped]);
    const id = o.send(A, "one", PERSON);
    await o.tick(A);
    t.t += CONFIRM + 1;
    await o.tick(A);
    expect(o.status(A)[0]).toMatchObject({ state: "handed", handovers: 1 });
    answer = "ok";
    await o.tick(A);
    expect(sent).toEqual([id, id]);
    expect(o.status(A)[0].handovers).toBe(2);
    t.t += CONFIRM + 1;
    await o.tick(A);
    expect(sent).toHaveLength(2);
    expect(o.status(A)[0]).toMatchObject({
      state: "failed",
      reason: "could-not-confirm",
    });
  });
});
