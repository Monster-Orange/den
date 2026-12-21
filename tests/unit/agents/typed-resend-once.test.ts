import { afterEach, describe, expect, it } from "@jest/globals";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { resolveAgentsDeps } from "../../../src/agents/agent-ops.js";
import { sendFirstInstruction } from "../../../src/agents/input-cli.js";
import "../../../src/shared/agents/runtimes.js";
import * as fs from "fs";
import * as path from "path";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(cleanupRigs);

const NOTICE = "Den: the watch finished: 33 passed, 0 failed, id gw-resend";
const READY = "\x1b[2J\x1b[H> ";
const ABOVE = [
  `\x1b[2J\x1b[H> ${NOTICE}`,
  "─".repeat(40),
  "rm -rf ./build && make clean && make all --jobs=8 --output-sync=target",
];
const QUESTIONS: [string, string[]][] = [
  ["a [Y/n] line", ["Allow this command to run now? [Y/n]"]],
  ["a menu", ["Allow this command to run now?", "❯ 1. Yes", "  2. No"]],
];

async function setup(question: string[]) {
  const r = await rig();
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  await settle();
  const d = resolveAgentsDeps(r.deps);
  const pty = r.made[0];
  pty.emit(READY);
  await settle();
  const wrote: string[] = [];
  let asking = false;
  const real = pty.write.bind(pty);
  pty.write = (b: Buffer) => {
    wrote.push(b.toString());
    if (asking) return;
    real(b);
    if (b.toString() === "\r") {
      asking = true;
      pty.emit(`\r\n${[...ABOVE, ...question].join("\r\n")}`);
    }
  };
  const rec = JSON.parse(
    fs.readFileSync(path.join(r.stateDir, "agents", "planner.json"), "utf-8"),
  ) as { runtime: string; session: { id: string } };
  const send = () =>
    sendFirstInstruction(d, rec.session.id, rec.runtime, NOTICE, {
      quietMs: 0,
      maxMs: 0,
    });
  const writes = () => [...wrote];
  return { send, writes };
}

describe("a message sent again is typed once", () => {
  it.each(QUESTIONS)(
    "two more sends of the same message write nothing into %s",
    async (_name, question) => {
      const t = await setup(question);
      await t.send();
      const first = t.writes();
      expect(first.filter((w) => w === "\r")).toHaveLength(1);
      for (let i = 0; i < 2; i++) await t.send();
      expect(t.writes()).toEqual(first);
    },
    90_000,
  );
});
