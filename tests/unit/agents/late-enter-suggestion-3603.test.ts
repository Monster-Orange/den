import { afterEach, describe, expect, it } from "@jest/globals";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  typeIntoAgent,
  resolveAgentsDeps,
} from "../../../src/agents/agent-ops.js";
import { unsent } from "../../../src/agents/typed-box-cli.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(async () => {
  unsent.clear();
  await cleanupRigs();
});

const NOTICE = "Den: GitHub watch gw-3603 finished: 33 passed, 0 failed.";
const RULE = "─".repeat(80);
const GREY = "\x1b[2mrun `node slow-check.mjs 60` again\x1b[m";
const LATE_MS = 4_000;
const REPLY = [
  "⏺ The watch finished, so I ran the slow check again in the foreground and",
  "  read its last lines. Every one of the 33 tests passed and none failed, so",
  "  there is nothing to fix before the next push.",
].join("\r\n");

async function claudeThatTakesEnterLate() {
  const r = await rig();
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  await settle();
  const pty = r.made[0];
  let box = "";
  let taken = false;
  const submitted: string[] = [];
  const draw = () => {
    const past = submitted.map((s) => `❯ ${s}\r\n\r\n${REPLY}\r\n\r\n`).join("");
    pty.emit(
      `\x1b[2J\x1b[H⏺ ready\r\n\r\n${past}${RULE}\r\n❯ ${box || (taken ? GREY : "")}\r\n${RULE}\r\n  ? for shortcuts`,
    );
  };
  pty.write = (b: Buffer) => {
    const k = b.toString();
    if (k === "\x15") box = "";
    else if (k === "\r") {
      if (!box) return;
      const sent = box;
      setTimeout(() => {
        submitted.push(sent);
        box = "";
        taken = true;
        draw();
      }, LATE_MS);
      return;
    } else box += k.replace("\x1b[200~", "").replace("\x1b[201~", "");
    draw();
  };
  draw();
  await settle();
  const d = resolveAgentsDeps(r.deps);
  return {
    send: () => typeIntoAgent(d, "planner", NOTICE),
    submitted,
  };
}

describe("issue 3603: Enter taken late, with a grey suggestion in the box", () => {
  it("the next try knows it went, and it is submitted exactly once", async () => {
    const t = await claudeThatTakesEnterLate();
    const first = await t.send();
    await settle(LATE_MS + 1_000);
    const second = await t.send();
    await settle(LATE_MS + 1_000);
    expect({ first, second, submitted: t.submitted.length }).toEqual({
      first: false,
      second: true,
      submitted: 1,
    });
  }, 90_000);
});
