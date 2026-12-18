import { describe, expect, it } from "@jest/globals";
import {
  createOutbox,
  type OutboxState,
  type OutboxStore,
  type Route,
  type LedgerLine,
} from "../../../src/outbox/outbox.js";

const store = (): OutboxStore & { data: OutboxState } => {
  const box = { data: {} } as OutboxStore & { data: OutboxState };
  box.load = () => structuredClone(box.data);
  box.save = (s) => void (box.data = structuredClone(s));
  return box;
};

const route = (seen: Set<string>): Route => ({
  id: "socket",
  canConfirm: true,
  ready: async () => true,
  handOver: async (_a, id) => {
    seen.add(id);
    return { ok: true };
  },
  seen: async (_a, id) => seen.has(id),
});

describe("each outbox row records whether its receiver was idle or busy when it was handed over (issue 2886)", () => {
  it("keeps the receiver's state on the message and on its ledger line", async () => {
    const s = store();
    let ledger: Record<string, LedgerLine[]> = {};
    const states: Record<string, "idle" | "busy"> = { a: "busy", b: "idle" };
    const outbox = createOutbox({
      store: s,
      ledger: {
        load: () => structuredClone(ledger),
        save: (l) => void (ledger = structuredClone(l)),
      },
      routes: [route(new Set())],
      receiverState: (agent) => states[agent],
      keepSettledMs: 0,
    });
    outbox.send("a", "to a busy one", { kind: "den" });
    outbox.send("b", "to an idle one", { kind: "den" });
    await outbox.tick("a");
    await outbox.tick("b");
    expect(s.data.a?.[0]?.receiver ?? ledger.a?.[0]?.receiver).toBe("busy");
    expect(s.data.b?.[0]?.receiver ?? ledger.b?.[0]?.receiver).toBe("idle");
  });
});
