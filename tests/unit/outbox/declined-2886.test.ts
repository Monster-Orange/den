import { describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createOutbox, type OutboxState, type Route, type Sender } from "../../../src/outbox/outbox.js";
import { recordHeldId } from "../../../src/outbox/record-reader.js";

const A = "agent-1";
const FROM: Sender = { kind: "agent", name: "den-builder" };
const CONFIRM = 1000;
const GRACE = 5000;
const mem = () => {
  let d: OutboxState = {};
  return { load: () => structuredClone(d), save: (s: OutboxState) => void (d = structuredClone(s)) };
};

describe("a held-peer line in the agent's record (issue 2886, declined)", () => {
  const file = (lines: object[]) => {
    const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "held-")), "r.jsonl");
    fs.writeFileSync(p, lines.map((l) => JSON.stringify(l)).join("\n"));
    return p;
  };
  const held = (id: string) => ({ type: "system", subtype: "informational", content: `Held peer message from an unidentified session [verified pid 1]; preview: «den:${id} Please write` });
  it("is found by the id without its brackets, not by another id or a longer one", () => {
    expect(recordHeldId(file([held("t-950")]), "t-950")).toBe(true);
    expect(recordHeldId(file([held("t-950")]), "t-95")).toBe(false);
    expect(recordHeldId(file([held("t-9500")]), "t-950")).toBe(false);
    expect(recordHeldId(path.join(os.tmpdir(), "none-held-xyz"), "t-950")).toBe(false);
  });
  it("only a system informational line counts, not a user message that quotes it", () => {
    expect(recordHeldId(file([{ type: "user", message: { content: "«den:t-950 x" } }]), "t-950")).toBe(false);
    expect(recordHeldId(file([{ type: "system", subtype: "other", content: "«den:t-950 x" }]), "t-950")).toBe(false);
  });
});

describe("a person's No is never overridden by typing (issue 2886, declined)", () => {
  const build = () => {
    const s = { held: true, box: true, read: false, queued: false };
    const typed: string[] = [];
    const socket: Route = {
      id: "socket", canConfirm: true, ready: async () => true, handOver: async () => ({ ok: true }),
      seen: async () => s.read, queued: async () => s.queued, held: async () => s.held,
    };
    const typing: Route = {
      id: "typing", canConfirm: false, ready: async () => !s.box, blocked: async () => (s.box ? "agent-waiting-on-person" : undefined),
      handOver: async (_a, id) => (typed.push(id), { ok: true }), seen: async () => false,
    };
    const t = { t: 1_000_000 };
    const o = createOutbox({ store: mem(), routes: [socket, typing], now: () => t.t, newId: () => "m1", confirmMs: CONFIRM, heldGraceMs: GRACE });
    return { s, typed, t, o };
  };
  it("while the box is on screen the message waits on the person, however long", async () => {
    const { t, o, typed } = build();
    o.send(A, "do it", FROM); await o.tick(A);
    for (let i = 0; i < 5; i++) { t.t += 60_000; await o.tick(A); }
    expect(o.status(A)[0]).toMatchObject({ state: "handed", detail: "agent-waiting-on-person" });
    expect(typed).toEqual([]);
  });
  it("box gone, held line present, nothing followed: failed with reason declined, after one more look, never typed", async () => {
    const { s, t, o, typed } = build();
    o.send(A, "do it", FROM); await o.tick(A);
    s.box = false; t.t += CONFIRM + 1; await o.tick(A);
    expect(o.status(A)[0].state).toBe("handed");
    t.t += GRACE + 1; await o.tick(A);
    expect(o.status(A)[0]).toMatchObject({ state: "failed", reason: "declined" });
    t.t += 600_000; await o.tick(A);
    expect(typed).toEqual([]);
  });
  it("a box that is still being drawn is not a decline: if it shows again at the second look the message keeps waiting", async () => {
    const { s, t, o, typed } = build();
    o.send(A, "do it", FROM); await o.tick(A);
    s.box = false; t.t += CONFIRM + 1; await o.tick(A);
    s.box = true; t.t += GRACE + 1; await o.tick(A);
    expect(o.status(A)[0]).toMatchObject({ state: "handed", detail: "agent-waiting-on-person" });
    expect(typed).toEqual([]);
  });
  it("the person accepted: the enqueue or the message shows, and it is delivered, not failed", async () => {
    const { s, t, o } = build();
    o.send(A, "do it", FROM); await o.tick(A);
    s.box = false; t.t += CONFIRM + 1; await o.tick(A);
    s.read = true; t.t += GRACE + 1; await o.tick(A);
    expect(o.status(A)[0].state).toBe("delivered");
  });
  it("without a held line, a lost message still gets its second copy as before", async () => {
    const { s, t, o, typed } = build();
    s.held = false; s.box = false;
    o.send(A, "do it", FROM); await o.tick(A);
    t.t += CONFIRM + 1; await o.tick(A);
    expect(typed).toEqual(["m1"]);
  });
});
