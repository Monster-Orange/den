import { describe, expect, it } from "@jest/globals";
import * as fs from "fs"; import * as os from "os"; import * as path from "path";
import { createOutbox, type OutboxState, type Route, type OutboxStore } from "../../../src/outbox/outbox.js";
import { typingRoute, type TypingDeps } from "../../../src/outbox/typing-route.js";
import { fileStore } from "../../../src/outbox/outbox-file-store.js";
const PERSON = { kind: "person" } as const;
const A = "agent-1";
const mem = () => { let d: OutboxState = {}; return { load: () => structuredClone(d), save: (s: OutboxState) => void (d = structuredClone(s)) }; };
const later = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const route = (over: Partial<Route> = {}) => { const sent: string[] = []; const r: Route = { id: "hook", canConfirm: true, ready: async () => true, handOver: async (_a, id) => { sent.push(id); return { ok: true }; }, seen: async () => false, ...over }; return { r, sent }; };
const box = (store: OutboxStore, routes: Route[], t = { t: 1_000_000 }, ids = { n: 0 }) => createOutbox({ store, routes, now: () => t.t, newId: () => `m${++ids.n}`, confirmMs: 1000 });
const type = (over: Partial<TypingDeps> = {}) => { const typed: string[] = []; return { typed, d: { state: async () => "idle", hasDraft: () => false, type: async (_a: string, x: string) => { typed.push(x); return true as const; }, ...over } as TypingDeps }; };
describe("2898 trial", () => {
  it("1a a message sent while another is being handed over is kept", async () => {
    const s = mem(); const { r } = route({ canConfirm: false, handOver: async () => { await later(); return { ok: true }; } });
    const o = box(s, [r]); o.send(A, "one", PERSON); const t = o.tick(A); await later(5); o.send(A, "two", PERSON); await t;
    expect(o.status(A).map((m) => m.text)).toEqual(["one", "two"]);
  });
  it("1b a message to another agent sent meanwhile is kept", async () => {
    const s = mem(); const { r } = route({ canConfirm: false, handOver: async () => { await later(); return { ok: true }; } });
    const o = box(s, [r]); o.send(A, "one", PERSON); const t = o.tick(A); await later(5); o.send("agent-2", "two", PERSON); await t;
    expect(o.status("agent-2").map((m) => m.text)).toEqual(["two"]);
  });
  it("2 two ticks at once hand a message over once", async () => {
    const s = mem(); const { r, sent } = route({ canConfirm: false, ready: async () => { await later(); return true; } });
    const o = box(s, [r]); o.send(A, "one", PERSON); await Promise.all([o.tick(A), o.tick(A)]);
    expect(sent).toEqual(["m1"]);
  });
  it("3a Den dies right after the first hand-over: at most two hand-overs in all", async () => {
    const s = mem(); const t = { t: 1 }; const ids = { n: 0 }; const sent: string[] = [];
    const die = route({ handOver: async (_a, id) => { sent.push(id); throw new Error("killed"); } }).r;
    const ok = route({ handOver: async (_a, id) => { sent.push(id); return { ok: true }; } }).r;
    box(s, [die], t, ids).send(A, "one", PERSON); await box(s, [die], t, ids).tick(A).catch(() => {});
    const o = box(s, [ok], t, ids); for (let i = 0; i < 5; i++) { await o.tick(A); t.t += 2000; }
    expect(sent.length).toBeLessThanOrEqual(2);
  });
  it("3b Den dies right after the second hand-over: never a third", async () => {
    const s = mem(); const t = { t: 1 }; const ids = { n: 0 }; const sent: string[] = [];
    const die = route({ handOver: async (_a, id) => { sent.push(id); throw new Error("killed"); } }).r;
    const ok = route({ handOver: async (_a, id) => { sent.push(id); return { ok: true }; } }).r;
    const a = box(s, [ok], t, ids); a.send(A, "one", PERSON); await a.tick(A); t.t += 2000;
    await box(s, [die], t, ids).tick(A).catch(() => {});
    const o = box(s, [ok], t, ids); for (let i = 0; i < 5; i++) { await o.tick(A); t.t += 2000; }
    expect(sent.length).toBeLessThanOrEqual(2);
  });
  it("3c after such a crash the record is looked at before sending again", async () => {
    const s = mem(); const ids = { n: 0 }; const t = { t: 1 }; const sent: string[] = [];
    const die = route({ handOver: async (_a, id) => { sent.push(id); throw new Error("killed"); } }).r;
    const ok = route({ handOver: async (_a, id) => { sent.push(id); return { ok: true }; }, seen: async (_a, id) => sent.includes(id) }).r;
    const a = box(s, [die], t, ids); a.send(A, "one", PERSON); await a.tick(A).catch(() => {});
    const o = box(s, [ok], t, ids); await o.tick(A); await o.tick(A);
    expect(sent).toEqual(["m1"]);
  });
  it.each([["not-ready" as const], [false as const]])("4 typing answers %s once: the messages are kept for later", async (ans) => {
    let n = 0; const { d, typed } = type({ type: async (_a, x) => { if (n++ === 0) return ans; typed.push(x); return true; } });
    const o = box(mem(), [typingRoute(d)]); o.send(A, "one", PERSON); o.send(A, "two", PERSON); o.send(A, "three", PERSON); await o.tick(A);
    expect(o.status(A).map((m) => [m.text, m.state])).not.toContainEqual(["two", "failed"]);
    expect(o.status(A).filter((m) => m.state === "failed").length).toBeLessThanOrEqual(ans === false ? 1 : 0);
  });
  it("5 handed over, then the agent stops for a long time: the message waits for Resume", async () => {
    const t = { t: 1 }; let stopped = false; const sent: string[] = [];
    const r = route({ ready: async () => !stopped, handOver: async (_a, id) => { if (stopped) return { ok: false, reason: "agent-stopped", later: true }; sent.push(id); return { ok: true }; } }).r;
    const o = box(mem(), [r], t); o.send(A, "one", PERSON); await o.tick(A); stopped = true; for (let i = 0; i < 5; i++) { t.t += 2000; await o.tick(A); }
    expect(o.status(A)[0].state).not.toBe("failed");
  });
  it("6 the second send waits while the route is not ready", async () => {
    const t = { t: 1 }; let ready = true; const { r, sent } = route({ ready: async () => ready });
    const o = box(mem(), [r], t); o.send(A, "one", PERSON); await o.tick(A); ready = false; t.t += 2000; await o.tick(A);
    expect(sent.length).toBe(1);
  });
  it("7 a damaged state file is not silently replaced by an empty one", () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2898-")); const f = path.join(d, "o.json");
    try { const bad = '{"agent-1":[{"id":"m1","text":"keep me"'; fs.writeFileSync(f, bad); const o = box(fileStore(f), [route().r], undefined, { n: 5 }); try { o.send(A, "new", PERSON); } catch { /* refused is fine */ }
      expect(fs.readdirSync(d).some((n) => fs.readFileSync(path.join(d, n), "utf8").includes("keep me"))).toBe(true);
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  });
});
