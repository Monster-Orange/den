import { afterEach, describe, expect, it } from "@jest/globals";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  typeIntoAgent,
  resolveAgentsDeps,
} from "../../../src/agents/agent-ops.js";
import { unsent } from "../../../src/agents/typed-box-cli.js";
import { typedCheck } from "../../../src/shared/agents/trust-prompt.js";
import { getRuntime } from "../../../src/shared/agents/runtime.js";
import "../../../src/shared/agents/runtimes.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(async () => {
  unsent.clear();
  await cleanupRigs();
});

const line = (n: string) =>
  `Den: file watch fw-${n}: /tmp/w/file-${n}x was written at 2027-01-01T00:08:49.973Z (1 bytes).`;
const EARLIER = line("1");
const BLOCK = ["2 messages:", line("2"), line("3")].join("\n\n---\n\n");
const RULE = "─".repeat(80);
const SUGGESTION = "run `node slow-check.mjs 60` again";

const screen = (box: string) =>
  [
    `\x1b[2J\x1b[H❯ ${EARLIER}`,
    "",
    "⏺ ok",
    "",
    "  The 60-second check, node slow-check.mjs 60, did not finish. It was killed",
    "  when Claude Code shut down (exit code 137), so it gave no result. I haven't",
    "  rerun it.",
    "",
    RULE,
    `❯ ${box}`,
    RULE,
    "  ? for shortcuts",
  ].join("\r\n");

async function claudeThatCollapsesPastes(
  o: { suggestion?: string; firstCountWrong?: boolean } = {},
) {
  const r = await rig();
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  await settle();
  const pty = r.made[0];
  let box = "";
  let pastes = 0;
  let erased = 0;
  const submitted: string[] = [];
  const draw = () => {
    const lines = box.split(/\r\n|\r|\n/u).length;
    const more = o.firstCountWrong && pastes === 1 ? lines + 5 : lines - 1;
    const typed = lines > 1 ? `[Pasted text #${pastes} +${more} lines]` : box;
    const grey = o.suggestion ? `\x1b[2m${o.suggestion}\x1b[m` : "";
    pty.emit(screen(typed || grey));
  };
  pty.write = (b: Buffer) => {
    const k = b.toString();
    if (k === "\x15") {
      box = "";
      erased++;
    } else if (k === "\r") {
      if (box) submitted.push(box);
      box = "";
    } else {
      box += k.replace("\x1b[200~", "").replace("\x1b[201~", "");
      pastes++;
    }
    draw();
  };
  draw();
  await settle();
  const d = resolveAgentsDeps(r.deps);
  return {
    send: (text = BLOCK) => typeIntoAgent(d, "planner", text),
    submitted,
    counts: () => ({ pastes, erased }),
  };
}

describe("issue 3603: a pasted block whose ending is already on the screen", () => {
  it("is submitted on the first try, and is not erased", async () => {
    const t = await claudeThatCollapsesPastes();
    const typed = await t.send();
    expect({ typed, ...t.counts() }).toEqual({
      typed: true,
      pastes: 1,
      erased: 0,
    });
    expect(t.submitted).toHaveLength(1);
  }, 60_000);

  it("after Den erases it, a grey suggestion in the box does not hold the next try", async () => {
    const t = await claudeThatCollapsesPastes({
      suggestion: SUGGESTION,
      firstCountWrong: true,
    });
    const first = await t.send();
    const second = await t.send();
    expect({ first, second, ...t.counts() }).toEqual({
      first: false,
      second: true,
      pastes: 2,
      erased: 1,
    });
    expect(t.submitted).toHaveLength(1);
  }, 60_000);

  it("3 messages waiting after a restart are all in within 60 s", async () => {
    const t = await claudeThatCollapsesPastes({ suggestion: SUGGESTION });
    const from = Date.now();
    expect(await t.send(EARLIER)).toBe(true);
    expect(await t.send()).toBe(true);
    expect(Date.now() - from).toBeLessThan(60_000);
    const all = t.submitted.join();
    for (const n of ["fw-1", "fw-2", "fw-3"]) expect(all).toContain(n);
    expect(t.counts().erased).toBe(0);
  }, 90_000);

  it.each([
    ["the block's own line count", "[Pasted text #1 +8 lines]", "ok"],
    ["another line count", "[Pasted text #1 +3 lines]", "not_at_prompt"],
    ["no line count", "[Pasted text #1]", "not_at_prompt"],
    ["words beside it", "look [Pasted text #1 +8 lines]", "not_at_prompt"],
  ])("a placeholder with %s (%s) reads as %s", (_name, box, check) => {
    expect(typedCheck(screen(box), getRuntime("den-claude"), BLOCK)).toBe(check);
  });
});
