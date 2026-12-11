import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { noteCompaction } from "../../../src/shared/agents/rotation.js";
import { setRotateValue } from "../../../src/shared/agents/rotate-settings.js";
import { noteAsked } from "../../../src/shared/agents/rotation.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import {
  resolveAgentsDeps,
  rotationSettings,
  rotationTick,
  type AgentsResolved,
} from "../../../src/agents/agent-ops.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { GOOD_HANDOFF } from "./helpers/handoff.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const rec = (r: Rig, id: string) => readRecord(r.stateDir, id)!;

async function started(
  r: Rig,
  standing: boolean,
  hooks = true,
): Promise<string> {
  const packs = path.join(r.dir, "personas");
  fs.mkdirSync(packs, { recursive: true });
  fs.writeFileSync(
    path.join(packs, "planner.md"),
    `---\nname: planner\nstanding: ${standing}\nden_hooks: ${hooks}\n---\nYou plan.\n`,
  );
  r.config.personaPacks = ["personas"];
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: path.join(r.dir, "cc") };
  r.deps.stopWaitMs = 2000;
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  for (const pty of r.made) {
    const kill = pty.kill.bind(pty);
    pty.kill = (sig: string) => {
      kill(sig);
      setTimeout(() => pty.exit(0), 10);
    };
  }
  const c = await connectHost(sessionPaths(r.stateDir).socket);
  c.write(rec(r, "planner").session.id, Buffer.from("plan\r"));
  await settle();
  c.close();
  return rec(r, "planner").resumeToken!;
}

const mtimes: Record<string, Date> = {};
function turn(r: Rig, busy: boolean, cacheRead: number): void {
  const dir = path.join(r.dir, "cc", "projects", "p");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${rec(r, "planner").resumeToken}.jsonl`);
  const first = JSON.stringify({
    type: "assistant",
    message: { usage: { input_tokens: 10, cache_read_input_tokens: 30_000 } },
  });
  fs.writeFileSync(
    file,
    `${first}\n${JSON.stringify({
      type: "assistant",
      message: {
        stop_reason: busy ? "tool_use" : "end_turn",
        content: [{ type: "text", text: "ok" }],
        usage: { input_tokens: 10, cache_read_input_tokens: cacheRead },
      },
    })}\n`,
  );
  const t = (mtimes[file] ??= new Date(Date.now()));
  fs.utimesSync(file, t, t);
}

const sent: string[] = [];
const send = async (
  _d: AgentsResolved,
  _s: string,
  _rt: string,
  text: string,
) => {
  sent.push(text);
  return true;
};

const T0 = new Date("2026-11-10T12:00:00.000Z");

describe("rotationTick on context size", () => {
  it("asks a standing agent over the limit, but only between turns", async () => {
    const r = await rig();
    await started(r, true);
    const d = resolveAgentsDeps(r.deps);
    turn(r, true, 200_000);
    expect(await rotationTick(d, T0, { send })).toEqual([]);
    turn(r, false, 200_000);
    const ev = await rotationTick(d, T0, { send });
    expect(ev).toMatchObject([{ kind: "asked", agent: "planner" }]);
  });

  it("leaves one under the limit alone", async () => {
    const r = await rig();
    await started(r, true);
    turn(r, false, 100_000);
    expect(await rotationTick(resolveAgentsDeps(r.deps), T0, { send })).toEqual(
      [],
    );
  });

  it("never rotates a worker", async () => {
    const r = await rig();
    await started(r, false);
    turn(r, false, 900_000);
    expect(await rotationTick(resolveAgentsDeps(r.deps), T0, { send })).toEqual(
      [],
    );
  });

  it("leaves a standing agent with Den's hooks off alone", async () => {
    const r = await rig();
    await started(r, true, false);
    turn(r, false, 900_000);
    expect(await rotationTick(resolveAgentsDeps(r.deps), T0, { send })).toEqual(
      [],
    );
  });

  it("rotates a Hub group member that has no standing flag", async () => {
    const r = await rig();
    await started(r, false);
    turn(r, false, 200_000);
    const groups = async () => ({
      state: "ok",
      groups: [{ lead: { agentId: "planner", here: true }, members: [] }],
    });
    expect(
      await rotationTick(resolveAgentsDeps(r.deps), T0, { send, groups }),
    ).toMatchObject([{ kind: "asked" }]);
  });

  it("still rotates a worker after 3 compactions", async () => {
    const r = await rig();
    await started(r, false);
    turn(r, false, 10);
    const files = path.join(r.stateDir, "agent-files", "planner");
    for (let i = 0; i < 3; i++)
      noteCompaction(files, { session_id: rec(r, "planner").resumeToken }, 3);
    expect(
      await rotationTick(resolveAgentsDeps(r.deps), T0, { send }),
    ).toMatchObject([{ kind: "asked" }]);
  });

  it("says where the two new values came from", async () => {
    const r = await rig();
    await started(r, true);
    setRotateValue(r.stateDir, "install", undefined, "daily_hour", 4);
    const d = resolveAgentsDeps(r.deps);
    expect(
      Object.keys(rotationSettings(d, "planner").effective!.from!),
    ).toEqual(expect.arrayContaining(["after_context_tokens", "daily_hour"]));
  });

  it("relaunches from the handoff and gives the reason", async () => {
    const r = await rig();
    const t1 = await started(r, true);
    turn(r, false, 200_000);
    fs.writeFileSync(
      path.join(r.stateDir, "agent-files", "planner", "handoff.md"),
      GOOD_HANDOFF,
    );
    const ev = await rotationTick(resolveAgentsDeps(r.deps), T0, { send });
    expect(ev).toEqual([expect.objectContaining({ kind: "relaunched" })]);
    expect(rec(r, "planner").resumeToken).not.toBe(t1);
    expect(rec(r, "planner").rotations?.[0]).toMatchObject({
      reason: "context",
    });
  });

  it("rings the bell once a queued relaunch is back (issue 2488)", async () => {
    const r = await rig();
    await started(r, true);
    turn(r, false, 200_000);
    const files = path.join(r.stateDir, "agent-files", "planner");
    noteAsked(files, T0, true);
    fs.writeFileSync(path.join(files, "handoff.md"), GOOD_HANDOFF);
    await rotationTick(resolveAgentsDeps(r.deps), T0, { send });
    expect(
      new NotificationStore(r.stateDir)
        .list()
        .filter((n) => n.msg?.key === "bell.m.handoffRelaunched"),
    ).toHaveLength(1);
  });

  it("rotates with compaction rotation off", async () => {
    const r = await rig();
    await started(r, true);
    setRotateValue(
      r.stateDir,
      "install",
      undefined,
      "after_compactions",
      "never",
    );
    turn(r, false, 200_000);
    expect(
      await rotationTick(resolveAgentsDeps(r.deps), T0, { send }),
    ).toMatchObject([{ kind: "asked" }]);
  });
});
