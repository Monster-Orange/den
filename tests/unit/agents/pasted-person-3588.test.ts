import { afterEach, describe, expect, it } from "@jest/globals";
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
const SECOND = notice("gw-2222");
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
  };
  const unread: string[] = [];
  const submitted: string[] = [];
  const draw = () => {
    const more = s.box.split("\n").length - 1;
    const shown =
      s.box.length > 200 ? `[Pasted text #1 +${more} lines]` : s.box;
    const lines = shown.match(new RegExp(`.{1,${WIDTH}}`, "g")) ?? [""];
    pty.emit(
      `\x1b[?2004h\x1b[2J\x1b[H⏺ working ${s.frame++}\r\n${"─".repeat(40)}\r\n❯ ${lines.join("\r\n  ")}\r\n${"─".repeat(40)}`,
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
    host,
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

const untouched = (t: Awaited<ReturnType<typeof claude>>) => ({
  sent: t.submitted,
  erases: t.s.erases,
  kept: t.s.box === PASTE,
});
const KEPT = { sent: [], erases: 0, kept: true };

describe("issue 3588: a person's pasted text is neither cleared nor sent", () => {
  it.each([
    ["sees", true],
    ["misses", false],
  ])(
    "a person pastes several lines, Den's draft check %s it, then a message arrives",
    async (_how, seen) => {
      const t = await claude();
      await t.personPastes(seen);
      t.catchUp();
      expect(await t.refuse(FIRST)).toBe(false);
      t.done();
      expect(untouched(t)).toEqual(KEPT);
    },
    60_000,
  );

  async function denPasteLost(msg: string) {
    const t = await claude();
    t.s.stalled = true;
    expect(await t.send(msg)).toBe(false);
    t.loseDensBytes();
    await t.personPastes(false);
    t.catchUp();
    return t;
  }

  describe.each([
    ["a one-line message", FIRST],
    ["a message with as many lines as the paste", MANY],
  ])("Den's own paste of %s never appeared", (_what, msg) => {
    it.each([
      ["the next message", SECOND, false],
      ["the same message tried again", msg, false],
      ["the same message after a Den restart", msg, true],
    ])(
      "%s leaves the person's paste",
      async (_how, next, restart) => {
        const t = await denPasteLost(msg);
        if (restart) t.restart();
        for (let i = 0; i < 3; i++) await t.send(next);
        t.done();
        expect(untouched(t)).toEqual(KEPT);
      },
      90_000,
    );

    it("taking the message back leaves the person's paste", async () => {
      const t = await denPasteLost(msg);
      await t.takeBack(msg);
      t.done();
      expect(untouched(t)).toEqual(KEPT);
    }, 60_000);
  });
});

describe("issue 3588: Den still knows its own folded paste", () => {
  async function sentOnceWithin60s(t: Awaited<ReturnType<typeof claude>>) {
    const from = Date.now();
    for (let i = 0; i < 3 && !t.submitted.length; i++) await t.send(MANY);
    t.done();
    expect([t.submitted, t.s.erases]).toEqual([[MANY], 0]);
    expect(Date.now() - from).toBeLessThan(60_000);
  }

  it("a Den restart after it saw its paste: sent exactly once", async () => {
    const t = await claude();
    t.s.ignoreEnter = 1;
    expect(await t.send(MANY)).toBe(false);
    t.restart();
    await sentOnceWithin60s(t);
  }, 90_000);

  it("a Den restart before it saw its paste, nothing typed since: sent exactly once", async () => {
    const t = await claude();
    t.s.stalled = true;
    expect(await t.send(MANY)).toBe(false);
    t.restart();
    t.catchUp();
    await sentOnceWithin60s(t);
  }, 90_000);

  it("Den stops after its record and before its keys: the message arrives once", async () => {
    const t = await claude();
    t.keep({ text: MANY, at: Date.now(), footer: 0, sending: true });
    t.restart();
    await sentOnceWithin60s(t);
  }, 90_000);

  it("Den stops after its keys and before the stamp: the paste waits and is not typed again", async () => {
    const t = await claude();
    t.s.stalled = true;
    expect(await t.send(MANY)).toBe(false);
    const { wroteAt: _lost, ...left } = t.record();
    t.keep({ ...left, sending: true });
    t.restart();
    t.catchUp();
    for (let i = 0; i < 3; i++) await t.send(MANY);
    t.done();
    expect([t.submitted, t.s.erases, t.s.box === MANY]).toEqual([[], 0, true]);
  }, 90_000);

  it("the host answers a write with that write's own stamp, not a later one", async () => {
    const t = await claude();
    const first = await t.host.write(sid, Buffer.from("a"));
    await new Promise((r) => setTimeout(r, 20));
    const second = await t.host.write(sid, Buffer.from("b"));
    const now = (await t.host.list()).find((x) => x.ref.id === sid)!.inputAt;
    t.done();
    expect([typeof first, first === second, second === now]).toEqual([
      "string",
      false,
      true,
    ]);
  }, 60_000);
});

describe("issue 3588: no bell while a person's words hold a message", () => {
  const MIN = 60_000;

  it("stays quiet for ten minutes of idle, then not", async () => {
    const t = await claude();
    await t.personPastes(false);
    t.catchUp();
    expect(await t.state()).toBe("busy");
    t.done();
    const now = Date.now();
    expect(bellHeldForWords("planner", now + 9 * MIN)).toBe(true);
    expect(bellHeldForWords("planner", now + 11 * MIN)).toBe(false);
  }, 60_000);

  it("is not held once the box is empty", async () => {
    const t = await claude();
    await t.personPastes(false);
    t.catchUp();
    await t.state();
    await t.empty();
    await t.state();
    t.done();
    expect(bellHeldForWords("planner", Date.now())).toBe(false);
  }, 60_000);
});
