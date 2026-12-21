import { describe, expect, it } from "@jest/globals";
import {
  deliveryRaw,
  deliveryText,
  heldOutcome,
  parseDelivery,
} from "../../../src/hub-link/hub-delivery.js";
import { heldDecision } from "../../../src/approvals/decision-notice.js";

const owner = { ownerId: "u_me", company: "Acme" };
const held = {
  held_id: "h-123456",
  kind: "hub_project_create",
  decision: "allowed",
  by: "Pat",
  at: "2026-12-11T10:00:00.000Z",
  note: "go token=notesecret9999",
  asked: "Create project X",
  result_url: "https://hub.example/p/x",
  result: { ok: false, error: "boom token=abcd1234secret", token: "s3cr3t" },
};
const raw = (extra: Record<string, unknown> = {}) => ({
  id: "d1",
  agent: "a1",
  project: "p",
  kind: "held",
  author: { kind: "person", id: "u_me", name: "Pat", verified: "hub_session" },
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
    const d = parseDelivery(
      raw({ held, body: "x\nNote: go token=notesecret9999" }),
    )!;
    const t = deliveryText(d, owner);
    expect(t).not.toContain("s3cr3t");
    expect(t).not.toContain("abcd1234secret");
    expect(t).not.toContain("notesecret9999");
  });

  it("a delivery without the object renders as before", () => {
    const d = parseDelivery(raw())!;
    expect(d.heldObject).toBeUndefined();
    expect(deliveryText(d, owner)).not.toContain("held: {");
    expect(deliveryText(d, owner)).toContain(d.body);
  });

  it("a malformed object is ignored", () => {
    const d = parseDelivery(raw({ held: { ...held, decision: "maybe" } }))!;
    expect(d.heldObject).toBeUndefined();
  });

  const withResult = (ok: boolean, body: string) =>
    parseDelivery(raw({ body, held: { ...held, result: { ok } } }))!;

  it("takes the decision and the outcome from the object, not the body", () => {
    const bad = withResult(false, "it did not apply");
    expect(bad.decision).toBe("allowed");
    expect(heldOutcome(bad)).toBe("failed");
    expect(heldOutcome(withResult(true, "Failed sign-ins"))).toBe("allowed");
  });

  it("with no result, held.state still says it failed", () => {
    const { result: _, ...bare } = held;
    const d = parseDelivery(raw({ held: { ...bare, state: "refused" } }))!;
    expect(heldOutcome(d)).toBe("failed");
  });

  it("keeps Hub's text and why under the held line", () => {
    const d = parseDelivery(
      raw({ held: { ...held, decision: "expired", why: "dead" } }),
    )!;
    const t = deliveryText(d, owner);
    expect(heldLineOf(t).why).toBe("dead");
    expect(t).toContain(d.body);
  });

  it("an allowed object without a result claims none", () => {
    const d = parseDelivery(raw({ held: { ...held, result: { x: 1 } } }))!;
    const h = heldLineOf(deliveryText(d, owner));
    expect(h.result).toBeUndefined();
    expect(deliveryText(d, owner)).toContain("result_unknown");
  });

  it("survives the saved queue and drops an unsafe result link", () => {
    const d = parseDelivery(raw({ held }))!;
    expect(parseDelivery(deliveryRaw(d))).toEqual(d);
    const bad = raw({ held: { ...held, result_url: "javascript:alert(1)" } });
    expect(parseDelivery(bad)!.heldObject!.result_url).toBeNull();
  });

  it("an agent author decides nothing", () => {
    const d = parseDelivery(
      raw({ held, author_agent: { name: "x", install: "i" } }),
    )!;
    expect(d.heldObject).toBeUndefined();
    expect(d.decision).toBeUndefined();
  });
});
