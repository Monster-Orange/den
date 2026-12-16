import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { recordHasId } from "../../../src/outbox/record-reader.js";
import { locateSession } from "../../../src/outbox/session-files.js";
import { socketRoute, type SocketDeps } from "../../../src/outbox/socket-route.js";

const tmps: string[] = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "s2886-")); tmps.push(d); return d; };
afterAll(() => tmps.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

const listen = (sock: string) => new Promise<{ lines: string[]; close: () => void }>((resolve) => {
  const lines: string[] = []; const conns = new Set<net.Socket>();
  const srv = net.createServer((c) => { conns.add(c); let buf = ""; c.on("data", (d) => { buf += d.toString(); const parts = buf.split("\n"); buf = parts.pop() ?? ""; lines.push(...parts); }); c.on("error", () => undefined); });
  srv.listen(sock, () => resolve({ lines, close: () => { conns.forEach((c) => c.destroy()); srv.close(); } }));
});
const KEY = "k".repeat(64);
const deps = (sock: string | null, over: Partial<SocketDeps> = {}): SocketDeps => ({
  locate: () => (sock ? { path: sock, key: KEY } : null),
  hasId: async () => false,
  running: async () => true,
  settleMs: 20,
  ...over,
});

describe("the socket route writes an authenticated user line", () => {
  it("sends the auth line and then the user line with the text, in that order", async () => {
    const sock = path.join(tmp(), "a.sock"); const srv = await listen(sock);
    const res = await socketRoute(deps(sock)).handOver("agent-1", "m1", "[den:m1] hello");
    await new Promise((r) => setTimeout(r, 80)); srv.close();
    expect(res).toEqual({ ok: true });
    expect(srv.lines.map((l) => JSON.parse(l))).toEqual([
      { type: "auth", key: KEY },
      { type: "user", message: { role: "user", content: "[den:m1] hello" } },
    ]);
  });
  it("the result never carries the key", async () => {
    const sock = path.join(tmp(), "a.sock"); const srv = await listen(sock);
    const res = await socketRoute(deps(sock)).handOver("agent-1", "m1", "x");
    srv.close();
    expect(JSON.stringify(res)).not.toContain(KEY);
  });
  it("can confirm, and is not available without a session socket or when the agent is not running", async () => {
    expect(socketRoute(deps(null)).canConfirm).toBe(true);
    expect(await socketRoute(deps(null)).available?.("a")).toBe(false);
    expect(await socketRoute(deps("/x/y.sock", { running: async () => false })).available?.("a")).toBe(false);
    expect(await socketRoute(deps("/x/y.sock")).available?.("a")).toBe(true);
  });
  it("a refused connection is a failure that is not later: the route is put out", async () => {
    const res = await socketRoute(deps(path.join(tmp(), "none.sock"))).handOver("a", "m1", "x");
    expect(res).toMatchObject({ ok: false, reason: "socket-unreachable" });
    expect(res).not.toHaveProperty("later");
  });
  it("seen asks the record for the id", async () => {
    const r = socketRoute(deps("/x/y.sock", { hasId: async (_a, id) => id === "m7" }));
    expect(await r.seen("a", "m7")).toBe(true);
    expect(await r.seen("a", "m8")).toBe(false);
  });
});

describe("reading the agent's own record for an id", () => {
  const file = (text: string) => { const f = path.join(tmp(), "t.jsonl"); fs.writeFileSync(f, text); return f; };
  it("finds the plain and the briefed header forms, and only the exact id", () => {
    const f = file('{"a":"[den:m1] one"}\n{"b":"[den:m10 from:Ward code:1] ten"}\n');
    expect(recordHasId(f, "m1")).toBe(true);
    expect(recordHasId(f, "m10")).toBe(true);
    expect(recordHasId(f, "m2")).toBe(false);
    expect(recordHasId(f, "m")).toBe(false);
  });
  it("a missing file or an empty id has no id", () => {
    expect(recordHasId(path.join(tmp(), "none.jsonl"), "m1")).toBe(false);
    expect(recordHasId(file("x"), "")).toBe(false);
  });
  it("reads only the end of a big record", () => {
    const f = file(`[den:old] first\n${"x".repeat(3_000_000)}\n[den:new] last\n`);
    expect(recordHasId(f, "new")).toBe(true);
    expect(recordHasId(f, "old")).toBe(false);
  });
});

describe("finding a session's socket and key (a throwaway or Den-launched session's own files)", () => {
  const home = (withKey: boolean, sockPath = "/tmp/cc-socks/42.sock") => {
    const h = tmp(); const dir = path.join(h, ".claude", "sessions"); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "42.json"), JSON.stringify({ pid: 42, messagingSocketPath: sockPath, peerProtocol: 1 }));
    if (withKey) fs.writeFileSync(path.join(dir, `42.${"a".repeat(64)}.key`), KEY + "\n", { mode: 0o600 });
    return h;
  };
  it("reads the socket path and the key", () => {
    expect(locateSession(home(true), 42)).toEqual({ path: "/tmp/cc-socks/42.sock", key: KEY });
  });
  it("is null without a key file, for a missing pid, and for a path that is not a socket path", () => {
    expect(locateSession(home(false), 42)).toBeNull();
    expect(locateSession(home(true), 43)).toBeNull();
    expect(locateSession(home(true, "relative.txt"), 42)).toBeNull();
  });
});
