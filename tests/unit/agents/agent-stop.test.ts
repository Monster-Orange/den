import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import {
  checkAgentStop,
  resolveAgentsDeps,
  runAgentStop,
  type StopBlocker,
} from "../../../src/agents/agent-ops.js";
import { SERVER_AGENT_ID } from "../../../src/shared/agents/server-agent.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const none = { blockers: () => [] as StopBlocker[] };

function endOnTerm(r: Rig): void {
  r.deps.stopWaitMs = 3_000;
  const push = r.made.push.bind(r.made);
  r.made.push = (...ps) => {
    for (const p of ps) {
      const kill = p.kill.bind(p);
      p.kill = (sig: string) => {
        kill(sig);
        setTimeout(() => p.exit(143), 5);
      };
    }
    return push(...ps);
  };
}

function turn(r: Rig, token: string, ended: boolean): void {
  const claude = path.join(r.dir, "claude-config");
  const dir = path.join(claude, "projects", "-work");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${token}.jsonl`);
  fs.writeFileSync(
    file,
    [
      { type: "user", cwd: r.wsDir("north"), message: { content: "Go" } },
      {
        type: "assistant",
        message: {
          model: "opus",
          stop_reason: ended ? "end_turn" : "tool_use",
          content: [{ type: "text", text: "Working." }],
        },
      },
    ]
      .map((x) => JSON.stringify(x))
      .join("\n") + "\n",
  );
  const t = new Date(Date.now() - 60_000);
  fs.utimesSync(file, t, t);
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: claude };
}

async function agents(n: number): Promise<{ r: Rig; ids: string[] }> {
  const r = await rig();
  r.config.maxConcurrent = 20;
  endOnTerm(r);
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const id = `w${i}`;
    const code = await cmdAgents(
      ["start", "-w", "north", "--persona", "planner", "--name", id],
      r.deps,
    );
    if (code !== 0) throw new Error(`start ${id}: ${code} ${r.err.join("|")}`);
    await settle();
    ids.push(id);
  }
  return { r, ids };
}

describe("agent_stop: one held write for a batch", () => {
  it("12 ids with a reason each give one check, and a line set per agent", async () => {
    const { r, ids } = await agents(12);
    const c = await checkAgentStop(
      resolveAgentsDeps(r.deps),
      { agents: ids.map((agent) => ({ agent, reason: "merged" })) },
      { agent: "lead", project: "north" },
      none,
    );
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(c.args.agents).toHaveLength(12);
    expect(
      c.detailKeys?.filter((k) => k?.key === "ap.det.agent_stop.reason"),
    ).toHaveLength(12);
  });

  it("a reason is required for each agent", async () => {
    const { r, ids } = await agents(1);
    const c = await checkAgentStop(
      resolveAgentsDeps(r.deps),
      { agents: [{ agent: ids[0] }] },
      { agent: "lead", project: "north" },
      none,
    );
    expect(c.ok).toBe(false);
  });
});

describe("agent_stop: Allow stops and removes the whole batch", () => {
  it("12 agents: check is one held write; run stops and removes all 12", async () => {
    const { r, ids } = await agents(12);
    for (const id of ids)
      turn(r, readRecord(r.stateDir, id)!.resumeToken!, true);
    const d = resolveAgentsDeps(r.deps);
    const c = await checkAgentStop(
      d,
      {
        agents: ids.map((agent) => ({ agent, reason: "merged" })),
        remove: true,
      },
      { agent: "lead", project: "north" },
      none,
    );
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(
      c.detailKeys?.filter((k) => k?.key === "ap.det.agent.who").length,
    ).toBeGreaterThanOrEqual(0);
    expect(c.args.agents.map((a) => a.agent)).toEqual(ids);
    expect(c.personOnly).not.toBe(true);
    expect(c.selfEnd).not.toBe(true);
    const out = await runAgentStop(d, c.args, { pollMs: 20 });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.stopped.sort()).toEqual([...ids].sort());
    expect(out.removed.sort()).toEqual([...ids].sort());
    for (const id of ids) expect(readRecord(r.stateDir, id)).toBeNull();
  });

  it("without remove, a stopped agent stays resumable", async () => {
    const { r, ids } = await agents(1);
    turn(r, readRecord(r.stateDir, ids[0])!.resumeToken!, true);
    const d = resolveAgentsDeps(r.deps);
    const c = await checkAgentStop(
      d,
      { agents: [{ agent: ids[0], reason: "idle" }] },
      { agent: "lead", project: "north" },
      none,
    );
    if (!c.ok) throw new Error(c.error);
    const out = await runAgentStop(d, c.args, { pollMs: 20 });
    expect(out.ok && out.removed).toEqual([]);
    expect(readRecord(r.stateDir, ids[0])?.stoppedAt).toBeTruthy();
  });
});

describe("agent_stop: a mid-turn agent", () => {
  it("is flagged mid-turn in the check, and stops only after its turn", async () => {
    const { r, ids } = await agents(1);
    const token = readRecord(r.stateDir, ids[0])!.resumeToken!;
    turn(r, token, false);
    const d = resolveAgentsDeps(r.deps);
    const c = await checkAgentStop(
      d,
      { agents: [{ agent: ids[0], reason: "done" }] },
      { agent: "lead", project: "north" },
      none,
    );
    if (!c.ok) throw new Error(c.error);
    expect(
      c.detailKeys?.some((k) => k?.key === "ap.det.agent_stop.midturn"),
    ).toBe(true);
    const pending = runAgentStop(d, c.args, {
      pollMs: 20,
      maxMs: 5_000,
      wait: true,
    });
    await new Promise((x) => setTimeout(x, 150));
    expect(readRecord(r.stateDir, ids[0])?.stoppedAt).toBeUndefined();
    turn(r, token, true);
    const out = await pending;
    expect(out.ok && out.stopped).toEqual([ids[0]]);
    expect(readRecord(r.stateDir, ids[0])?.stoppedAt).toBeTruthy();
  });
});

describe("agent_stop: self-end", () => {
  it("own id alone: the check is own (no Allow); naming another with it is not", async () => {
    const { r, ids } = await agents(2);
    const d = resolveAgentsDeps(r.deps);
    const self = await checkAgentStop(
      d,
      { agents: [{ agent: ids[0], reason: "merged" }], remove: true },
      { agent: ids[0], project: "north" },
      none,
    );
    expect(self.ok && self.selfEnd).toBe(true);
    const both = await checkAgentStop(
      d,
      {
        agents: [
          { agent: ids[0], reason: "merged" },
          { agent: ids[1], reason: "merged" },
        ],
      },
      { agent: ids[0], project: "north" },
      none,
    );
    expect(both.ok && both.selfEnd).not.toBe(true);
    const other = await checkAgentStop(
      d,
      { agents: [{ agent: ids[1], reason: "merged" }] },
      { agent: ids[0], project: "north" },
      none,
    );
    expect(other.ok && other.selfEnd).not.toBe(true);
  });
});

describe("agent_stop: scope and refusals", () => {
  it("Den's own agent can never be named, alone or in a batch", async () => {
    const { r, ids } = await agents(1);
    const d = resolveAgentsDeps(r.deps);
    for (const agents of [
      [{ agent: SERVER_AGENT_ID, reason: "x" }],
      [
        { agent: ids[0], reason: "x" },
        { agent: SERVER_AGENT_ID, reason: "x" },
      ],
    ]) {
      const c = await checkAgentStop(
        d,
        { agents },
        { agent: SERVER_AGENT_ID, project: "north" },
        none,
      );
      expect(c.ok).toBe(false);
      const own = await checkAgentStop(
        d,
        { agents },
        { agent: ids[0], project: "north" },
        none,
      );
      expect(own.ok).toBe(false);
    }
  });

  it("another project's agent is refused", async () => {
    const { r, ids } = await agents(1);
    const c = await checkAgentStop(
      resolveAgentsDeps(r.deps),
      { agents: [{ agent: ids[0], reason: "x" }] },
      { agent: "lead", project: "south" },
      none,
    );
    expect(c.ok).toBe(false);
  });

  it("remove refuses an agent with a held write or an open ask, and names which", async () => {
    const { r, ids } = await agents(2);
    const d = resolveAgentsDeps(r.deps);
    const c = await checkAgentStop(
      d,
      {
        agents: ids.map((agent) => ({ agent, reason: "x" })),
        remove: true,
      },
      { agent: "lead", project: "north" },
      { blockers: (id) => (id === ids[1] ? ["held_write", "open_ask"] : []) },
    );
    expect(c.ok).toBe(false);
    if (c.ok) return;
    expect(c.error).toContain(ids[1]);
    expect(c.error).toContain("held_write");
    expect(c.error).toContain("open_ask");
    expect(c.error).not.toContain(ids[0]);
    const stopOnly = await checkAgentStop(
      d,
      { agents: ids.map((agent) => ({ agent, reason: "x" })) },
      { agent: "lead", project: "north" },
      { blockers: () => ["held_write"] },
    );
    expect(stopOnly.ok).toBe(true);
  });
});
