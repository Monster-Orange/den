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
const FIRST = notice("gw-2784");
const PERSON = "please wait for me";

async function claude(
  o: {
    personAfterErase?: number;
    collapse?: boolean;
    transientMs?: number;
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
    more: 0,
    frozen: false,
    freezeOnEnter: false,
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
    if (s.frozen) return;
    const shown =
      o.collapse && s.box.length > 200 ? "[Pasted text #1 +3 lines]" : s.box;
    const lines = shown.match(new RegExp(`.{1,${WIDTH}}`, "g")) ?? [""];
    const top = `\x1b[2J\x1b[H${submitted.map((x) => `> ${x.match(new RegExp(`.{1,${WIDTH}}`, "g"))!.join("\r\n  ")}\r\n\r\n`).join("")}⏺ working${s.more ? "\r\nreading files and writing the answer now. ".repeat(s.more) : ""}\r\n${"─".repeat(40)}\r\n❯ `;
    const rest = `${lines.join("\r\n  ")}\r\n${"─".repeat(40)}`;
    if (o.transientMs) {
      pty.emit(top);
      setTimeout(() => pty.emit(rest), o.transientMs);
    } else pty.emit(top + rest);
  };
  const read = () => {
    if (!unread.length) return;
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
          if (s.freezeOnEnter) s.frozen = true;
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

const copiesIn = (s: string, id: string) => s.split(id).length - 1;

const CASES: {
  transientMs: number;
  ignoreEnter: number;
  collapse: boolean;
}[] = [
  { transientMs: 0, ignoreEnter: 0, collapse: false },
  { transientMs: 0, ignoreEnter: 3, collapse: false },
  { transientMs: 0, ignoreEnter: 3, collapse: true },
  { transientMs: 250, ignoreEnter: 0, collapse: false },
  { transientMs: 250, ignoreEnter: 3, collapse: false },
  { transientMs: 250, ignoreEnter: 3, collapse: true },
  { transientMs: 1500, ignoreEnter: 3, collapse: false },
  { transientMs: 1500, ignoreEnter: 3, collapse: true },
];

describe("issue 2784: a notice is never typed over its own earlier paste", () => {
  for (const { transientMs, ignoreEnter, collapse } of CASES)
    it(`redraw ${transientMs ? `in two steps ${transientMs} ms apart` : "in one step"}, Enter ignored ${ignoreEnter} times, ${collapse ? "long paste folded" : "text shown"}: one copy, sent once`, async () => {
      const t = await claude({ transientMs, collapse });
      t.s.ignoreEnter = ignoreEnter;
      let ok: boolean | "not-ready" = false;
      for (let i = 0; i < ignoreEnter + 4 && ok !== true; i++) {
        ok = await t.send(FIRST);
        expect(
          copiesIn(
            [...t.submitted, t.s.box].join("|"),
            "GitHub watch gw-2784 finished",
          ),
        ).toBeLessThanOrEqual(1);
      }
      t.done();
      expect(ok).toBe(true);
      expect(
        t.submitted.map((x) => copiesIn(x, "GitHub watch gw-2784 finished")),
      ).toEqual([1]);
    }, 90_000);
});
