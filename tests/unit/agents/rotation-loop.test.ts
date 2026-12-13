import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { setRotateValue } from "../../../src/shared/agents/rotate-settings.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import {
  resolveAgentsDeps,
  rotationTick,
} from "../../../src/agents/agent-ops.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { GOOD_HANDOFF } from "./helpers/handoff.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const rec = (r: Rig) => readRecord(r.stateDir, "planner")!;
const after = (min: number) => new Date(Date.now() + min * 60_000);
const send = async () => true;

async function started(r: Rig): Promise<void> {
  const packs = path.join(r.dir, "personas");
  fs.mkdirSync(packs, { recursive: true });
  fs.writeFileSync(
    path.join(packs, "planner.md"),
    `---\nname: planner\nstanding: true\nden_hooks: true\n---\nYou plan.\n`,
  );
  r.config.personaPacks = ["personas"];
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: path.join(r.dir, "cc") };
  r.deps.stopWaitMs = 2000;
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  exitOnKill(r);
  const c = await connectHost(sessionPaths(r.stateDir).socket);
  c.write(rec(r).session.id, Buffer.from("plan\r"));
  await settle();
  c.close();
}

function exitOnKill(r: Rig): void {
  for (const pty of r.made) {
    const kill = pty.kill.bind(pty);
    pty.kill = (sig: string) => {
      kill(sig);
      setTimeout(() => pty.exit(0), 10);
    };
  }
}

function conversation(r: Rig, ...tokens: number[]): void {
  const dir = path.join(r.dir, "cc", "projects", "p");
  fs.mkdirSync(dir, { recursive: true });
  const lines = tokens.map((n) =>
    JSON.stringify({
      type: "assistant",
      message: {
        stop_reason: "end_turn",
        content: [{ type: "text", text: "ok" }],
        usage: { input_tokens: 10, cache_read_input_tokens: n - 10 },
      },
    }),
  );
  fs.writeFileSync(
    path.join(dir, `${rec(r).resumeToken}.jsonl`),
    lines.join("\n") + "\n",
  );
}

async function tick(r: Rig, now = new Date()): Promise<string[]> {
  const events = await rotationTick(resolveAgentsDeps(r.deps), now, { send });
  exitOnKill(r);
  return events.map((e) => e.kind);
}

async function relaunchedOnce(r: Rig): Promise<string> {
  await started(r);
  conversation(r, 40_000, 200_000);
  fs.writeFileSync(
    path.join(r.stateDir, "agent-files", "planner", "handoff.md"),
    GOOD_HANDOFF,
  );
  const old = rec(r).resumeToken!;
  expect(await tick(r)).toEqual(["relaunched"]);
  await settle();
  return old;
}

const bells = (r: Rig, key: string) =>
  new NotificationStore(r.stateDir).list().filter((n) => n.msg?.key === key);

describe("the context-size rotation never loops (issue 2491)", () => {
  it("does not relaunch a fresh conversation that starts over the limit", async () => {
    const r = await rig();
    const old = await relaunchedOnce(r);
    expect(rec(r).resumeToken).not.toBe(old);
    conversation(r, 200_000);
    expect(await tick(r)).toEqual([]);
    expect(await tick(r, after(120))).toEqual([]);
    const told = bells(r, "bell.m.contextStartOver");
    expect(told).toHaveLength(1);
    expect(told[0].msg?.vars).toMatchObject({ tokens: 200_000 });
  });

  it("waits until the conversation grew past its own starting size", async () => {
    const r = await rig();
    await started(r);
    conversation(r, 140_000, 170_000);
    expect(await tick(r)).toEqual([]);
    conversation(r, 140_000, 170_000, 195_000);
    expect(await tick(r)).toEqual(["asked"]);
  });

  it("holds a second automatic relaunch inside the gap, with one bell entry", async () => {
    const r = await rig();
    await relaunchedOnce(r);
    conversation(r, 40_000, 200_000);
    expect(await tick(r)).toEqual([]);
    expect(await tick(r, after(5))).toEqual([]);
    expect(bells(r, "bell.m.relaunchHeld")).toHaveLength(1);
    expect(await tick(r, after(31))).toEqual(["asked"]);
  });

  it("takes the gap from the Setting", async () => {
    const r = await rig();
    setRotateValue(r.stateDir, "install", undefined, "relaunch_gap_minutes", 2);
    await relaunchedOnce(r);
    conversation(r, 40_000, 200_000);
    expect(await tick(r, after(3))).toEqual(["asked"]);
  });

  it("never reads the previous conversation's size", async () => {
    const r = await rig();
    await relaunchedOnce(r);
    expect(await tick(r, after(120))).toEqual([]);
    expect(bells(r, "bell.m.contextStartOver")).toEqual([]);
  });
});
