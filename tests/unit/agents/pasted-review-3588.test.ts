import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  agentInputState,
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import { takeBackUnsent } from "../../../src/agents/input-cli.js";
import {
  keepTyped,
  recallTyped,
  unsent,
  type Unsent,
} from "../../../src/agents/typed-box-cli.js";
import {
  clearDraft,
  noteInput,
} from "../../../src/shared/agents/draft-input.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import "../../../src/shared/agents/runtimes.js";
import { bellHeldForWords } from "../../../src/agents/busy-reason.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

let sid = "";
afterEach(async () => {
  clearDraft(sid);
  unsent.clear();
  await cleanupRigs();
});
const WIDTH = 60;
const notice = (id: string) =>
  `Den: GitHub watch ${id} finished: acme/app pull request 7 (head abc1234): 3 passed, 0 failed. ${`${id} passed. `.repeat(12)}`;
const FIRST = notice("gw-1111");
const PASTE = Array.from(
  { length: 12 },
  (_, i) => `step ${i + 1}: a line a person is still working on`,
).join("\n");
const MANY = Array.from(
  { length: 12 },
  (_, i) => `Den notice line ${i + 1} of a message with several lines`,
).join("\n");
const bracketed = (s: string) => `\x1b[200~${s}\x1b[201~`;

async function claude() {
  const r = await rig();
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  await settle();
  const d = resolveAgentsDeps(r.deps);
  const rec = readRecord(r.stateDir, "planner")!;
  sid = rec.session.id;
  const pty = r.made[0];
  const s = {
    box: "",
    stalled: false,
    ignoreEnter: 0,
    frame: 0,
    erases: 0,
    folded: "",
  };
  const unread: string[] = [];
  const submitted: string[] = [];
  const draw = () => {
    const own = s.folded && s.box.startsWith(s.folded) ? s.folded : s.box;
    const fold = `[Pasted text #1 +${own.split("\n").length - 1} lines]`;
    const shown =
      own.length > 200 ? `${fold}${s.box.slice(own.length)}` : s.box;
    const lines = shown.match(new RegExp(`.{1,${WIDTH}}`, "g")) ?? [""];
    pty.emit(
      `\x1b[?2004h\x1b[2J\x1b[H${submitted.map((x) => `❯ ${x.replace(/\n/g, "\r\n  ")}\r\n\r\n⏺ ${"I read this and there is nothing more to do. ".repeat(6)}\r\n\r\n`).join("")}⏺ working ${s.frame++}\r\n${"─".repeat(40)}\r\n❯ ${lines.join("\r\n  ")}\r\n${"─".repeat(40)}`,
    );
  };
  const read = () => {
    for (const k of unread.splice(0)) {
      if (k === "\x15") {
        s.erases++;
        s.box = s.box = "";
      } else if (k === "\r") {
        if (s.ignoreEnter > 0) s.ignoreEnter--;
        else if (s.box) {
          submitted.push(s.box);
          s.box = "";
        }
      } else
        s.box += k
          .replace("\x1b[200~", "")
          .replace("\x1b[201~", "")
          .replace(/\r\n?/g, "\n");
    }
    draw();
  };
  pty.write = (b: Buffer) => {
    unread.push(b.toString());
  };
  draw();
  await settle();
  const host = (await d.connectExisting())!;
  const spin = setInterval(() => !s.stalled && read(), 120);
  return {
    s,
    submitted,
    send: (t: string) => typeIntoAgent(d, "planner", t),
    refuse: (t: string) =>
      typeIntoAgent(d, "planner", t, { onDraft: "refuse" }),
    personPastes: async (seenByDraftCheck: boolean) => {
      const keys = Buffer.from(bracketed(PASTE));
      if (seenByDraftCheck) noteInput(sid, keys);
      host.write(sid, keys);
      await settle();
    },
    unread,
    personTypes: async (w: string) => {
      host.write(sid, Buffer.from(w));
      await settle();
    },
    host,
    record_queued: (prompt: string) => {
      const dir = path.join(process.env.CLAUDE_CONFIG_DIR!, "projects", "p");
      fs.mkdirSync(dir, { recursive: true });
      const line = {
        type: "attachment",
        timestamp: new Date().toISOString(),
        attachment: { type: "queued_command", prompt },
      };
      fs.appendFileSync(
        path.join(dir, `${rec.resumeToken}.jsonl`),
        `${JSON.stringify(line)}\n`,
      );
    },
    record_said: (content: string) => {
      const dir = path.join(process.env.CLAUDE_CONFIG_DIR!, "projects", "p");
      fs.mkdirSync(dir, { recursive: true });
      const line = {
        type: "user",
        timestamp: new Date().toISOString(),
        message: { role: "user", content },
      };
      fs.appendFileSync(
        path.join(dir, `${rec.resumeToken}.jsonl`),
        `${JSON.stringify(line)}\n`,
      );
    },
    state: () => agentInputState(d, "planner", new Set(), 0),
    empty: async () => {
      s.box = "";
      read();
      await settle();
    },
    restart: () => unsent.clear(),
    record: () => recallTyped(r.stateDir, sid)!,
    keep: (left: Unsent) => keepTyped(r.stateDir, sid, left),
    loseDensBytes: () => unread.splice(0),
    takeBack: (t: string) => takeBackUnsent(d, sid, rec.runtime, t),
    catchUp: () => {
      s.stalled = false;
      read();
    },
    done: () => {
      clearInterval(spin);
      host.close();
    },
  };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("issue 3588: review findings", () => {
  it.each([
    ["one-line", FIRST],
    ["same count", MANY],
  ])(
    "a first send of a %s message, its bytes lost: a person's paste during the look is not sent",
    async (_n, msg) => {
      const t = await claude();
      t.s.stalled = true;
      const sending = t.send(msg);
      for (let i = 0; i < 400 && !t.unread.length; i++) await wait(25);
      const wrote = t.unread.length;
      t.loseDensBytes();
      await t.personPastes(false);
      t.catchUp();
      const r = await sending;
      await wait(500);
      t.done();
      expect([r, t.submitted, t.s.box === PASTE, t.s.erases]).toEqual([
        false,
        [],
        true,
        0,
      ]);
      expect(wrote).toBeGreaterThan(0);
    },
    60_000,
  );

  it("words added behind Den's late message: Den does not deliver it again", async () => {
    const DEN = "Den: GitHub watch gw-1111 finished: 3 passed, 0 failed.";
    const WORDS =
      " please also look at the other branch first and then tell me what you think about the plan for tomorrow morning before you start on it";
    const t = await claude();
    t.s.stalled = true;
    expect(await t.send(DEN)).toBe(false);
    await t.personTypes(WORDS.slice(0, 120));
    t.catchUp();
    await t.send(DEN);
    await t.personTypes("\r");
    await wait(600);
    for (let i = 0; i < 2; i++) await t.send(DEN);
    await wait(500);
    t.done();
    expect(t.submitted.filter((x) => x.includes("gw-1111"))).toHaveLength(1);
  }, 90_000);

  it.each([
    ["one-line", FIRST],
    ["same count", MANY],
  ])(
    "the bell is held for a person's paste with Den's %s message lost",
    async (_n, msg) => {
      const t = await claude();
      t.s.stalled = true;
      await t.send(msg);
      t.loseDensBytes();
      await t.personPastes(false);
      t.catchUp();
      expect(await t.state()).toBe("busy");
      expect(await t.send(msg)).toBe(false);
      expect(await t.state()).toBe("busy");
      t.done();
      expect(bellHeldForWords("planner", Date.now() + 5 * 60_000)).toBe(true);
    },
    90_000,
  );
  const WORDS = " my own unsent words";
  const config = process.env.CLAUDE_CONFIG_DIR;
  const dirs: string[] = [];
  afterEach(() => {
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
    for (const d of dirs.splice(0))
      fs.rmSync(d, { recursive: true, force: true });
  });

  async function typedBehindDensPaste() {
    dirs.push(fs.mkdtempSync(path.join(os.tmpdir(), "c3588-")));
    process.env.CLAUDE_CONFIG_DIR = dirs[dirs.length - 1];
    const t = await claude();
    t.s.folded = MANY;
    t.s.stalled = true;
    expect(await t.send(MANY)).toBe(false);
    await t.personTypes(WORDS);
    t.restart();
    t.catchUp();
    for (let i = 0; i < 2; i++) expect(await t.send(MANY)).toBe(false);
    return t;
  }

  it("words behind Den's folded paste after a restart: no Enter, nothing changed, the bell waits", async () => {
    const t = await typedBehindDensPaste();
    expect(await t.state()).toBe("busy");
    t.done();
    expect([t.submitted, t.s.erases]).toEqual([[], 0]);
    expect(t.s.box).toBe(`${MANY}${WORDS}`);
    expect(bellHeldForWords("planner", Date.now() + 5 * 60_000)).toBe(true);
  }, 90_000);

  it("the person sends that box: Den's message is delivered, once, and not typed again", async () => {
    const t = await typedBehindDensPaste();
    await t.personTypes("\r");
    await wait(300);
    t.record_said(`${MANY}${WORDS}`);
    expect(await t.send(MANY)).toBe(true);
    await wait(300);
    t.done();
    expect(t.submitted).toEqual([`${MANY}${WORDS}`]);
    expect(t.s.box).toBe("");
  }, 90_000);

  it("the person clears that box: Den's message goes by itself, once", async () => {
    const t = await typedBehindDensPaste();
    await t.personTypes("\x15");
    await wait(300);
    for (let i = 0; i < 3 && !t.submitted.length; i++) await t.send(MANY);
    t.done();
    expect(t.submitted).toEqual([MANY]);
  }, 90_000);

  const SHORT = "Den: GitHub watch gw-1111 finished: 3 passed, 0 failed.";
  const LONG =
    " please also look at the other branch first and then tell me what you think about the plan for tomorrow morning before";
  const times = (t: { submitted: string[] }, m: string) =>
    t.submitted.filter((x) => x.includes(m)).length;

  async function behind(msg: string, words: string) {
    dirs.push(fs.mkdtempSync(path.join(os.tmpdir(), "c3588-")));
    process.env.CLAUDE_CONFIG_DIR = dirs[dirs.length - 1];
    const t = await claude();
    if (msg === MANY) t.s.folded = MANY;
    t.s.stalled = true;
    expect(await t.send(msg)).toBe(false);
    await t.personTypes(words);
    t.catchUp();
    expect(await t.send(msg)).toBe(false);
    return t;
  }

  it.each([
    ["short", SHORT, LONG],
    ["folded", MANY, WORDS],
  ])(
    "the person sends a %s box during Den's next try: delivered once",
    async (_n, msg, words) => {
      const t = await behind(msg, words);
      const trying = t.send(msg);
      await wait(300);
      await t.personTypes("\r");
      t.record_said(`${msg}${words}`);
      expect(await trying).toBe(true);
      await wait(600);
      t.done();
      expect(times(t, msg)).toBe(1);
    },
    90_000,
  );

  it.each([
    ["short", SHORT, LONG],
    ["folded", MANY, WORDS],
  ])(
    "the person's Enter on a %s box was queued mid-turn: delivered once",
    async (_n, msg, words) => {
      const t = await behind(msg, words);
      await t.personTypes("\r");
      await wait(300);
      t.record_queued(`${msg}${words}`);
      expect(await t.send(msg)).toBe(true);
      await wait(600);
      t.done();
      expect(times(t, msg)).toBe(1);
    },
    90_000,
  );

  it("a short message with long words behind it, sent by the person: delivered once", async () => {
    const t = await behind(SHORT, LONG);
    await t.personTypes("\r");
    await wait(300);
    t.record_said(`${SHORT}${LONG}`);
    expect(await t.send(SHORT)).toBe(true);
    await wait(600);
    t.done();
    expect(times(t, SHORT)).toBe(1);
  }, 90_000);

  it("a stop after the keys and before anything else is saved: sent exactly once", async () => {
    const t = await claude();
    t.s.stalled = true;
    expect(await t.send(MANY)).toBe(false);
    const { sent: _unsaved, ...left } = t.record();
    t.keep(left);
    t.restart();
    t.catchUp();
    for (let i = 0; i < 3 && !t.submitted.length; i++) await t.send(MANY);
    t.done();
    expect([t.submitted, t.s.erases]).toEqual([[MANY], 0]);
  }, 60_000);
});
