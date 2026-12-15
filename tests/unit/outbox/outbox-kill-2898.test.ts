import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createOutbox, type OutboxState, type Route } from "../../../src/outbox/outbox.js";
import { typingRoute, type TypingDeps } from "../../../src/outbox/typing-route.js";

const ROOT = path.resolve(__dirname, "../../..");
const PERSON = { kind: "person" } as const;
const A = "agent-1";
const tmps: string[] = [];
afterAll(() => tmps.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

const CHILD = (dir: string, mode: "kill" | "ok", confirming: boolean) => `
import * as fs from "node:fs";
import { createOutbox } from ${JSON.stringify(path.join(ROOT, "src/outbox/outbox.ts"))};
import { fileStore } from ${JSON.stringify(path.join(ROOT, "src/outbox/outbox-file-store.ts"))};
const log = ${JSON.stringify(path.join(dir, "sent.log"))};
const route = {
  id: "r", canConfirm: ${confirming},
  ready: async () => true,
  handOver: async (_a, id) => {
    fs.appendFileSync(log, id + "\\n");
    ${mode === "kill" ? 'process.kill(process.pid, "SIGKILL");' : ""}
    return { ok: true };
  },
  seen: async (_a, id) => ${confirming} && fs.existsSync(log) && fs.readFileSync(log, "utf8").split("\\n").includes(id),
};
let n = 0;
const t = { t: Date.now() };
const o = createOutbox({ store: fileStore(${JSON.stringify(path.join(dir, "outbox.json"))}), routes: [route], newId: () => "m" + (++n), now: () => t.t, confirmMs: 10 });
if (${JSON.stringify(mode)} === "kill") o.send(${JSON.stringify(A)}, "one");
for (let i = 0; i < 4; i++) { await o.tick(${JSON.stringify(A)}); t.t += 1000; }
console.log(JSON.stringify(o.status(${JSON.stringify(A)})));
`;

const run = (dir: string, mode: "kill" | "ok", confirming: boolean) => {
  const f = path.join(dir, `child-${mode}.mts`);
  fs.writeFileSync(f, CHILD(dir, mode, confirming));
  return spawnSync(process.execPath, ["--import", "tsx", f], { cwd: ROOT, encoding: "utf8", timeout: 60_000 });
};
const sentLog = (dir: string) => fs.readFileSync(path.join(dir, "sent.log"), "utf8").trim().split("\n");

describe("Den killed in the middle of a send (2898 point 3)", () => {
  it("a route that can read the record: the record is checked first, the message is not sent again", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-kill-")); tmps.push(dir);
    expect(run(dir, "kill", true).signal).toBe("SIGKILL");
    const r = run(dir, "ok", true);
    expect(r.status).toBe(0);
    expect(sentLog(dir)).toEqual(["m1"]);
    expect(JSON.parse(r.stdout.trim().split("\n").at(-1) as string)[0]).toMatchObject({ id: "m1", state: "delivered" });
  });
  it("a route that cannot read the record: it ends as sent-not-confirmed and is never typed again", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-kill-")); tmps.push(dir);
    expect(run(dir, "kill", false).signal).toBe("SIGKILL");
    const r = run(dir, "ok", false);
    expect(r.status).toBe(0);
    expect(sentLog(dir)).toEqual(["m1"]);
    expect(JSON.parse(r.stdout.trim().split("\n").at(-1) as string)[0]).toMatchObject({ id: "m1", state: "sent-not-confirmed" });
  });
});

const mem = () => { let d: OutboxState = {}; return { load: () => structuredClone(d), save: (s: OutboxState) => void (d = structuredClone(s)) }; };
const typeDeps = (over: Partial<TypingDeps> = {}) => { const typed: string[] = []; return { typed, d: { state: async () => "idle", hasDraft: () => false, type: async (_a: string, x: string) => { typed.push(x); return true as const; }, ...over } as TypingDeps }; };

describe("a stopped agent that cannot be resumed (2898 point 8)", () => {
  it("fails its messages with the reason instead of waiting for ever", async () => {
    const { d, typed } = typeDeps({ state: async () => "stopped", resumable: () => false });
    const o = createOutbox({ store: mem(), routes: [typingRoute(d)], newId: () => "m1" });
    o.send(A, "one", PERSON); await o.tick(A);
    expect(typed).toEqual([]);
    expect(o.status(A)[0]).toMatchObject({ state: "failed", reason: "no-route", detail: "agent-not-resumable" });
  });
  it("but keeps them waiting when it can be resumed", async () => {
    const { d } = typeDeps({ state: async () => "stopped", resumable: () => true });
    const o = createOutbox({ store: mem(), routes: [typingRoute(d)], newId: () => "m1" });
    o.send(A, "one", PERSON); await o.tick(A);
    expect(o.status(A)[0].state).toBe("waiting");
  });
});

describe("a new agent that reuses an id (2898 point 9)", () => {
  it("does not receive the old agent's messages: they fail as agent-replaced", async () => {
    let record = "rec-old";
    const sent: string[] = [];
    const r: Route = { id: "r", canConfirm: false, ready: async () => true, handOver: async (_a, id) => { sent.push(id); return { ok: true }; }, seen: async () => false };
    const o = createOutbox({ store: mem(), routes: [r], newId: () => "m1", incarnation: () => record });
    o.send(A, "for the old one", PERSON);
    record = "rec-new";
    await o.tick(A);
    expect(sent).toEqual([]);
    expect(o.status(A)[0]).toMatchObject({ state: "failed", reason: "agent-replaced" });
  });
  it("the typing route is told which record to type into", async () => {
    const seen: (string | undefined)[] = [];
    const { d } = typeDeps({ incarnation: () => "rec-1", type: async (_a, _x, rec) => { seen.push(rec); return true; } });
    const o = createOutbox({ store: mem(), routes: [typingRoute(d)], newId: () => "m1", incarnation: () => "rec-1" });
    o.send(A, "one", PERSON); await o.tick(A);
    expect(seen).toEqual(["rec-1"]);
  });
});
