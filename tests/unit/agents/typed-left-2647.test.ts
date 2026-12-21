import { afterEach, describe, expect, it } from "@jest/globals";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  agentInputState,
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import { unsent } from "../../../src/agents/typed-box-cli.js";
import "../../../src/shared/agents/runtimes.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(async () => {
  unsent.clear();
  await cleanupRigs();
});

const WIDTH = 60;
const SLOW_REDRAW_MS = 120;
const notice = (id: string) =>
  `Den: GitHub watch ${id} finished: acme/app pull request 7 (head abc1234): 3 passed, 0 failed. ${`${id} passed. `.repeat(12)}`;
const FIRST = notice("gw-1111");
const SECOND = notice("gw-2222");

async function claude() {
  const r = await rig();
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  await settle();
  const d = resolveAgentsDeps(r.deps);
  const pty = r.made[0];
  const s = { box: "", stalled: false, ignoreEnter: 0, frame: 0 };
  const unread: string[] = [];
  const submitted: string[] = [];
  const draw = () => {
    const lines = s.box.match(new RegExp(`.{1,${WIDTH}}`, "g")) ?? [""];
    pty.emit(
      `\x1b[2J\x1b[H⏺ working ${s.frame++}\r\n${"─".repeat(40)}\r\n❯ ${lines.join("\r\n  ")}\r\n${"─".repeat(40)}`,
    );
  };
  const read = () => {
    let erased = false;
    for (const k of unread.splice(0)) {
      if (k === "\x15") {
        if (!erased)
          s.box = s.box.slice(0, -(s.box.length % WIDTH || WIDTH) || 0);
        erased = true;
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
  const spin = setInterval(() => !s.stalled && read(), SLOW_REDRAW_MS);
  return {
    s,
    submitted,
    stillState: async () => {
      read();
      s.stalled = true;
      try {
        return await agentInputState(d, "planner", new Set(), 0);
      } finally {
        s.stalled = false;
      }
    },
    send: (text: string) => typeIntoAgent(d, "planner", text),
    catchUp: () => {
      s.stalled = false;
      read();
    },
    done: () => clearInterval(spin),
    age: () => {
      for (const left of unsent.values()) left.at -= 11 * 60_000;
    },
  };
}

describe("issue 2647: a notice never stays in the message box", () => {
  it("an Enter a busy agent did not take is pressed again while its screen keeps changing", async () => {
    const t = await claude();
    t.s.ignoreEnter = 1;
    expect(await t.send(FIRST)).toBe(false);
    expect(await t.send(FIRST)).toBe(true);
    t.done();
    expect(t.submitted).toEqual([FIRST]);
    expect(t.s.box).toBe("");
  }, 60_000);

  it("a notice left unseen is taken out whole before the next one, never cut", async () => {
    const t = await claude();
    t.s.stalled = true;
    expect(await t.send(FIRST)).toBe(false);
    t.catchUp();
    expect(await t.send(SECOND)).toBe(true);
    t.done();
    expect(t.submitted).toEqual([SECOND]);
    expect(t.s.box).toBe("");
  }, 60_000);

  it("a part of a notice still in the box is never typed on top of, however old", async () => {
    const t = await claude();
    t.s.stalled = true;
    expect(await t.send(FIRST)).toBe(false);
    t.catchUp();
    t.s.box = t.s.box.slice(0, WIDTH * 2);
    t.age();
    expect(await t.stillState()).toBe("idle");
    expect(await t.send(FIRST)).toBe(true);
    t.done();
    expect(t.submitted).toEqual([FIRST]);
    expect(t.s.box).toBe("");
  }, 60_000);

  it("what a Den left in the box before it restarted is not typed on top of", async () => {
    const t = await claude();
    t.s.stalled = true;
    expect(await t.send(FIRST)).toBe(false);
    t.catchUp();
    unsent.clear();
    expect(await t.send(FIRST)).toBe(true);
    t.done();
    expect(t.submitted).toEqual([FIRST]);
    expect(t.s.box).toBe("");
  }, 60_000);

  it("after a restart, the record on disk lets Den take its old notice out before a different one", async () => {
    const t = await claude();
    t.s.stalled = true;
    expect(await t.send(FIRST)).toBe(false);
    t.catchUp();
    unsent.clear();
    expect(await t.send(SECOND)).toBe(true);
    t.done();
    expect(t.submitted).toEqual([SECOND]);
    expect(t.s.box).toBe("");
  }, 60_000);
});
