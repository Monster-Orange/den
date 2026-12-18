import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { readRecord } from "../../../src/shared/agents/records.js";
import {
  askForHandoff,
  handoffQueueTick,
  resolveAgentsDeps,
  type AgentsResolved,
} from "../../../src/agents/agent-ops.js";
import { sendFirstInstruction } from "../../../src/agents/input-cli.js";
import { queuedHandoff } from "../../../src/agents/handoff-queue.js";
import { unsent } from "../../../src/agents/typed-box-cli.js";
import {
  clearDraft,
  noteInput,
} from "../../../src/shared/agents/draft-input.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import "../../../src/shared/agents/runtimes.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

jest.setTimeout(60_000);

const sessions: string[] = [];
afterEach(async () => {
  for (const s of sessions.splice(0)) clearDraft(s);
  unsent.clear();
  await cleanupRigs();
});

async function agent() {
  const r = await rig();
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: path.join(r.dir, "cc") };
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  await settle();
  const d = resolveAgentsDeps(r.deps);
  const rec = () => readRecord(r.stateDir, "planner")!;
  const dir = path.join(r.dir, "cc", "projects", "p");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${rec().resumeToken}.jsonl`),
    `${JSON.stringify({ type: "assistant", message: { stop_reason: "end_turn", content: [] } })}\n`,
  );
  const pty = r.made[0];
  sessions.push(rec().session.id);
  return { r, d, rec, pty, session: rec().session.id };
}

function sender(results: boolean[]) {
  const sent: string[] = [];
  const send = async (
    _d: AgentsResolved,
    _s: string,
    _rt: string,
    text: string,
  ) => {
    sent.push(text);
    return results.shift() ?? true;
  };
  return { sent, send };
}

const at = (ms: number) => new Date(Date.now() + ms);

describe("issue 2647: Hand off never fails on a box that isn't free", () => {
  it("text the person has not sent: queued, nothing typed", async () => {
    const t = await agent();
    noteInput(t.session, Buffer.from("half a sent"));
    const { sent, send } = sender([]);
    expect(
      await askForHandoff(t.d, "planner", "north", send, { relaunch: true }),
    ).toMatchObject({ queued: true });
    expect(sent).toEqual([]);
    expect(queuedHandoff(t.d, t.rec())).toMatchObject({ relaunch: true });
  });

  it("a dialog on screen: queued, nothing typed", async () => {
    const t = await agent();
    t.pty.emit(
      "\x1b[2J\x1b[HDo you want to proceed?\r\n❯ 1. Yes\r\n  2. No\r\n",
    );
    await settle();
    const before = t.pty.writes.length;
    expect(
      await askForHandoff(t.d, "planner", "north", sendFirstInstruction),
    ).toMatchObject({
      queued: true,
    });
    expect(t.pty.writes.length).toBe(before);
  });

  it("a send that does not take: Den takes its own text out, then queues", async () => {
    const t = await agent();
    let box = "";
    let late = true;
    const draw = () =>
      t.pty.emit(
        `\x1b[2J\x1b[H⏺ Done.\r\n❯ ${late ? "" : box}\r\n${"─".repeat(40)}`,
      );
    const enters: string[] = [];
    t.pty.write = (b: Buffer) => {
      const k = b.toString();
      if (k === "\x15") box = "";
      else if (k === "\r") enters.push(k);
      else {
        box += k.replace("\x1b[200~", "").replace("\x1b[201~", "");
        setTimeout(() => {
          late = false;
          draw();
        }, 4000);
      }
      draw();
    };
    draw();
    await settle();
    expect(
      await askForHandoff(t.d, "planner", "north", sendFirstInstruction),
    ).toMatchObject({
      queued: true,
    });
    expect([box, enters]).toEqual(["", []]);
  });

  it("a queued handoff stays until a send is confirmed, then fires once", async () => {
    const t = await agent();
    noteInput(t.session, Buffer.from("half"));
    const { sent, send } = sender([false, true]);
    await askForHandoff(t.d, "planner", "north", send, { relaunch: true });
    clearDraft(t.session);
    expect(await handoffQueueTick(t.d, at(1000), { send })).toEqual([]);
    expect(queuedHandoff(t.d, t.rec())).toMatchObject({ relaunch: true });
    expect(await handoffQueueTick(t.d, at(2000), { send })).toMatchObject([
      { kind: "fired", relaunch: true },
    ]);
    expect(await handoffQueueTick(t.d, at(3000), { send })).toEqual([]);
    expect(sent).toHaveLength(2);
    expect(queuedHandoff(t.d, t.rec())).toBeNull();
  });
});
