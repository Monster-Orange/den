import http from "node:http";
import type { AddressInfo } from "node:net";
import { handleAgentRoutes } from "../../../src/agents/agent-routes.js";
import { sendFirstInstruction } from "../../../src/agents/input-cli.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  agentInputState,
  busyAgentIds,
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import { typeMessage } from "../../../src/ui/server/agent-say.js";
import type { SessionInfo } from "../../../src/sessions/types.js";
import { getRuntime, runtimeIds } from "../../../src/shared/agents/runtime.js";
import "../../../src/shared/agents/runtimes.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

const rawFirst = (quietMs: number, maxMs: number) =>
  (async (d, id, text) => {
    const rec = readRecord(d.stateDir(), id)!;
    return sendFirstInstruction(d, rec.session.id, rec.runtime, text, { quietMs, maxMs });
  }) as typeof typeIntoAgent;

afterEach(cleanupRigs);

const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);
const record = (r: Rig, id: string) =>
  JSON.parse(
    fs.readFileSync(path.join(r.stateDir, "agents", `${id}.json`), "utf-8"),
  ) as Record<string, unknown>;
const line = (o: unknown) => `${JSON.stringify(o)}\n`;
const ask = line({
  type: "user",
  timestamp: new Date().toISOString(),
  message: { role: "user", content: "plan the release" },
});
const answer = line({
  type: "assistant",
  timestamp: new Date().toISOString(),
  message: { role: "assistant", stop_reason: "end_turn", content: [] },
});

const askAt = (t: Date) =>
  line({
    type: "user",
    timestamp: t.toISOString(),
    message: { role: "user", content: "plan the release" },
  });

const cutAt = (t: Date) =>
  askAt(new Date(t.getTime() - 5_000)) +
  line({
    type: "assistant",
    timestamp: t.toISOString(),
    message: {
      role: "assistant",
      stop_reason: "tool_use",
      content: [
        { type: "tool_use", id: "t1", name: "Bash" },
        { type: "tool_use", id: "t2", name: "Read" },
      ],
    },
  }) +
  Array.from({ length: 10 }, (_, i) =>
    line(
      i % 2
        ? { type: "permission-mode", permissionMode: "default" }
        : { type: "cost-state", n: i },
    ),
  ).join("");

async function started(
  r: Rig,
  transcript: string | null | (() => string),
): Promise<void> {
  expect(await agents(r, "start", "-w", "north", "--persona", "planner")).toBe(
    0,
  );
  await settle();
  if (transcript === null) return;
  write(r, typeof transcript === "function" ? transcript() : transcript);
}

function transcriptOf(r: Rig): string {
  const token = record(r, "planner").resumeToken as string;
  return path.join(
    r.dir,
    "claude-config",
    "projects",
    "-work",
    `${token}.jsonl`,
  );
}

function write(r: Rig, body: string): void {
  const file = transcriptOf(r);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  r.deps.env = {
    ...r.deps.env,
    CLAUDE_CONFIG_DIR: path.join(r.dir, "claude-config"),
  };
}

async function sessionStart(r: Rig): Promise<number> {
  const d = resolveAgentsDeps(r.deps);
  const c = await d.connect();
  try {
    const id = (record(r, "planner").session as { id: string }).id;
    const s = (await c.list()).find((x) => x.ref.id === id);
    return Date.parse(s!.startedAt);
  } finally {
    c.close();
  }
}

const DIALOG =
  "Bash command\r\n\r\n  npm run build\r\n  Build it\r\n\r\n" +
  "Do you want to proceed?\r\n❯ 1. Yes\r\n" +
  "  2. Yes, and don't ask again for npm run build commands in /work\r\n" +
  "  3. No, and tell Claude what to do differently (esc)\r\n";

const TRUST =
  "Do you trust the files in this folder?\r\n\r\n/work\r\n\r\n" +
  "❯ 1. Yes, proceed\r\n  2. No, exit\r\n";

describe("agentInputState", () => {
  it("no such agent: missing", async () => {
    const r = await rig();
    expect(await agentInputState(resolveAgentsDeps(r.deps), "nobody")).toBe(
      "missing",
    );
  });

  it("its turn ended: idle; an approval waiting on it: busy", async () => {
    const r = await rig();
    await started(r, ask + answer);
    r.made[0].emit("> ");
    await settle();
    const d = resolveAgentsDeps(r.deps);
    expect(await agentInputState(d, "planner")).toBe("idle");
    expect(await agentInputState(d, "planner", new Set(["planner"]))).toBe(
      "busy",
    );
  });

  it("mid-turn: busy", async () => {
    const r = await rig();
    await started(r, () => askAt(new Date()));
    expect(await agentInputState(resolveAgentsDeps(r.deps), "planner")).toBe(
      "busy",
    );
  });

  it("stopped: stopped; no session host running: stopped, and none started", async () => {
    const r = await rig();
    await started(r, ask + answer);
    const d = resolveAgentsDeps(r.deps);
    let connects = 0;
    const none = {
      ...d,
      connectExisting: async () => null,
      connect: async () => {
        connects++;
        throw new Error("must not start a host");
      },
    };
    expect(await agentInputState(none, "planner")).toBe("stopped");
    expect(connects).toBe(0);
    expect(await agents(r, "stop", "planner", "-w", "north")).toBe(0);
    await settle();
    expect(await agentInputState(d, "planner")).toBe("stopped");
  });

  it("a turn Den can't read: quiet output is idle, output still coming is busy", async () => {
    const r = await rig();
    await started(r, null);
    r.made[0].emit("> ");
    await settle();
    const d = resolveAgentsDeps(r.deps);
    expect(await agentInputState(d, "planner", new Set(), 200)).toBe("idle");
    const spin = setInterval(() => r.made[0].emit("."), 40);
    try {
      expect(await agentInputState(d, "planner", new Set(), 300)).toBe("busy");
    } finally {
      clearInterval(spin);
    }
  });
});

describe("issue 607: a turn cut by a terminal host restart", () => {
  it("cut before its live session started: idle, and no restart waits on it", async () => {
    const r = await rig();
    await started(r, null);
    r.made[0].emit("> ");
    const since = await sessionStart(r);
    write(r, cutAt(new Date(since - 60_000)));
    const d = resolveAgentsDeps(r.deps);
    expect(await agentInputState(d, "planner")).toBe("idle");
    expect(await busyAgentIds(d, ["planner"])).toEqual([]);
  });

  it("the same tail written in its live session: busy, as before", async () => {
    const r = await rig();
    await started(r, null);
    const since = await sessionStart(r);
    write(r, cutAt(new Date(since + 1_000)));
    const d = resolveAgentsDeps(r.deps);
    expect(await agentInputState(d, "planner")).toBe("busy");
    expect(await busyAgentIds(d, ["planner"])).toEqual(["planner"]);
  });

  it("no session start it can read: the agent record's start", async () => {
    const r = await rig();
    await started(r, null);
    r.made[0].emit("> ");
    const recAt = Date.parse(record(r, "planner").startedAt as string);
    const tick = new Date();
    write(r, cutAt(new Date(recAt - 60_000)));
    fs.utimesSync(transcriptOf(r), tick, tick);
    const d = resolveAgentsDeps(r.deps);
    const blank = <C extends { list: () => Promise<SessionInfo[]> }>(c: C) =>
      Object.assign(Object.create(c) as C, {
        list: async () =>
          (await c.list()).map((s) => ({ ...s, startedAt: "" })),
      });
    const noStart = {
      ...d,
      connect: async () => blank(await d.connect()),
      connectExisting: async () => {
        const c = await d.connectExisting();
        return c ? blank(c) : c;
      },
    };
    expect(await agentInputState(noStart, "planner")).toBe("idle");
    write(r, cutAt(new Date(recAt + 60_000)));
    fs.utimesSync(transcriptOf(r), tick, tick);
    expect(await agentInputState(noStart, "planner")).toBe("busy");
  });
});

describe("typeIntoAgent", () => {
  it("types the comment into its session, then Enter", async () => {
    const r = await rig();
    await started(r, ask + answer);
    r.made[0].emit("> ");
    const ok = await typeIntoAgent(
      resolveAgentsDeps(r.deps),
      "planner",
      "from: Pat (your person · verified by Hub session)\nshorter heading",
    );
    expect(ok).toBe(true);
    await settle();
    const sent = Buffer.concat(r.made[0].writes).toString();
    expect(sent).toContain("shorter heading");
    expect(sent.endsWith("\r")).toBe(true);
  }, 30_000);

  it("two at once into one agent: one after the other, never mixed", async () => {
    const r = await rig();
    await started(r, ask + answer);
    r.made[0].emit("> ");
    const d = resolveAgentsDeps(r.deps);
    const one = "A".repeat(4000);
    const two = "B".repeat(4000);
    const oks = await Promise.all([
      typeIntoAgent(d, "planner", one),
      typeIntoAgent(d, "planner", two),
    ]);
    expect(oks).toEqual([true, true]);
    await settle();
    const sent = Buffer.concat(r.made[0].writes)
      .toString()
      .replace(/[^AB\r]/g, "");
    expect(sent).toBe(`${one}\r${two}\r`);
  }, 60_000);

  it("no such agent: false", async () => {
    const r = await rig();
    expect(await typeIntoAgent(resolveAgentsDeps(r.deps), "nobody", "x")).toBe(
      false,
    );
  });
});

describe("a dialog waiting for the person: Den never types into it", () => {
  it("a permission dialog on screen: nothing typed, false", async () => {
    const r = await rig();
    await started(r, ask);
    r.made[0].emit(DIALOG);
    const before = r.made[0].writes.length;
    const ok = await typeIntoAgent(
      resolveAgentsDeps(r.deps),
      "planner",
      "Den is back on 0.4.74",
    );
    expect(ok).toBe(false);
    await settle();
    expect(r.made[0].writes.length).toBe(before);
  }, 30_000);

  it("its trust question on screen: nothing typed, false", async () => {
    const r = await rig();
    await started(r, null);
    r.made[0].emit(TRUST);
    const before = r.made[0].writes.length;
    expect(
      await typeIntoAgent(resolveAgentsDeps(r.deps), "planner", "hello"),
    ).toBe(false);
    await settle();
    expect(r.made[0].writes.length).toBe(before);
  }, 30_000);

  it("the dialog answered and gone: typed as before", async () => {
    const r = await rig();
    await started(r, ask + answer);
    r.made[0].emit(DIALOG);
    r.made[0].emit("\x1b[2J\x1b[H> ");
    expect(
      await typeIntoAgent(resolveAgentsDeps(r.deps), "planner", "hello"),
    ).toBe(true);
    await settle();
    expect(Buffer.concat(r.made[0].writes).toString()).toContain("hello");
  }, 30_000);

  it("a permission dialog on screen: busy, even when its turn reads ended or output is quiet", async () => {
    const r = await rig();
    await started(r, ask + answer);
    r.made[0].emit(DIALOG);
    await settle();
    const d = resolveAgentsDeps(r.deps);
    expect(await agentInputState(d, "planner")).toBe("busy");
    const q = await rig();
    await started(q, null);
    q.made[0].emit(DIALOG);
    await settle();
    expect(
      await agentInputState(
        resolveAgentsDeps(q.deps),
        "planner",
        new Set(),
        200,
      ),
    ).toBe("busy");
  }, 30_000);

  it("a message from the page or Hub with a dialog open: refused 409 dialog_open, nothing typed", async () => {
    const r = await rig();
    await started(r, ask);
    r.made[0].emit(DIALOG);
    await settle();
    const before = r.made[0].writes.length;
    const d = resolveAgentsDeps(r.deps);
    const rec = JSON.parse(
      fs.readFileSync(path.join(r.stateDir, "agents", "planner.json"), "utf-8"),
    );
    await expect(typeMessage(d, rec, "hello")).rejects.toMatchObject({
      status: 409,
      code: "dialog_open",
    });
    await settle();
    expect(r.made[0].writes.length).toBe(before);
  }, 30_000);

  it("a first instruction (no quiet wait) with a dialog open: not typed, and its caller hears why", async () => {
    const r = await rig();
    await started(r, null);
    r.made[0].emit(TRUST);
    await settle();
    const before = r.made[0].writes.length;
    const d = resolveAgentsDeps(r.deps);
    const sid = (record(r, "planner").session as { id: string }).id;
    let held = false;
    const rt = record(r, "planner").runtime as string;
    const sent = await sendFirstInstruction(d, sid, rt, "go", {
      quietMs: 0,
      maxMs: 0,
      onDialog: () => {
        held = true;
      },
    });
    expect([sent, held]).toEqual([false, true]);
    await settle();
    expect(r.made[0].writes.length).toBe(before);
  }, 30_000);

  const ENTER = /^[\r\n]+$/;
  const READY = "\x1b[2J\x1b[H> ";

  async function midType(
    onBody: string,
    run: (
      d: ReturnType<typeof resolveAgentsDeps>,
      sid: string,
      rt: string,
      flags: { dialog: number; notAtPrompt: number },
      r: Rig,
    ) => Promise<unknown>,
  ) {
    const r = await rig();
    await started(r, null);
    const d = resolveAgentsDeps(r.deps);
    const sid = (record(r, "planner").session as { id: string }).id;
    const rt = record(r, "planner").runtime as string;
    r.made[0].emit(READY);
    await settle();
    const pty = r.made[0];
    const write = pty.write.bind(pty);
    let fired = false;
    pty.write = (b: Buffer) => {
      write(b);
      if (!fired && b.toString().includes("go-mid-type")) {
        fired = true;
        pty.emit(onBody);
      }
    };
    const flags = { dialog: 0, notAtPrompt: 0 };
    const out = await run(d, sid, rt, flags, r);
    await settle();
    const wrote = () => pty.writes.map((w) => w.toString());
    return { r, pty, d, sid, rt, flags, out, wrote };
  }

  const first = (
    d: ReturnType<typeof resolveAgentsDeps>,
    sid: string,
    rt: string,
    flags: { dialog: number; notAtPrompt: number },
  ) =>
    sendFirstInstruction(d, sid, rt, "go-mid-type", {
      quietMs: 0,
      maxMs: 0,
      onDialog: () => void flags.dialog++,
      onNotAtPrompt: () => void flags.notAtPrompt++,
    });

  it("a known dialog opens while the text is typed: Enter is not sent", async () => {
    const t = await midType(DIALOG, first);
    expect([t.out, t.flags]).toEqual([false, { dialog: 1, notAtPrompt: 0 }]);
    expect(t.wrote().filter((w) => ENTER.test(w))).toEqual([]);
  }, 30_000);

  it("the screen turns into something neither the prompt nor a known dialog: Enter is not sent", async () => {
    const t = await midType("\x1b[2J\x1b[HLoading a new view", first);
    expect([t.out, t.flags]).toEqual([false, { dialog: 0, notAtPrompt: 1 }]);
    expect(t.wrote().filter((w) => ENTER.test(w))).toEqual([]);
  }, 30_000);

  it("the typed text is not on the screen when Enter would go: Enter is not sent", async () => {
    const t = await midType(READY, first);
    expect([t.out, t.flags]).toEqual([false, { dialog: 0, notAtPrompt: 1 }]);
    expect(t.wrote().filter((w) => ENTER.test(w))).toEqual([]);
  }, 30_000);

  it("an unknown dialog drawn below the typed text: Enter is not sent", async () => {
    const t = await midType(
      "\r\n\r\n  Allow access to the new thing?\r\n" +
        "  Press y to accept the change or n to refuse it now\r\n" +
        "  Network access and your files will be opened to it\r\n",
      first,
    );
    expect([t.out, t.flags]).toEqual([false, { dialog: 0, notAtPrompt: 1 }]);
    expect(t.wrote().filter((w) => ENTER.test(w))).toEqual([]);
  }, 30_000);

  it("a different message while the first is still in the box: nothing typed", async () => {
    const t = await midType(DIALOG, first);
    t.pty.emit(READY + "go-mid-type");
    await settle();
    const before = t.pty.writes.length;
    expect(
      await sendFirstInstruction(t.d, t.sid, t.rt, "another message", {
        quietMs: 0,
        maxMs: 0,
      }),
    ).toBe(false);
    await settle();
    expect(t.pty.writes.length).toBe(before);
  }, 30_000);

  it("a Hub delivery's retry (typeIntoAgent) after the dialog: one copy, one Enter", async () => {
    const t = await midType(DIALOG, (d) =>
      typeIntoAgent(d, "planner", "go-mid-type", { onDraft: "refuse" }),
    );
    t.pty.emit(READY + "go-mid-type");
    await settle();
    expect(
      await typeIntoAgent(t.d, "planner", "go-mid-type", { onDraft: "refuse" }),
    ).toBe(true);
    await settle();
    const w = t.wrote();
    expect(w.filter((x) => x.includes("go-mid-type"))).toHaveLength(1);
    expect(w.filter((x) => ENTER.test(x))).toHaveLength(1);
  }, 30_000);

  it("the dialog closes with the text still in the box: the retry sends one copy and one Enter", async () => {
    const t = await midType(DIALOG, first);
    t.pty.emit(READY + "go-mid-type");
    await settle();
    const flags = { dialog: 0, notAtPrompt: 0 };
    expect(await first(t.d, t.sid, t.rt, flags)).toBe(true);
    await settle();
    const w = t.wrote();
    expect(w.filter((x) => x.includes("go-mid-type"))).toHaveLength(1);
    expect(w.filter((x) => ENTER.test(x))).toHaveLength(1);
  }, 30_000);

  it("the dialog closes with the text gone: the retry types it again, once, then Enter", async () => {
    const t = await midType(DIALOG, first);
    t.pty.emit(READY);
    await settle();
    const flags = { dialog: 0, notAtPrompt: 0 };
    expect(await first(t.d, t.sid, t.rt, flags)).toBe(true);
    await settle();
    const w = t.wrote();
    expect(w.filter((x) => x.includes("go-mid-type"))).toHaveLength(2);
    expect(w.filter((x) => ENTER.test(x))).toHaveLength(1);
  }, 30_000);

  it("a Hub delivery (typeIntoAgent) with a dialog mid-type: kept (false), no Enter", async () => {
    const t = await midType(DIALOG, (d) =>
      typeIntoAgent(d, "planner", "go-mid-type", { onDraft: "refuse" }),
    );
    expect(t.out).toBe(false);
    expect(t.wrote().filter((w) => ENTER.test(w))).toEqual([]);
  }, 30_000);

  it("a message from the page (typeMessage) with a dialog mid-type: no Enter, the outbox keeps it", async () => {
    const t = await midType(DIALOG, async (d, _sid, _rt, _f, r) => {
      const rec = JSON.parse(
        fs.readFileSync(
          path.join(r.stateDir, "agents", "planner.json"),
          "utf-8",
        ),
      );
      return typeMessage(d, rec, "go-mid-type").then(
        () => null,
        (e) => e,
      );
    });
    expect(t.out).toMatchObject({ status: 409, code: "dialog_open" });
    expect(t.wrote().filter((w) => ENTER.test(w))).toEqual([]);
  }, 30_000);

  it("a first instruction through the start route, a dialog mid-type: no Enter", async () => {
    const r = await rig();
    const server = http.createServer((req, res) => {
      const p = new URL(req.url ?? "/", "http://localhost").pathname;
      void handleAgentRoutes(req, res, p, {
        agents: r.deps,
        firstInstruction: rawFirst(300, 4000),
      });
    });
    await new Promise<void>((res) => server.listen(0, "localhost", res));
    try {
      const port = (server.address() as AddressInfo).port;
      const res = await fetch(
        `http://localhost:${port}/api/workspaces/north/agents`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            persona: "planner",
            instruction: "go-mid-type",
          }),
        },
      );
      expect(res.status).toBeLessThan(300);
      const pty = r.made[0];
      const write = pty.write.bind(pty);
      let fired = false;
      pty.write = (b: Buffer) => {
        write(b);
        if (!fired && b.toString().includes("go-mid-type")) {
          fired = true;
          pty.emit(DIALOG);
        }
      };
      pty.emit(READY);
      await new Promise((done) => setTimeout(done, 1500));
      const wrote = pty.writes.map((w) => w.toString());
      expect(wrote.some((w) => w.includes("go-mid-type"))).toBe(true);
      expect(wrote.filter((w) => ENTER.test(w))).toEqual([]);
    } finally {
      server.close();
    }
  }, 30_000);
});

describe("issue 664: typed only at the agent's input prompt", () => {
  const idle = ask + answer;

  async function typedInto(screen: string | string[]): Promise<{
    typed: boolean;
    state: string;
  }> {
    const r = await rig();
    await started(r, idle);
    for (const s of Array.isArray(screen) ? screen : [screen])
      r.made[0].emit(s);
    await settle();
    const d = resolveAgentsDeps(r.deps);
    const state = await agentInputState(d, "planner", new Set(), 200);
    const before = r.made[0].writes.length;
    const ok = await typeIntoAgent(d, "planner", "a comment from Hub");
    await settle();
    const wrote = Buffer.concat(r.made[0].writes.slice(before)).toString();
    expect(ok).toBe(wrote.includes("a comment from Hub"));
    return { typed: ok, state };
  }

  it("(a) a dialog followed by more output: nothing typed", async () => {
    const more =
      "\r\n⏺ Reading the rest of the build log while it waits\r\n" +
      Array.from(
        { length: 20 },
        (_, i) =>
          `  ⎿ step ${i}: compiled module number ${i} of the bundle\r\n`,
      ).join("");
    expect(await typedInto([DIALOG, more])).toEqual({
      typed: false,
      state: "busy",
    });
  }, 30_000);

  it("(b) a dialog redrawn in place, with no clear: nothing typed", async () => {
    const ticks = Array.from(
      { length: 60 },
      (_, i) =>
        `\x1b[8A\x1b[2K\x1b[G✻ Waiting for your answer (${i}s elapsed)\x1b[8B\x1b[G`,
    ).join("");
    expect(
      await typedInto(["✻ Waiting for your answer (0s)\r\n", DIALOG, ticks]),
    ).toEqual({ typed: false, state: "busy" });
  }, 30_000);

  it("(c) a dialog in a form Den doesn't know: nothing typed", async () => {
    const odd =
      "Run this tool?\r\n\r\n  deploy --all\r\n\r\n" +
      "❯ 1. Allow once\r\n  2. Allow always\r\n  3. Deny\r\n";
    expect(await typedInto(odd)).toEqual({ typed: false, state: "busy" });
  }, 30_000);

  it("(d) a whole screen drawn as Claude Code draws its dialog: nothing typed", async () => {
    const frame =
      "\x1b[2J\x1b[H\x1b[?25l" +
      "\x1b[1m⏺\x1b[22m Bash(npm run build)\r\n" +
      "\x1b[38;5;174m╭──────────────────────────────────────────────╮\x1b[39m\r\n" +
      "\x1b[38;5;174m│\x1b[39m \x1b[1mBash command\x1b[22m \x1b[2m(0s)\x1b[22m                     \x1b[38;5;174m│\x1b[39m\r\n" +
      "\x1b[38;5;174m│\x1b[39m                                              \x1b[38;5;174m│\x1b[39m\r\n" +
      "\x1b[38;5;174m│\x1b[39m   npm run build                              \x1b[38;5;174m│\x1b[39m\r\n" +
      "\x1b[38;5;174m│\x1b[39m   \x1b[2mBuild the bundle\x1b[22m                         \x1b[38;5;174m│\x1b[39m\r\n" +
      "\x1b[38;5;174m│\x1b[39m                                              \x1b[38;5;174m│\x1b[39m\r\n" +
      "\x1b[38;5;174m│\x1b[39m Do you want to proceed?                      \x1b[38;5;174m│\x1b[39m\r\n" +
      "\x1b[38;5;174m│\x1b[39m \x1b[36m❯\x1b[39m \x1b[36m1. Yes\x1b[39m                                     \x1b[38;5;174m│\x1b[39m\r\n" +
      "\x1b[38;5;174m│\x1b[39m   2. Yes, and don't ask again for npm run build \x1b[38;5;174m│\x1b[39m\r\n" +
      "\x1b[38;5;174m│\x1b[39m   3. No, and tell Claude what to do differently (\x1b[1mesc\x1b[22m) \x1b[38;5;174m│\x1b[39m\r\n" +
      "\x1b[38;5;174m╰──────────────────────────────────────────────╯\x1b[39m\r\n";
    const timer = Array.from(
      { length: 300 },
      (_, i) => `\x1b[3;16H\x1b[2m(${Math.floor(i / 60)}m ${i % 60}s)\x1b[22m`,
    ).join("");
    expect(await typedInto([frame, timer])).toEqual({
      typed: false,
      state: "busy",
    });
  }, 30_000);

  const captured = (name: string) =>
    fs
      .readFileSync(
        path.join(
          __dirname,
          "../../fixtures/claude-code-screens",
          `${name}.raw`,
        ),
        "utf-8",
      )
      .replace(/\r?\n/g, "\r\n");

  it("(d) captured: Claude Code's dialog for a tool, and its redraw: nothing typed", async () => {
    expect(await typedInto(captured("3-tool-dialog"))).toEqual({
      typed: false,
      state: "busy",
    });
    expect(
      await typedInto([
        captured("3-tool-dialog"),
        captured("3b-tool-dialog-redraw"),
      ]),
    ).toEqual({ typed: false, state: "busy" });
  }, 60_000);

  it("captured: its folder-trust question (No first or Yes selected): nothing typed", async () => {
    for (const name of ["1-trust", "1b-trust-yes-selected"])
      expect(await typedInto(captured(name))).toEqual({
        typed: false,
        state: "busy",
      });
  }, 60_000);

  it("captured: at its input prompt (at start, after a turn, after a dialog's Esc): typed at once", async () => {
    for (const name of [
      "2-input-prompt",
      "2b-input-prompt-after-turn",
      "4-after-no",
    ])
      expect(await typedInto(captured(name))).toEqual({
        typed: true,
        state: "idle",
      });
  }, 90_000);

  it("at its input prompt (Claude Code's box and footer): typed at once, as today", async () => {
    const box =
      "\x1b[2J\x1b[H⏺ Done: the build passes.\r\n\r\n" +
      "\x1b[2m────────────────────────────────────────\x1b[22m\r\n" +
      "> \r\n" +
      "\x1b[2m────────────────────────────────────────\x1b[22m\r\n" +
      "  \x1b[2m? for shortcuts\x1b[22m                ⏵⏵ accept edits on (shift+tab to cycle)\r\n";
    expect(await typedInto(box)).toEqual({ typed: true, state: "idle" });
    const old =
      "\x1b[2J\x1b[H╭──────────────────────────────╮\r\n" +
      '│ > Try "fix the lint errors"  │\r\n' +
      "╰──────────────────────────────╯\r\n" +
      "  ? for shortcuts\r\n";
    expect(await typedInto(old)).toEqual({ typed: true, state: "idle" });
  }, 60_000);
});

describe("issue 664: each runtime's input check", () => {
  const RUNTIMES: Record<
    string,
    { prompt: "declared" | "today"; ready: string }
  > = {
    "den-claude": { prompt: "declared", ready: "\x1b[2J\x1b[H> " },
    codex: { prompt: "today", ready: "\x1b[2J\x1b[Hready" },
    gemini: { prompt: "today", ready: "\x1b[2J\x1b[Hready" },
    grok: { prompt: "today", ready: "\x1b[2J\x1b[Hready" },
    antigravity: { prompt: "today", ready: "\x1b[2J\x1b[Hready" },
    generic: { prompt: "today", ready: "\x1b[2J\x1b[Hready" },
  };

  it("every registered runtime is in this table", () => {
    expect(runtimeIds().sort()).toEqual(Object.keys(RUNTIMES).sort());
    for (const [id, want] of Object.entries(RUNTIMES))
      expect([id, getRuntime(id)?.inputPrompt ? "declared" : "today"]).toEqual([
        id,
        want.prompt,
      ]);
  });

  for (const [id, want] of Object.entries(RUNTIMES))
    it(`${id}: a fresh agent's first instruction is typed; with a dialog on screen it is not`, async () => {
      const r = await rig();
      await started(r, null);
      const d = resolveAgentsDeps(r.deps);
      const sid = (record(r, "planner").session as { id: string }).id;
      r.made[0].emit(want.ready);
      await settle();
      expect(
        await sendFirstInstruction(d, sid, id, "go", { quietMs: 0, maxMs: 0 }),
      ).toBe(true);
      await settle();
      expect(Buffer.concat(r.made[0].writes).toString()).toContain("go");
      r.made[0].emit("\r\nRun this tool?\r\n❯ 1. Allow once\r\n  2. Deny\r\n");
      await settle();
      const before = r.made[0].writes.length;
      let held = false;
      expect(
        await sendFirstInstruction(d, sid, id, "again", {
          quietMs: 0,
          maxMs: 0,
          onDialog: () => {
            held = true;
          },
        }),
      ).toBe(false);
      expect(held).toBe(true);
      expect(r.made[0].writes.length).toBe(before);
      if (want.prompt === "declared") {
        r.made[0].emit("\x1b[2J\x1b[Hstill working on it");
        await settle();
        expect(
          await sendFirstInstruction(d, sid, id, "later", {
            quietMs: 0,
            maxMs: 0,
          }),
        ).toBe(false);
      }
    }, 30_000);
});

describe("each runtime sends Enter once its typed text is on the screen", () => {
  const LONG =
    "from: Pat (your person)\n" +
    "Please read the plan and answer each point.\n".repeat(20) +
    "> a quoted line\nthat is the end of it";

  for (const id of runtimeIds())
    for (const paste of [false, true])
      it(`${id}, ${paste ? "bracketed paste" : "soft newlines"}`, async () => {
        const r = await rig();
        await started(r, null);
        const d = resolveAgentsDeps(r.deps);
        const sid = (record(r, "planner").session as { id: string }).id;
        const ready = getRuntime(id)?.inputPrompt
          ? "\x1b[2J\x1b[H> "
          : "\x1b[2J\x1b[Hready";
        r.made[0].emit((paste ? "\x1b[?2004h" : "") + ready);
        await settle();
        expect(
          await sendFirstInstruction(d, sid, id, LONG, {
            quietMs: 0,
            maxMs: 0,
          }),
        ).toBe(true);
        await settle();
        const wrote = r.made[0].writes.map((w) => w.toString());
        expect(wrote.filter((w) => w === "\r")).toHaveLength(1);
      }, 30_000);
});
