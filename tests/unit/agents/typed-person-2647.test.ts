import { afterEach, describe, expect, it } from "@jest/globals";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  agentInputState,
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import { takeBackUnsent } from "../../../src/agents/input-cli.js";
import { unsent } from "../../../src/agents/typed-box-cli.js";
import {
  clearDraft,
  noteInput,
} from "../../../src/shared/agents/draft-input.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import "../../../src/shared/agents/runtimes.js";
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
const PERSON = "please wait for me";

async function claude(
  o: { personAfterErase?: number; collapse?: boolean } = {},
) {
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
    typed: false,
  };
  const unread: string[] = [];
  const submitted: string[] = [];
  const draw = () => {
    const shown =
      o.collapse && s.box.length > 200 ? "[Pasted text #1 +3 lines]" : s.box;
    const lines = shown.match(new RegExp(`.{1,${WIDTH}}`, "g")) ?? [""];
    pty.emit(
      `\x1b[2J\x1b[H⏺ working ${s.frame++}\r\n${"─".repeat(40)}\r\n❯ ${lines.join("\r\n  ")}\r\n${"─".repeat(40)}`,
    );
  };
  const read = () => {
    for (const k of unread.splice(0)) {
      if (k === "\x15") {
        s.erases++;
        s.box = o.collapse
          ? ""
          : s.box.slice(0, -(s.box.length % WIDTH || WIDTH) || 0);
        if (o.personAfterErase === s.erases && !s.typed) {
          s.typed = true;
          noteInput(sid, Buffer.from(PERSON));
          s.box += PERSON;
        }
      } else if (k === "\r") {
        if (s.ignoreEnter > 0) s.ignoreEnter--;
        else if (s.box) {
          submitted.push(s.box);
          s.box = "";
        }
      } else s.box += k.replace("\x1b[200~", "").replace("\x1b[201~", "");
    }
    draw();
  };
  pty.write = (b: Buffer) => {
    unread.push(b.toString());
  };
  draw();
  await settle();
  const spin = setInterval(() => !s.stalled && read(), 120);
  return {
    s,
    submitted,
    state: () => agentInputState(d, "planner", new Set(), 0),
    send: (t: string) => typeIntoAgent(d, "planner", t),
    refuse: (t: string) =>
      typeIntoAgent(d, "planner", t, { onDraft: "refuse" }),
    personTypes: async (words: string) => {
      const host = (await d.connectExisting())!;
      unread.splice(0);
      host.write(sid, Buffer.from(words));
      await settle();
      host.close();
    },
    empty: () => {
      s.box = "";
      draw();
    },
    takeBack: (t: string) => takeBackUnsent(d, sid, rec.runtime, t),
    catchUp: () => {
      s.stalled = false;
      read();
    },
    done: () => clearInterval(spin),
    age: () => {
      for (const l of unsent.values()) l.at -= 11 * 60_000;
    },
  };
}

describe("a person's typing and Den's own leftovers (issue 2647)", () => {
  it("a person who starts typing while Den erases keeps their words", async () => {
    const t = await claude({ personAfterErase: 1 });
    t.s.stalled = true;
    expect(await t.send(FIRST)).toBe(false);
    t.catchUp();
    expect(await t.refuse(SECOND)).toBe(false);
    t.done();
    expect([t.s.typed, t.submitted]).toEqual([true, []]);
    expect(t.s.box).toContain(PERSON);
  }, 60_000);
  it("the same while Hand off takes its text back", async () => {
    const t = await claude({ personAfterErase: 1 });
    t.s.stalled = true;
    expect(await t.send(FIRST)).toBe(false);
    t.catchUp();
    await t.takeBack(FIRST);
    t.done();
    expect(t.s.typed).toBe(true);
    expect(t.s.box).toContain(PERSON);
  }, 60_000);
  it("Enter not taken, then a different notice: the box gets free", async () => {
    const t = await claude();
    t.s.ignoreEnter = 1;
    expect(await t.send(FIRST)).toBe(false);
    for (let i = 0; i < 3; i++) await t.send(SECOND);
    t.done();
    expect(t.submitted).toContain(SECOND);
  }, 90_000);
  it("Enter not taken and 11 minutes pass: the same notice still gets through", async () => {
    const t = await claude();
    t.s.ignoreEnter = 1;
    expect(await t.send(FIRST)).toBe(false);
    t.age();
    for (let i = 0; i < 3 && !t.submitted.length; i++) await t.send(FIRST);
    t.done();
    expect(t.submitted).toEqual([FIRST]);
  }, 90_000);
  it("as C2, then a different notice", async () => {
    const t = await claude();
    t.s.ignoreEnter = 1;
    expect(await t.send(FIRST)).toBe(false);
    t.age();
    for (let i = 0; i < 3 && !t.submitted.length; i++) await t.send(SECOND);
    t.done();
    expect(t.submitted).toEqual([SECOND]);
  }, 90_000);
  it("the box shows a collapsed paste of a person stays when Den's own never appeared, and the next notice arrives once the box empties (issue 3588)", async () => {
    const t = await claude({ collapse: true });
    t.s.stalled = true;
    expect(await t.send(FIRST)).toBe(false);
    await t.personTypes("x".repeat(240));
    t.catchUp();
    const held = t.s.box;
    expect(await t.send(SECOND)).toBe(false);
    expect([t.s.erases, t.submitted, t.s.box === held]).toEqual([0, [], true]);
    t.empty();
    for (let i = 0; i < 3 && !t.submitted.length; i++) await t.send(SECOND);
    t.done();
    expect(t.submitted).toEqual([SECOND]);
  }, 90_000);
});
