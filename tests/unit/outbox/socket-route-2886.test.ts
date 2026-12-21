import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import {
  recordCountId,
  recordHasId,
  recordQueuedId,
} from "../../../src/outbox/record-reader.js";
import { locateSession } from "../../../src/outbox/session-files.js";
import {
  socketRoute,
  type SocketDeps,
} from "../../../src/outbox/socket-route.js";

const tmps: string[] = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "s2886-"));
  tmps.push(d);
  return d;
};
afterAll(() =>
  tmps.forEach((d) => fs.rmSync(d, { recursive: true, force: true })),
);

const listen = (sock: string) =>
  new Promise<{ lines: string[]; close: () => void }>((resolve) => {
    const lines: string[] = [];
    const conns = new Set<net.Socket>();
    const srv = net.createServer((c) => {
      conns.add(c);
      let buf = "";
      c.on("data", (d) => {
        buf += d.toString();
        const parts = buf.split("\n");
        buf = parts.pop() ?? "";
        lines.push(...parts);
      });
      c.on("error", () => undefined);
    });
    srv.listen(sock, () =>
      resolve({
        lines,
        close: () => {
          conns.forEach((c) => c.destroy());
          srv.close();
        },
      }),
    );
  });
const KEY = "k".repeat(64);
const deps = (
  sock: string | null,
  over: Partial<SocketDeps> = {},
): SocketDeps => ({
  locate: () => (sock ? { path: sock, key: KEY } : null),
  hasId: async () => false,
  running: async () => true,
  settleMs: 20,
  ...over,
});

describe("the socket route writes an authenticated user line", () => {
  it("sends the auth line and then the user line with the text, in that order", async () => {
    const sock = path.join(tmp(), "a.sock");
    const srv = await listen(sock);
    const res = await socketRoute(deps(sock)).handOver(
      "agent-1",
      "m1",
      "[den:m1] hello",
    );
    await new Promise((r) => setTimeout(r, 80));
    srv.close();
    expect(res).toEqual({ ok: true });
    expect(srv.lines.map((l) => JSON.parse(l))).toEqual([
      { type: "auth", key: KEY },
      { type: "user", message: { role: "user", content: "[den:m1] hello" } },
    ]);
  });
  it("the result never carries the key", async () => {
    const sock = path.join(tmp(), "a.sock");
    const srv = await listen(sock);
    const res = await socketRoute(deps(sock)).handOver("agent-1", "m1", "x");
    srv.close();
    expect(JSON.stringify(res)).not.toContain(KEY);
  });
  it("can confirm, and is not available without a session socket or when the agent is not running", async () => {
    expect(socketRoute(deps(null)).canConfirm).toBe(true);
    expect(await socketRoute(deps(null)).available?.("a")).toBe(false);
    expect(
      await socketRoute(
        deps("/x/y.sock", { running: async () => false }),
      ).available?.("a"),
    ).toBe(false);
    expect(await socketRoute(deps("/x/y.sock")).available?.("a")).toBe(true);
  });
  it("a refused connection is a failure that is not later: the route is put out", async () => {
    const res = await socketRoute(deps(path.join(tmp(), "none.sock"))).handOver(
      "a",
      "m1",
      "x",
    );
    expect(res).toMatchObject({ ok: false, reason: "socket-unreachable" });
    expect(res).not.toHaveProperty("later");
  });
  it("seen asks the record for the id", async () => {
    const r = socketRoute(
      deps("/x/y.sock", { hasId: async (_a, id) => id === "m7" }),
    );
    expect(await r.seen("a", "m7")).toBe(true);
    expect(await r.seen("a", "m8")).toBe(false);
  });
});

describe("reading the agent's own record for an id", () => {
  const file = (text: string) => {
    const f = path.join(tmp(), "t.jsonl");
    fs.writeFileSync(f, text);
    return f;
  };
  it("finds the plain and the briefed header forms, and only the exact id", () => {
    const f = file(
      `${JSON.stringify({ type: "user", message: { content: "[den:m1] one" } })}\n${JSON.stringify({ type: "user", message: { content: "[den:m10 from:Ward code:1] ten" } })}\n`,
    );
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
    const f = file(
      `[den:old] first\n${"x".repeat(3_000_000)}\n[den:new] last\n`,
    );
    expect(recordHasId(f, "new")).toBe(true);
    expect(recordHasId(f, "old")).toBe(false);
  });
});

describe("finding a session's socket and key (a throwaway or Den-launched session's own files)", () => {
  const home = (withKey: boolean, sockPath = "/tmp/cc-socks/42.sock") => {
    const h = tmp();
    const dir = path.join(h, ".claude", "sessions");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "42.json"),
      JSON.stringify({
        pid: 42,
        messagingSocketPath: sockPath,
        peerProtocol: 1,
      }),
    );
    if (withKey)
      fs.writeFileSync(path.join(dir, `42.${"a".repeat(64)}.key`), KEY + "\n", {
        mode: 0o600,
      });
    return h;
  };
  it("reads the socket path and the key", () => {
    expect(locateSession(home(true), 42)).toEqual({
      path: "/tmp/cc-socks/42.sock",
      key: KEY,
    });
  });
  it("is null without a key file, for a missing pid, and for a path that is not a socket path", () => {
    expect(locateSession(home(false), 42)).toBeNull();
    expect(locateSession(home(true), 43)).toBeNull();
    expect(locateSession(home(true, "relative.txt"), 42)).toBeNull();
  });
});

import { locateSessionById } from "../../../src/outbox/session-files.js";
import {
  createOutbox,
  type OutboxState,
  type Route,
} from "../../../src/outbox/outbox.js";
import { outboxRoutes } from "../../../src/outbox/routes.js";

describe("finding the session by the conversation id Den gave it (no pid guessing, one key file read)", () => {
  const make = () => {
    const h = tmp();
    const dir = path.join(h, ".claude", "sessions");
    fs.mkdirSync(dir, { recursive: true });
    for (const [pid, sid] of [
      [41, "sid-other"],
      [42, "sid-mine"],
    ] as const) {
      fs.writeFileSync(
        path.join(dir, `${pid}.json`),
        JSON.stringify({
          pid,
          sessionId: sid,
          messagingSocketPath: `/tmp/cc-socks/${pid}.sock`,
        }),
      );
      fs.writeFileSync(
        path.join(dir, `${pid}.${"b".repeat(64)}.key`),
        `key-of-${pid}\n`,
      );
    }
    return { h, dir };
  };
  it("returns the matching session only", () => {
    expect(locateSessionById(make().h, "sid-mine")).toEqual({
      path: "/tmp/cc-socks/42.sock",
      key: "key-of-42",
    });
  });
  it("never opens another session's key file", () => {
    const { h } = make();
    const opened: string[] = [];
    locateSessionById(
      h,
      "sid-mine",
      (f) => (opened.push(f), fs.readFileSync(f, "utf8")),
    );
    expect(opened.some((f) => f.includes("41.") && f.endsWith(".key"))).toBe(
      false,
    );
    expect(opened.some((f) => f.includes("42.") && f.endsWith(".key"))).toBe(
      true,
    );
  });
  it("is null for an unknown conversation id or an empty one", () => {
    expect(locateSessionById(make().h, "nope")).toBeNull();
    expect(locateSessionById(make().h, "")).toBeNull();
  });
});

describe("the one switch: the socket route off sends everything by typing, and never reads a key", () => {
  const mem = () => {
    let d: OutboxState = {};
    return {
      load: () => structuredClone(d),
      save: (s: OutboxState) => void (d = structuredClone(s)),
    };
  };
  it("off at once, on at once, no restart", async () => {
    let on = false;
    let located = 0;
    const typed: string[] = [];
    const sock = path.join(tmp(), "a.sock");
    const srv = await listen(sock);
    const routes = outboxRoutes({
      socketOn: () => on,
      socket: deps(sock, {
        locate: () => (located++, { path: sock, key: KEY }),
        hasId: async () => true,
      }),
      typing: {
        id: "typing",
        canConfirm: false,
        ready: async () => true,
        handOver: async (_a, _i, t) => (typed.push(t), { ok: true }),
        seen: async () => false,
      } as Route,
    });
    const o = createOutbox({
      store: mem(),
      routes,
      newId: (() => {
        let n = 0;
        return () => `m${++n}`;
      })(),
    });
    o.send("a", "one", { kind: "den" });
    await o.tick("a");
    expect(typed).toEqual(["[den:m1] one"]);
    expect(located).toBe(0);
    on = true;
    o.send("a", "two", { kind: "den" });
    await o.tick("a");
    expect(located).toBeGreaterThan(0);
    expect(typed).toHaveLength(1);
    on = false;
    o.send("a", "three", { kind: "den" });
    await o.tick("a");
    expect(typed).toEqual(["[den:m1] one", "[den:m3] three"]);
    srv.close();
  });
});

describe("counting copies of an id in the record (issue 2886)", () => {
  it("counts first and again copies, never a longer id", () => {
    const f = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), "copies-")),
      "r.jsonl",
    );
    fs.writeFileSync(
      f,
      ["[den:m1] a", "[den:m1 again] a", "[den:m10] b", "x [den:m1]"].join(
        "\n",
      ),
    );
    expect(recordCountId(f, "m1")).toBe(3);
    expect(recordCountId(f, "m10")).toBe(1);
    expect(recordCountId(f, "m2")).toBe(0);
    expect(recordCountId(path.join(path.dirname(f), "none"), "m1")).toBe(0);
  });
});

describe("a line in Claude Code's own queue is not a delivery (issue 2886, trial dialog-stuck)", () => {
  const rec = (lines: object[]) => {
    const f = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), "queue-")),
      "r.jsonl",
    );
    fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join("\n"));
    return f;
  };
  it("an enqueue entry alone does not count; a user message or a queued command does", () => {
    const enq = {
      type: "queue-operation",
      operation: "enqueue",
      content: "[den:m1] hi",
    };
    expect(recordHasId(rec([enq]), "m1")).toBe(false);
    expect(recordCountId(rec([enq]), "m1")).toBe(0);
    expect(
      recordHasId(
        rec([
          enq,
          { type: "user", message: { role: "user", content: "[den:m1] hi" } },
        ]),
        "m1",
      ),
    ).toBe(true);
    expect(
      recordHasId(
        rec([
          enq,
          {
            type: "attachment",
            attachment: { type: "queued_command", prompt: "[den:m1] hi" },
          },
        ]),
        "m1",
      ),
    ).toBe(true);
  });
  it("a dequeue or remove entry does not count either", () => {
    expect(
      recordHasId(
        rec([
          {
            type: "queue-operation",
            operation: "dequeue",
            content: "[den:m1] hi",
          },
        ]),
        "m1",
      ),
    ).toBe(false);
  });
});

describe("is an id in the agent's own queue (issue 2886, trial busy)", () => {
  it("true for an enqueue entry only, false for a user message, nothing, or a longer id", () => {
    const f = (lines: object[]) => {
      const p = path.join(
        fs.mkdtempSync(path.join(os.tmpdir(), "enq-")),
        "r.jsonl",
      );
      fs.writeFileSync(p, lines.map((l) => JSON.stringify(l)).join("\n"));
      return p;
    };
    const enq = {
      type: "queue-operation",
      operation: "enqueue",
      content: "[den:m1] hi",
    };
    expect(recordQueuedId(f([enq]), "m1")).toBe(true);
    expect(recordQueuedId(f([enq]), "m10")).toBe(false);
    expect(
      recordQueuedId(
        f([{ type: "user", message: { content: "[den:m1] hi" } }]),
        "m1",
      ),
    ).toBe(false);
    expect(recordQueuedId(path.join(os.tmpdir(), "none-xyz"), "m1")).toBe(
      false,
    );
    const op = (operation: string) => ({
      type: "queue-operation",
      operation,
      content: "[den:m1] hi",
    });
    expect(recordQueuedId(f([op("enqueue"), op("remove")]), "m1")).toBe(false);
    expect(recordQueuedId(f([op("enqueue"), op("dequeue")]), "m1")).toBe(false);
    expect(
      recordQueuedId(f([op("enqueue"), op("remove"), op("enqueue")]), "m1"),
    ).toBe(true);
  });
});

describe("only what reached the agent counts, not what it said or ran (issue 2886, late-copy count)", () => {
  const rec = (lines: object[]) => {
    const f = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), "inbound-")),
      "r.jsonl",
    );
    fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join("\n"));
    return f;
  };
  const user = {
    type: "user",
    message: { role: "user", content: "[den:m1] hi" },
  };
  const userBlocks = {
    type: "user",
    message: {
      role: "user",
      content: [{ type: "text", text: "[den:m1 again] hi" }],
    },
  };
  const queued = {
    type: "attachment",
    attachment: { type: "queued_command", prompt: "[den:m1] hi" },
  };
  it("counts user text and queued commands", () => {
    expect(recordCountId(rec([user, userBlocks, queued]), "m1")).toBe(3);
  });
  it("does not count the agent's own reply, a tool call, or a tool result that names the id", () => {
    const reply = {
      type: "assistant",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "acked [den:m1] done" }],
      },
    };
    const call = {
      type: "assistant",
      message: {
        role: "assistant",
        content: [
          {
            type: "tool_use",
            name: "Bash",
            input: { command: "echo [den:m1]" },
          },
        ],
      },
    };
    const result = {
      type: "user",
      message: {
        role: "user",
        content: [{ type: "tool_result", content: "[den:m1] hi" }],
      },
    };
    expect(recordCountId(rec([user, reply, call, result]), "m1")).toBe(1);
    expect(recordHasId(rec([reply, call, result]), "m1")).toBe(false);
  });
});
