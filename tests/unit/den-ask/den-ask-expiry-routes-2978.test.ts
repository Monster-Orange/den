import { describe, expect, it } from "@jest/globals";
import {
  createOutbox,
  type OutboxState,
  type Route,
} from "../../../src/outbox/outbox.js";

const den = { kind: "den" } as const;
const CONFIRM = 1_000;

function outbox(over: Partial<Route> = {}) {
  let state: OutboxState = {};
  const t = { now: 1_000 };
  const handed: string[] = [];
  const box = createOutbox({
    store: {
      load: () => structuredClone(state),
      save: (s) => void (state = structuredClone(s)),
    },
    now: () => t.now,
    confirmMs: CONFIRM,
    routes: [
      {
        id: "socket",
        canConfirm: true,
        ready: async () => true,
        handOver: async (_a, id) => {
          handed.push(id);
          return { ok: true };
        },
        seen: async () => false,
        ...over,
      },
    ],
  });
  const byId = (id: string) => (state["lead-1"] ?? []).find((m) => m.id === id);
  return { box, t, handed, byId };
}

describe("issue 2978: an expired ask on a confirming route", () => {
  it("handed but unconfirmed, it is not typed again after its deadline", async () => {
    const o = outbox();
    o.box.send("lead-1", "ask", den, { id: "k1", expiresAt: 1_500 });
    await o.box.tick("lead-1");
    o.t.now = 1_000 + CONFIRM;
    await o.box.tick("lead-1");
    expect(o.handed).toEqual(["k1"]);
    expect(o.byId("k1")).toMatchObject({
      state: "failed",
      reason: "could-not-confirm",
    });
  });

  it("a deadline that passes while the route gets ready stops the hand-over", async () => {
    let late = () => undefined as void;
    const o = outbox({
      ready: async () => {
        late();
        return true;
      },
    });
    late = () => void (o.t.now = 1_500);
    o.box.send("lead-1", "ask", den, { id: "k1", expiresAt: 1_500 });
    await o.box.tick("lead-1");
    expect(o.handed).toEqual([]);
    expect(o.byId("k1")).toMatchObject({ state: "failed", reason: "expired" });
  });

  it("behind an unsettled message, an expired ask is never typed", async () => {
    const o = outbox({ together: true });
    o.box.send("lead-1", "first", den, { id: "m1" });
    o.box.send("lead-1", "ask", den, { id: "k1", expiresAt: 1_500 });
    o.t.now = 1_500;
    await o.box.tick("lead-1");
    expect(o.handed).toEqual(["m1"]);
    expect(o.byId("m1")).toMatchObject({ state: "handed" });
    expect(o.byId("k1")).toMatchObject({ state: "failed", reason: "expired" });
  });
});
