import { afterEach, describe, expect, it } from "@jest/globals";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  resolveAgentsDeps,
  sendFirstInstruction,
} from "../../../src/agents/agent-ops.js";
import "../../../src/shared/agents/runtimes.js";
import * as fs from "fs";
import * as path from "path";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(cleanupRigs);

const NOTICE = "Den: the watch finished: 33 passed, 0 failed, id gw-resend";
const READY = "\x1b[2J\x1b[H> ";
const AFTER_SEND = [
  `\x1b[2J\x1b[H> ${NOTICE}`,
  "─".repeat(40),
  "rm -rf ./build && make clean && make all --jobs=8 --output-sync=target",
  "Allow this command to run now? [Y/n]",
].join("\r\n");

async function setup() {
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
      pty.emit(`\r\n${AFTER_SEND}`);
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
  const enters = () => wrote.filter((w) => w === "\r").length;
  return { send, enters };
}

describe("a message sent again is typed once", () => {
  it("two more sends of the same message press nothing", async () => {
    const t = await setup();
    for (let i = 0; i < 3; i++) await t.send();
    expect(t.enters()).toBe(1);
  }, 90_000);
});
