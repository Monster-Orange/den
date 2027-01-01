import { afterEach, expect, it } from "@jest/globals";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import { keepTyped, unsent } from "../../../src/agents/typed-box-cli.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import "../../../src/shared/agents/runtimes.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(async () => {
  unsent.clear();
  await cleanupRigs();
});
const RULE = "─".repeat(80);
const END = "Den: please read the log of run 4471 and answer.";
const BLOCK = ["2 messages:", "Den: the nightly build is green.", END].join(
  "\n\n---\n\n",
);
const REPLY = [
  "⏺ Thanks. I read the message and there is nothing that I need to do for it",
  "  right now, because the build is green and the log has no failures in it.",
  "  I will look again after the next run and tell you if anything changed.",
];

it.each([
  ["the same", 8],
  ["another", 5],
])(
  "issue 3588: a person's paste with %s line count stays, the same ending far up",
  async (_which, count) => {
    const r = await rig();
    expect(
      await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
    ).toBe(0);
    await settle();
    const pty = r.made[0];
    const paste = `[Pasted text #2 +${count} lines]`;
    const keys: string[] = [];
    const draw = () =>
      pty.emit(
        [
          "\x1b[2J\x1b[H Claude Code",
          "",
          `❯ ${END}`,
          "",
          ...REPLY,
          "",
          RULE,
          `❯ ${paste}`,
          RULE,
          "  ? for shortcuts",
        ].join("\r\n"),
      );
    pty.write = (b: Buffer) => {
      keys.push(b.toString());
      draw();
    };
    draw();
    await settle();
    const d = resolveAgentsDeps(r.deps);
    const sid = readRecord(d.stateDir(), "planner")!.session.id;
    keepTyped(d.stateDir(), sid, {
      text: BLOCK,
      at: Date.now() - 5000,
      footer: 0,
    });
    expect(await typeIntoAgent(d, "planner", BLOCK)).toBe(false);
    expect(keys).toEqual([]);
  },
  60_000,
);
