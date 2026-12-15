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
const PERSON = "please wait for me";

async function claude(
  o: {
    personAfterErase?: number;
    keysAfterErase?: number;
    dialogAfterErase?: number;
    collapse?: boolean;
  } = {},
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
    thaw: 0,
    more: 0,
    frozen: false,
    freezeOnEnter: false,
    box: "",
    stalled: false,
    ignoreEnter: 0,
    frame: 0,
    erases: 0,
    typed: false,
    dialog: false,
  };
  const unread: string[] = [];
  const submitted: string[] = [];
  const draw = () => {
    if (s.frozen) return;
    const shown =
      o.collapse && s.box.length > 200 ? "[Pasted text #1 +3 lines]" : s.box;
    const lines = shown.match(new RegExp(`.{1,${WIDTH}}`, "g")) ?? [""];
    const dialog = s.dialog
      ? "Do you want to proceed?\r\n❯ 1. Yes\r\n  2. No\r\n"
      : "";
    pty.emit(
      `\x1b[2J\x1b[H${dialog}${submitted.map((x) => `> ${x.match(new RegExp(`.{1,${WIDTH}}`, "g"))!.join("\r\n  ")}\r\n\r\n`).join("")}⏺ working ${s.frame++}${s.more ? "\r\nreading files and writing the answer now. ".repeat(s.more) : ""}\r\n${"─".repeat(40)}\r\n❯ ${lines.join("\r\n  ")}\r\n${"─".repeat(40)}`,
    );
  };
  const read = () => {
    for (const k of unread.splice(0)) {
      if (k === "\x15") {
        s.erases++;
        s.box = o.collapse
          ? ""
          : s.box.slice(0, -(s.box.length % WIDTH || WIDTH) || 0);
        if (o.keysAfterErase === s.erases) noteInput(sid, Buffer.from(PERSON));
        if (o.dialogAfterErase === s.erases) s.dialog = true;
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
          if (s.freezeOnEnter) {
            s.frozen = true;
            if (s.thaw)
              setTimeout(() => {
                s.frozen = false;
                s.freezeOnEnter = false;
                draw();
              }, s.thaw);
          }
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
    send: (t: string, opts?: { onDraft?: "wait" | "refuse" }) =>
      typeIntoAgent(d, "planner", t, opts),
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

describe("the guards on Den's own erase, each one on its own (issue 2647)", () => {
  for (const collapse of [false, true])
    it(`an Enter never taken: Den takes its text out and the next send delivers it, collapsed paste ${collapse}`, async () => {
      const t = await claude({ collapse });
      t.s.ignoreEnter = 99;
      expect(await t.send(FIRST)).toBe(false);
      await t.takeBack(FIRST);
      await new Promise((r) => setTimeout(r, 1500));
      t.s.ignoreEnter = 0;
      expect(await t.send(FIRST)).toBe(true);
      t.done();
      expect(t.submitted).toHaveLength(1);
    }, 90_000);

  it("a person's keys that the screen does not show yet: Den stops erasing at once", async () => {
    const t = await claude({ keysAfterErase: 1 });
    t.s.stalled = true;
    expect(await t.send(FIRST)).toBe(false);
    t.catchUp();
    expect(await t.send(FIRST + "x", { onDraft: "refuse" })).toBe(false);
    t.done();
    expect([t.s.erases, t.submitted]).toEqual([1, []]);
  }, 60_000);

  it("a dialog that opens partway through the erase: Den presses no further key", async () => {
    const t = await claude({ dialogAfterErase: 1 });
    t.s.stalled = true;
    expect(await t.send(FIRST)).toBe(false);
    t.catchUp();
    await t.send(FIRST + "x");
    t.done();
    expect([t.s.erases, t.submitted]).toEqual([1, []]);
  }, 60_000);
});
