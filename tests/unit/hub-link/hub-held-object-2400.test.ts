import { describe, expect, it } from "@jest/globals";
import {
  deliveryText,
  parseDelivery,
} from "../../../src/hub-link/hub-delivery.js";
import { heldDecision } from "../../../src/approvals/decision-notice.js";

const owner = { ownerId: "u_me", company: "Acme" };
const held = {
  held_id: "h-123456",
  kind: "hub_project_create",
  decision: "allowed",
  by: "Ward",
  at: "2026-12-11T10:00:00.000Z",
  note: "go ahead",
  asked: "Create project X",
  result_url: "https://hub.example/p/x",
  result: { ok: false, error: "boom token=abcd1234secret", token: "s3cr3t" },
};
const raw = (extra: Record<string, unknown> = {}) => ({
  id: "d1",
  agent: "a1",
  project: "p",
  kind: "held",
  author: { kind: "person", id: "u_me", name: "Ward", verified: "hub_session" },
  thread: { kind: "held", id: "t1", url: "https://hub.example/t/1" },
  body: "plain hub text",
  created_at: "2026-12-11T10:00:00Z",
  ...extra,
});
const heldLineOf = (t: string) =>
  JSON.parse(
    t
      .split("\n")
      .find((l) => l.startsWith("held: "))!
      .slice(6),
  );

describe("issue 2400: Hub's held object reaches the agent in Den's shape", () => {
  it("renders one held: JSON line with Den's keys", () => {
    const d = parseDelivery(raw({ held }))!;
    const h = heldLineOf(deliveryText(d, owner));
    const den = heldDecision(
      {
        id: "x1",
        action: "a",
        summary: "s",
        state: "done",
        actor: "agent:a",
        decidedAt: 1,
        expiresAt: 2,
        result: { ok: true },
      } as never,
      "person:Ward",
    );
    expect(Object.keys(h).sort()).toEqual(Object.keys(den).sort());
    expect(h.held_id).toBe("h-123456");
    expect(h.decision).toBe("allowed");
    expect(h.result.ok).toBe(false);
  });

  it("keeps secrets out of note and error", () => {
    const d = parseDelivery(raw({ held }))!;
    const t = deliveryText(d, owner);
    expect(t).not.toContain("s3cr3t");
    expect(t).not.toContain("abcd1234secret");
  });

  it("a delivery without the object renders as before", () => {
    const d = parseDelivery(raw())!;
    expect(d.heldObject).toBeUndefined();
    expect(deliveryText(d, owner)).not.toContain("held: {");
    expect(deliveryText(d, owner)).toContain("plain hub text");
  });

  it("a malformed object is ignored", () => {
    const d = parseDelivery(
      raw({ held: { held_id: "x", decision: "maybe" } }),
    )!;
    expect(d.heldObject).toBeUndefined();
  });
});
