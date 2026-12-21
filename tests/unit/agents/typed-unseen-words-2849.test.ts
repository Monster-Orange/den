import { afterEach, describe, expect, it } from "@jest/globals";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  agentInputState,
  heldNotAtPrompt,
  resolveAgentsDeps,
} from "../../../src/agents/agent-ops.js";
import { typeIntoAgent } from "../../../src/agents/input-cli.js";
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
const NOTICE = `Den: GitHub watch gw-1111 finished: acme/app pull request 7 (head abc1234): 3 passed, 0 failed, 0 skipped.`;
const WORDS = "half typed, not sent";
const HINT = 'Try "fix lint errors"';

async function claude(o: { box?: string; hint?: boolean } = {}) {
  const r = await rig();
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  await settle();
  const d = resolveAgentsDeps(r.deps);
  sid = readRecord(r.stateDir, "planner")!.session.id;
  const pty = r.made[0];
  const s = { box: o.box ?? "" };
  const unread: string[] = [];
  const submitted: string[] = [];
  const draw = () => {
    const shown = s.box || (o.hint ? `\x1b[2m${HINT}\x1b[22m` : "");
    pty.emit(
      `\x1b[2J\x1b[H⏺ idle\r\n${"─".repeat(40)}\r\n❯ ${shown}\r\n${"─".repeat(40)}`,
    );
  };
  const read = () => {
    for (const k of unread.splice(0)) {
      if (k === "\x15") s.box = "";
      else if (k === "\r") {
        if (s.box) submitted.push(s.box);
        s.box = "";
      } else s.box += k.replace("\x1b[200~", "").replace("\x1b[201~", "");
    }
    draw();
  };
  pty.write = (b: Buffer) => {
    unread.push(b.toString());
  };
  draw();
  await settle();
  const spin = setInterval(read, 120);
  return {
    s,
    submitted,
    state: () => agentInputState(d, "planner", new Set(), 0),
    send: () => typeIntoAgent(d, "planner", NOTICE, { onDraft: "refuse" }),
    redraw: draw,
    done: () => clearInterval(spin),
  };
}

describe("words in the box that Den did not see typed (issue 2849)", () => {
  it("words typed some other way than the web page: the notice waits, the words stay", async () => {
    const t = await claude({ box: WORDS });
    expect(await t.send()).toBe(false);
    t.done();
    expect([t.s.box, t.submitted]).toEqual([WORDS, []]);
  }, 60_000);

  it("words typed on the web page, then Den's memory of them is lost: the same", async () => {
    const t = await claude({ box: WORDS });
    noteInput(sid, Buffer.from(WORDS));
    clearDraft(sid);
    expect(await t.send()).toBe(false);
    t.done();
    expect([t.s.box, t.submitted]).toEqual([WORDS, []]);
  }, 60_000);

  it("the person deletes the words: the notice arrives once", async () => {
    const t = await claude({ box: WORDS });
    expect(await t.send()).toBe(false);
    t.s.box = "";
    t.redraw();
    for (let i = 0; i < 3 && !t.submitted.length; i++) await t.send();
    t.done();
    expect(t.submitted).toEqual([NOTICE]);
  }, 90_000);

  it("the person sends the words: the notice arrives once, after them", async () => {
    const t = await claude({ box: WORDS });
    expect(await t.send()).toBe(false);
    t.submitted.push(t.s.box);
    t.s.box = "";
    t.redraw();
    for (let i = 0; i < 3 && t.submitted.length < 2; i++) await t.send();
    t.done();
    expect(t.submitted).toEqual([WORDS, NOTICE]);
  }, 90_000);

  it("an empty box showing grey hint text still gets its notice at once", async () => {
    const t = await claude({ hint: true });
    for (let i = 0; i < 3 && !t.submitted.length; i++) await t.send();
    t.done();
    expect(t.submitted).toEqual([NOTICE]);
  }, 90_000);

  it("its state is busy and held while the words are in the box, idle once they are gone", async () => {
    const t = await claude({ box: WORDS });
    const held = [await t.state(), heldNotAtPrompt("planner")];
    t.s.box = "";
    t.redraw();
    const after = await t.state();
    t.done();
    expect([held, after]).toEqual([["busy", true], "idle"]);
  }, 60_000);

  it("an empty box showing hint text is idle", async () => {
    const t = await claude({ hint: true });
    const state = await t.state();
    t.done();
    expect(state).toBe("idle");
  }, 60_000);
});
