import * as fs from "fs";
import * as path from "path";
import { afterEach, describe, expect, it } from "@jest/globals";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  resolveAgentsDeps,
  type typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import { sendFirstInstruction } from "../../../src/agents/input-cli.js";
import {
  readRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";
import { typeMessage } from "../../../src/ui/server/agent-say.js";
import "../../../src/shared/agents/runtimes.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

const READY = "\x1b[2J\x1b[H> ";
const TEXT = "please-read-the-plan";

const real = (async (d, id, text) => {
  const rec = readRecord(d.stateDir(), id)!;
  return sendFirstInstruction(d, rec.session.id, rec.runtime, text, {
    quietMs: 200,
    maxMs: 2_000,
  });
}) as typeof typeIntoAgent;

afterEach(cleanupRigs);

async function running(screen: string) {
  const r = await rig();
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  await settle();
  r.made[0].emit(screen);
  await settle();
  return r;
}

const say = (r: Rig, send: typeof typeIntoAgent = real) => {
  const rec = JSON.parse(
    fs.readFileSync(path.join(r.stateDir, "agents", "planner.json"), "utf-8"),
  ) as AgentRecord;
  return typeMessage(resolveAgentsDeps(r.deps), rec, TEXT, send);
};

const typed = (r: Rig) =>
  r.made[0].writes.filter((w) => w.toString().includes(TEXT)).length;

describe("issue 3609: a message that can't be typed into a running agent", () => {
  it("the person's words are in the input box: not_typed, and Den wrote nothing", async () => {
    const r = await running(`${READY}my own half written words`);
    await expect(say(r)).rejects.toMatchObject({
      status: 409,
      code: "not_typed",
    });
    expect(typed(r)).toBe(0);
  }, 30_000);

  it("written but never shown on screen: not_submitted, it may be in the box", async () => {
    const r = await running(READY);
    const pty = r.made[0];
    pty.write = (b: Buffer) => void pty.writes.push(b);
    await expect(say(r)).rejects.toMatchObject({
      status: 409,
      code: "not_submitted",
    });
    expect(typed(r)).toBeGreaterThan(0);
  }, 30_000);

  it("typed and Enter pressed with no write id, then reported unsent: not_submitted", async () => {
    const r = await running(READY);
    const d = resolveAgentsDeps(r.deps);
    const sid = (
      JSON.parse(
        fs.readFileSync(
          path.join(r.stateDir, "agents", "planner.json"),
          "utf-8",
        ),
      ) as AgentRecord
    ).session.id;
    const press = async (bytes: string) => {
      const c = await d.connectExisting();
      c!.write(sid, Buffer.from(bytes));
      await c!.list();
      c!.close();
    };
    await press("\r");
    const pty = r.made[0];
    pty.write = (b: Buffer) => void pty.writes.push(b);
    await settle();
    await expect(
      say(r, (async () => {
        await press(`${TEXT}\r`);
        return false;
      }) as unknown as typeof typeIntoAgent),
    ).rejects.toMatchObject({ status: 409, code: "not_submitted" });
    expect(typed(r)).toBe(1);
  }, 30_000);

  it("the session has really ended: still not_running", async () => {
    const r = await running(READY);
    r.made[0].exit(0);
    await settle();
    await expect(say(r)).rejects.toMatchObject({
      status: 409,
      code: "not_running",
    });
  }, 30_000);
});
