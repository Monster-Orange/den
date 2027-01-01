import { afterEach, describe, expect, it } from "@jest/globals";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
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
const PASTE = Array.from(
  { length: 12 },
  (_, i) => `step ${i + 1}: a line a person is still working on`,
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
      `\x1b[2J\x1b[H⏺ working ${s.frame++}\r\n${"─".repeat(40)}\r\n❯ ${lines.join("\r\n  ")}\r\n${"─".repeat(40)}`,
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
    send: (t: string) => typeIntoAgent(d, "planner", t),
    refuse: (t: string) =>
      typeIntoAgent(d, "planner", t, { onDraft: "refuse" }),
    personPastes: (seenByDraftCheck: boolean) => {
      if (seenByDraftCheck) noteInput(sid, Buffer.from(bracketed(PASTE)));
      s.box += PASTE;
      read();
    },
    loseDensBytes: () => unread.splice(0),
    takeBack: (t: string) => takeBackUnsent(d, sid, rec.runtime, t),
    catchUp: () => {
      s.stalled = false;
      read();
    },
    done: () => clearInterval(spin),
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
      t.personPastes(seen);
      expect(await t.refuse(FIRST)).toBe(false);
      t.done();
      expect(untouched(t)).toEqual(KEPT);
    },
    60_000,
  );

  async function denPasteLost() {
    const t = await claude();
    t.s.stalled = true;
    expect(await t.send(FIRST)).toBe(false);
    t.loseDensBytes();
    t.personPastes(false);
    t.catchUp();
    return t;
  }

  it("Den's own paste never appeared: the next message leaves the person's paste", async () => {
    const t = await denPasteLost();
    for (let i = 0; i < 3; i++) await t.send(SECOND);
    t.done();
    expect(untouched(t)).toEqual(KEPT);
  }, 90_000);

  it("the same message tried again leaves the person's paste", async () => {
    const t = await denPasteLost();
    for (let i = 0; i < 3; i++) await t.send(FIRST);
    t.done();
    expect(untouched(t)).toEqual(KEPT);
  }, 90_000);

  it("taking the message back leaves the person's paste", async () => {
    const t = await denPasteLost();
    await t.takeBack(FIRST);
    t.done();
    expect(untouched(t)).toEqual(KEPT);
  }, 60_000);
});
