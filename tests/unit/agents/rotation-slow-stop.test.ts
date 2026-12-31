import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import {
  noteCompaction,
  readRotation,
} from "../../../src/shared/agents/rotation.js";
import {
  relaunchAgent,
  resolveAgentsDeps,
  rotationTick,
  stopAgent,
  type AgentsResolved,
} from "../../../src/agents/agent-ops.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { setRotateValue } from "../../../src/shared/agents/rotate-settings.js";
import { GOOD_HANDOFF } from "./helpers/handoff.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

jest.setTimeout(30_000);

afterEach(cleanupRigs);

const ID = "be-dev";
const rec = (r: Rig) => readRecord(r.stateDir, ID)!;
const files = (r: Rig) => path.join(r.stateDir, "agent-files", ID);
const T0 = new Date("2026-11-10T12:00:00.000Z");
const later = (ms: number) => new Date(T0.getTime() + ms);

async function dueAgent(r: Rig): Promise<string> {
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: path.join(r.dir, "cc") };
  r.deps.stopWaitMs = 100;
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", ID], r.deps),
  ).toBe(0);
  const c = await connectHost(sessionPaths(r.stateDir).socket);
  c.write(rec(r).session.id, Buffer.from("build the export\r"));
  await settle();
  c.close();
  const token = rec(r).resumeToken!;
  const after = readRotation(files(r))!.after;
  for (let i = 0; i < 3; i++)
    noteCompaction(files(r), { session_id: token, trigger: "auto" }, after);
  fs.writeFileSync(path.join(files(r), "handoff.md"), GOOD_HANDOFF);
  const dir = path.join(r.dir, "cc", "projects", "p");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${token}.jsonl`),
    `${JSON.stringify({
      type: "assistant",
      message: {
        stop_reason: "end_turn",
        content: [{ type: "text", text: "ok" }],
      },
    })}\n`,
  );
  return token;
}

const noProgram = (d: AgentsResolved): AgentsResolved => ({
  ...d,
  runtimeBin: () => "/nowhere/claude",
});

async function endSlowly(r: Rig): Promise<void> {
  r.made[0].exit(143);
  await settle();
}

describe("a relaunch whose agent is slow to stop", () => {
  it("is finished by the next sweep once the session has ended", async () => {
    const r = await rig();
    const t1 = await dueAgent(r);
    const d = resolveAgentsDeps(r.deps);
    expect(await rotationTick(d, T0)).toMatchObject([{ kind: "failed" }]);
    expect(rec(r).resumeToken).toBe(t1);
    await endSlowly(r);

    expect(await rotationTick(d, later(60_000))).toMatchObject([
      { kind: "relaunched", agent: ID, workspace: "north", old: t1 },
    ]);
    const now = rec(r);
    expect(now.resumeToken).not.toBe(t1);
    expect(now.stoppedAt).toBeUndefined();
    expect(now.relaunchOwed).toBeUndefined();
    expect(now.rotations?.at(-1)).toMatchObject({
      auto: true,
      conversation: t1,
    });
    expect(await rotationTick(d, later(120_000))).toEqual([]);
  });

  it("30 s to stop: every sweep until then fails, the first one after it relaunches", async () => {
    const r = await rig();
    const t1 = await dueAgent(r);
    const d = resolveAgentsDeps(r.deps);
    for (const s of [0, 15])
      expect(await rotationTick(d, later(s * 1000))).toMatchObject([
        { kind: "failed" },
      ]);
    expect(r.made).toHaveLength(1);
    await endSlowly(r);
    expect(await rotationTick(d, later(30_000))).toMatchObject([
      { kind: "relaunched", old: t1 },
    ]);
    expect(r.made).toHaveLength(2);
    expect(rec(r).stoppedAt).toBeUndefined();
  });

  it("is not begun for an agent a person stopped that is still ending", async () => {
    const r = await rig();
    const t1 = await dueAgent(r);
    const d = resolveAgentsDeps(r.deps);
    await stopAgent(d, ID, "north");
    expect(await rotationTick(d, T0)).toEqual([]);
    await endSlowly(r);
    expect(await rotationTick(d, later(15_000))).toEqual([]);
    expect(rec(r).resumeToken).toBe(t1);
  });

  it("is finished even when an earlier relaunch is inside the gap", async () => {
    const r = await rig();
    const t1 = await dueAgent(r);
    setRotateValue(
      r.stateDir,
      "install",
      undefined,
      "relaunch_gap_minutes",
      1440,
    );
    const d = resolveAgentsDeps(r.deps);
    await rotationTick(d, T0);
    await endSlowly(r);
    expect(await rotationTick(d, later(60_000))).toMatchObject([
      { kind: "relaunched", old: t1 },
    ]);
  });

  it("is finished when a person asked for it and on_due is ask", async () => {
    const r = await rig();
    const t1 = await dueAgent(r);
    setRotateValue(r.stateDir, "install", undefined, "on_due", "ask");
    const d = resolveAgentsDeps(r.deps);
    await expect(relaunchAgent(d, ID, "north")).rejects.toThrow();
    await endSlowly(r);
    expect(await rotationTick(d, T0)).toMatchObject([
      { kind: "relaunched", old: t1 },
    ]);
    expect(rec(r).rotations?.at(-1)?.auto).toBeUndefined();
  });

  it("is dropped when a person stops the agent afterwards", async () => {
    const r = await rig();
    const t1 = await dueAgent(r);
    const d = resolveAgentsDeps(r.deps);
    await rotationTick(d, T0);
    await stopAgent(d, ID, "north");
    await endSlowly(r);
    expect(await rotationTick(d, later(60_000))).toEqual([]);
    expect(rec(r).resumeToken).toBe(t1);
    expect(rec(r).stoppedAt).toBeDefined();
  });

  it("tries again after a failed start, and the next good one relaunches it", async () => {
    const r = await rig();
    const t1 = await dueAgent(r);
    const d = resolveAgentsDeps(r.deps);
    await rotationTick(d, T0);
    await endSlowly(r);
    const handoff = path.join(files(r), "handoff.md");
    const broken = noProgram(d);
    for (const n of [1, 2])
      expect(await rotationTick(broken, later(n * 60_000))).toMatchObject([
        { kind: "failed" },
      ]);
    expect(rec(r).restartFailed).toBeUndefined();
    expect(fs.existsSync(handoff)).toBe(true);
    expect(await rotationTick(d, later(180_000))).toMatchObject([
      { kind: "relaunched", old: t1 },
    ]);
  });

  it("is finished when the agent stopped in time but its new session did not start", async () => {
    const r = await rig();
    const t1 = await dueAgent(r);
    r.deps.stopWaitMs = 2000;
    const pty = r.made[0];
    const kill = pty.kill.bind(pty);
    pty.kill = (sig: string) => {
      kill(sig);
      setTimeout(() => pty.exit(143), 10);
    };
    const d = resolveAgentsDeps(r.deps);
    const broken = noProgram(d);
    expect(await rotationTick(broken, T0)).toMatchObject([{ kind: "failed" }]);
    expect(rec(r).stoppedAt).toBeDefined();
    expect(await rotationTick(d, later(15_000))).toMatchObject([
      { kind: "relaunched", old: t1 },
    ]);
  });

  it("stops trying after three failed starts and marks the agent interrupted", async () => {
    const r = await rig();
    await dueAgent(r);
    const d = resolveAgentsDeps(r.deps);
    await rotationTick(d, T0);
    await endSlowly(r);
    const broken = noProgram(d);
    for (const n of [1, 2, 3]) await rotationTick(broken, later(n * 60_000));
    expect(rec(r).restartFailed).toMatchObject({ relaunchTried: true });
    expect(rec(r).relaunchOwed).toBeUndefined();
    expect(await rotationTick(d, later(240_000))).toEqual([]);
  });
});
