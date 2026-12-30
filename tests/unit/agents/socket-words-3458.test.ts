import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  agentInputState,
  busyReasonOf,
  resolveAgentsDeps,
} from "../../../src/agents/agent-ops.js";
import {
  embedDelivery,
  SeenDeliveries,
} from "../../../src/hub-link/hub-delivery.js";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop.js";
import * as ops from "../../../src/agents/agent-ops.js";
import { heldItemsFor } from "../../../src/hub-link/hub-delivery-service.js";
import { statesFor } from "../../../src/hub-link/hub-delivery-service.js";
import { deliveryState } from "../../../src/outbox/reach.js";
import { typeIntoAgent } from "../../../src/outbox/send.js";
import { sharedOutbox } from "../../../src/outbox/shared.js";
import {
  clearDraft,
  draftPending,
  noteInput,
} from "../../../src/shared/agents/draft-input.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);
const line = (o: unknown) => `${JSON.stringify(o)}\n`;
const entry = (type: string, message: object) =>
  line({ type, timestamp: new Date().toISOString(), message });
const ask = () => entry("user", { role: "user", content: "plan the release" });
const answer = () =>
  entry("assistant", {
    role: "assistant",
    stop_reason: "end_turn",
    content: [],
  });
const done = () => ask() + answer();

const MARK = "watch-3458-run";
const NOTICE = `Den GitHub watch: ${MARK}`;

async function started(r: Rig, transcript: () => string): Promise<string> {
  const claude = path.join(r.dir, "claude-config");
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: claude };
  expect(await agents(r, "start", "-w", "north", "--persona", "planner")).toBe(
    0,
  );
  await settle();
  const rec = JSON.parse(
    fs.readFileSync(path.join(r.stateDir, "agents", "planner.json"), "utf-8"),
  ) as { resumeToken: string };
  const dir = path.join(claude, "projects", "-work");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${rec.resumeToken}.jsonl`);
  fs.writeFileSync(file, transcript());
  return file;
}

const BOX = (words: string) =>
  `\x1b[2J\x1b[H──────────\r\n❯ ${words}\r\n──────────\r\n  ? for shortcuts\r\n`;
const WORDS = BOX("run the tests");
const DIALOG =
  "\x1b[2J\x1b[HDo you want to proceed?\r\n❯ 1. Yes\r\n  2. No\r\n";

const real = Date.now.bind(Date);
let skew = 0;
let got: string[] = [];
let tmp = "";
let server: net.Server | null = null;
let queuesIn: string | null = null;
const waitingOn = new Set<string>();
const was = {
  cfg: process.env.CLAUDE_CONFIG_DIR,
  route: process.env.DEN_OUTBOX_SOCKET_ROUTE,
};
const put = (k: string, v: string | undefined) => {
  if (v === undefined) delete process.env[k];
  else process.env[k] = v;
};

beforeEach(() => {
  skew = 0;
  got = [];
  queuesIn = null;
  waitingOn.clear();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "s3458-"));
  delete process.env.DEN_OUTBOX_SOCKET_ROUTE;
  jest.spyOn(Date, "now").mockImplementation(() => real() + skew);
});
afterEach(async () => {
  jest.restoreAllMocks();
  await refuse();
  await cleanupRigs();
  put("CLAUDE_CONFIG_DIR", was.cfg);
  put("DEN_OUTBOX_SOCKET_ROUTE", was.route);
  fs.rmSync(tmp, { recursive: true, force: true });
});

const sock = () => path.join(tmp, "s.sock");

async function listen(): Promise<void> {
  server = net.createServer((c) => {
    c.on("data", (b) => {
      got.push(b.toString());
      for (const sent of b.toString().split("\n").filter(Boolean)) {
        const m = JSON.parse(sent) as { message?: { content: string } };
        if (queuesIn && m.message)
          fs.appendFileSync(
            queuesIn,
            line({
              type: "queue-operation",
              operation: "enqueue",
              timestamp: new Date().toISOString(),
              content: m.message.content,
            }),
          );
      }
    });
    c.on("error", () => undefined);
  });
  await new Promise<void>((r) => server!.listen(sock(), r));
}

async function refuse(): Promise<void> {
  if (!server) return;
  await new Promise<void>((r) => server!.close(() => r()));
  server = null;
  fs.rmSync(sock(), { force: true });
}

async function idleAgent(screen: string, transcript = done) {
  const r = await rig();
  const file = await started(r, transcript);
  const claude = String(r.deps.env!.CLAUDE_CONFIG_DIR);
  process.env.CLAUDE_CONFIG_DIR = claude;
  const sessions = path.join(claude, "sessions");
  fs.mkdirSync(sessions, { recursive: true });
  fs.writeFileSync(
    path.join(sessions, "4343.json"),
    JSON.stringify({
      pid: 4343,
      sessionId: path.basename(file, ".jsonl"),
      messagingSocketPath: sock(),
    }),
  );
  fs.writeFileSync(path.join(sessions, "4343.x.key"), "k".repeat(64));
  await listen();
  r.made[0].emit(screen);
  const d = resolveAgentsDeps(r.deps);
  const sid = JSON.parse(
    fs.readFileSync(path.join(r.stateDir, "agents", "planner.json"), "utf-8"),
  ).session.id as string;
  const outcomes: string[] = [];
  const start = () => new DeliveryLoop({
    hub: {
      stream: () => {
        throw Object.assign(new Error("no Hub"), { kind: "refused" });
      },
      list: async () => [],
      ack: async () => undefined,
    },
    agents: {
      ...statesFor(d, () => waitingOn),
      type: (id, text) => typeIntoAgent(d, id, text),
    },
    journal: (e) => outcomes.push(e.outcome),
    owner: () => null,
    seen: new SeenDeliveries(path.join(r.dir, "seen.json")),
  });
  let loop = start();
  const restart = () => (loop = start());
  const send = (id: string, text: string) =>
    loop.takeLocal(
      embedDelivery({
        id,
        agent: "planner",
        project: "north",
        origin: "Den GitHub watch",
        text,
        at: Date.now(),
      }),
    );
  const pumps = async (n: number, stepMs = 50_000) => {
    for (let i = 0; i < n; i++) {
      skew += stepMs;
      await loop.pump();
    }
  };
  const run = async () => {
    await send("github-watch-3458", NOTICE);
    await pumps(6);
  };
  const ended = () => outcomes.filter((o) => o === "done" || o === "no-answer");
  const written = () => Buffer.concat(r.made[0].writes).toString();
  const copies = () => got.join("").split(MARK).length - 1;
  const overSocket = () => got.join("").includes(MARK);
  return {
    ...{ r, d, sid, run, written, overSocket, copies, file },
    ...{ send, pumps, ended, restart },
  };
}

describe("issue 3458: words in the box don't hold a notice sent over the socket", () => {
  it("is delivered over the socket, and nothing is typed", async () => {
    const t = await idleAgent(WORDS);
    await t.run();
    expect([t.overSocket(), t.written()]).toEqual([true, ""]);
  });

  it("delivers a held-item notice over the socket too", async () => {
    const t = await idleAgent(WORDS);
    const held = heldItemsFor(ops, t.d, {
      waiting: () => new Set(),
      log: () => undefined,
    } as unknown as Parameters<typeof heldItemsFor>[2]);
    held.take([
      {
        id: "held-3458",
        agent: "planner",
        project: "north",
        hub_project: "North",
        kind: "area.create",
        summary: "An area",
        asked_by: "pat",
        created_at: new Date().toISOString(),
        url: "https://hub.example.test/acme/held/held-3458",
      },
    ]);
    await held.pump();
    expect([got.join("").includes("held-3458"), t.written()]).toEqual([
      true,
      "",
    ]);
  });

  it("holds when the session has no socket file", async () => {
    const t = await idleAgent(WORDS);
    fs.rmSync(path.join(process.env.CLAUDE_CONFIG_DIR!, "sessions"), {
      recursive: true,
    });
    expect(await deliveryState(t.d, "planner", new Set())).toBe("busy");
    expect(busyReasonOf("planner")).toBe("not_at_prompt");
  });

  it("looks in the config folder the agent was launched with", async () => {
    const t = await idleAgent(WORDS);
    process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "elsewhere");
    expect(await deliveryState(t.d, "planner", new Set())).toBe("idle");
  });

  it("callers that type still find the agent busy", async () => {
    const t = await idleAgent(WORDS);
    expect(await agentInputState(t.d, "planner")).toBe("busy");
    expect(busyReasonOf("planner")).toBe("not_at_prompt");
  });

  it("types nothing when the socket refuses, and delivers over it later", async () => {
    const t = await idleAgent(WORDS);
    await refuse();
    await t.run();
    expect([t.overSocket(), t.written()]).toEqual([false, ""]);
    await listen();
    for (let i = 0; i < 4 && !t.overSocket(); i++) {
      skew += 10 * 60_000;
      await sharedOutbox(t.d).tick("planner");
    }
    expect([t.overSocket(), t.written()]).toEqual([true, ""]);
  });

  it.each([
    ["words Den saw the person type", done, true],
    ["a running turn", ask, false],
  ])(
    "holds %s when the socket does not connect",
    async (_name, transcript, typedByPerson) => {
      const t = await idleAgent(WORDS, transcript);
      if (typedByPerson) noteInput(t.sid, Buffer.from("half a thought"));
      await refuse();
      await t.run();
      expect(await deliveryState(t.d, "planner", new Set())).toBe("busy");
      expect(sharedOutbox(t.d).status("planner")).toEqual([]);
      expect(t.written()).toBe("");
      await listen();
      await t.pumps(2);
      expect([t.copies(), t.written()]).toEqual([1, ""]);
      clearDraft(t.sid);
    },
  );

  it("holds with the socket route off", async () => {
    const t = await idleAgent(WORDS);
    process.env.DEN_OUTBOX_SOCKET_ROUTE = "off";
    await t.run();
    expect([t.overSocket(), t.written()]).toEqual([false, ""]);
  });

  it("delivers once during a running turn, and nothing is typed", async () => {
    const t = await idleAgent(WORDS, ask);
    await t.run();
    expect([t.copies(), t.written()]).toEqual([1, ""]);
  });

  it("says nothing is over while the turn runs, past 2 and 30 minutes", async () => {
    const t = await idleAgent(WORDS, ask);
    await t.run();
    await t.pumps(2, 60_000);
    expect(t.ended()).toEqual([]);
    fs.appendFileSync(t.file, answer());
    await t.pumps(2);
    expect(t.ended()).toEqual(["done"]);
  });

  it("gives the 30 minute no-answer notice on a turn that runs that long", async () => {
    const t = await idleAgent(WORDS, ask);
    await t.run();
    await t.pumps(2, 20 * 60_000);
    expect(t.ended()).toEqual(["no-answer"]);
  });

  it("gives a second message its own 30 minutes", async () => {
    const t = await idleAgent(WORDS, ask);
    queuesIn = t.file;
    await t.run();
    await t.pumps(1, 24 * 60_000);
    await t.send("github-watch-3458-second", "Den GitHub watch: second-3458");
    await t.pumps(1, 1000);
    expect(got.join("")).toContain("second-3458");
    await t.pumps(1, 2 * 60_000);
    expect(t.ended()).toEqual(["no-answer"]);
    await t.pumps(1, 29 * 60_000);
    expect(t.ended()).toEqual(["no-answer", "no-answer"]);
  });

  it("keeps each message's 30 minutes across a Den restart", async () => {
    const t = await idleAgent(WORDS, ask);
    queuesIn = t.file;
    await t.run();
    await t.pumps(1, 24 * 60_000);
    await t.send("github-watch-3458-second", "Den GitHub watch: second-3458");
    await t.pumps(1, 1000);
    t.restart();
    await t.pumps(1, 2 * 60_000);
    expect(t.ended()).toEqual(["no-answer"]);
  });

  it("hands a second message over during the same turn", async () => {
    const t = await idleAgent(WORDS, ask);
    queuesIn = t.file;
    await t.run();
    await t.send("github-watch-3458-second", "Den GitHub watch: second-3458");
    await t.pumps(1, 1000);
    expect(got.join("")).toContain("second-3458");
    expect(t.ended()).toEqual([]);
    fs.appendFileSync(t.file, answer());
    await t.pumps(2);
    expect(t.ended()).toEqual(["done", "done"]);
  });

  it.each([
    ["a permission dialog", DIALOG, done],
  ])("still holds for %s", async (_name, screen, transcript) => {
    const t = await idleAgent(screen, transcript);
    await t.run();
    expect([t.overSocket(), t.written()]).toEqual([false, ""]);
  });

  it("delivers once past words Den saw the person type, which stay", async () => {
    const t = await idleAgent(WORDS);
    noteInput(t.sid, Buffer.from("half a thought"));
    await t.run();
    expect([t.copies(), t.written(), draftPending(t.sid)]).toEqual([1, "", true]);
    clearDraft(t.sid);
  });

  it("says done, not no answer, with a person's words left in the box", async () => {
    const t = await idleAgent(WORDS, ask);
    noteInput(t.sid, Buffer.from("half a thought"));
    await t.run();
    fs.appendFileSync(t.file, answer());
    await t.pumps(2, 20 * 60_000);
    expect(t.ended()).toEqual(["done"]);
    clearDraft(t.sid);
  });

  it("says done when the turn can't be read and words are in the box", async () => {
    const t = await idleAgent(WORDS);
    fs.rmSync(t.file);
    fs.mkdirSync(t.file);
    await t.run();
    await t.pumps(2, 20 * 60_000);
    expect(t.ended()).toEqual(["done"]);
  }, 90_000);

  it("holds for an agent that is waiting on its person", async () => {
    const t = await idleAgent(WORDS);
    waitingOn.add("planner");
    await t.run();
    expect([t.copies(), t.written()]).toEqual([0, ""]);
  });

  it("delivers once when the turn can't be read", async () => {
    const t = await idleAgent(WORDS);
    fs.rmSync(t.file);
    fs.mkdirSync(t.file);
    await t.run();
    expect([t.copies(), t.written()]).toEqual([1, ""]);
  }, 90_000);
});
