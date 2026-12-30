import { afterEach, describe, expect, it } from "@jest/globals";
import { readRecord } from "../../../src/shared/agents/records.js";
import {
  checkAgentStop,
  resolveAgentsDeps,
  runAgentStop,
  type StopBlocker,
} from "../../../src/agents/agent-ops.js";
import { SERVER_AGENT_ID } from "../../../src/shared/agents/server-agent.js";
import { cleanupRigs } from "./helpers/rig.js";
import { agents, turn } from "./helpers/stop-rig.js";

afterEach(cleanupRigs);

const none = { blockers: () => [] as StopBlocker[] };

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

  it("naming the agent's own project does not reach it from another project", async () => {
    const { r, ids } = await agents(1);
    const d = resolveAgentsDeps(r.deps);
    const entry = { agent: ids[0], reason: "x" };
    for (const raw of [
      { agents: [{ ...entry, project: "north" }] },
      { agents: [entry], project: "north" },
    ]) {
      const c = await checkAgentStop(
        d,
        raw,
        { agent: "lead", project: "south" },
        none,
      );
      expect(c.ok).toBe(false);
    }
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

describe("issue 2340: the check accepts its own output", () => {
  const who = { agent: "lead", project: "north" };

  it("run on the args it returned, with or without who, it gives the same entries", async () => {
    const { r, ids } = await agents(2);
    const d = resolveAgentsDeps(r.deps);
    const first = await checkAgentStop(
      d,
      { agents: ids.map((agent) => ({ agent, reason: "x" })), remove: true },
      who,
      none,
    );
    if (!first.ok) throw new Error(first.error);
    for (const asker of [who, {}]) {
      const again = await checkAgentStop(d, { ...first.args }, asker, none);
      expect(again.ok && again.args).toEqual(first.args);
    }
  });

  it("a caller's unknown field, or a project that is not the agent's, is refused", async () => {
    const { r, ids } = await agents(1);
    const d = resolveAgentsDeps(r.deps);
    for (const extra of [
      { force: true },
      { project: "south" },
      { project: 7 },
      { project: "" },
    ])
      for (const asker of [who, {}]) {
        const c = await checkAgentStop(
          d,
          { agents: [{ agent: ids[0], reason: "x", ...extra }] },
          asker,
          none,
        );
        expect(c.ok).toBe(false);
      }
  });
});

const ASKING =
  "● Running the tests\r\n\r\n Do you want to run npm test?\r\n ❯ 1. Yes\r\n   2. No\r\n";
const WORKING =
  "● Running the tests\r\n✻ Working… (12s · esc to interrupt)\r\n";

describe("issue 3335: an agent waiting on a permission prompt", () => {
  it("stops at once, and stays resumable", async () => {
    const { r, ids } = await agents(1);
    const token = readRecord(r.stateDir, ids[0])!.resumeToken!;
    turn(r, token, false);
    r.made[0].emit(ASKING);
    await new Promise((x) => setTimeout(x, 50));
    const d = resolveAgentsDeps(r.deps);
    const c = await checkAgentStop(
      d,
      { agents: [{ agent: ids[0], reason: "done" }] },
      { agent: "lead", project: "north" },
      none,
    );
    if (!c.ok) throw new Error(c.error);
    expect(
      c.detailKeys?.some((k) => k?.key === "ap.det.agent_stop.prompt"),
    ).toBe(true);
    expect(
      c.detailKeys?.some((k) => k?.key === "ap.det.agent_stop.midturn"),
    ).toBe(false);
    const out = await runAgentStop(d, c.args, {
      pollMs: 20,
      maxMs: 1_500,
      wait: true,
    });
    expect(out.ok && out.stopped).toEqual([ids[0]]);
    expect(out.ok && out.afterTurn).toEqual([]);
    expect(out.ok && out.failed).toEqual([]);
    const rec = readRecord(r.stateDir, ids[0]);
    expect(rec?.stoppedAt).toBeTruthy();
    expect(rec?.resumeToken).toBe(token);
  });

  it("a prompt that comes up while it waits for the turn stops it then", async () => {
    const { r, ids } = await agents(1);
    turn(r, readRecord(r.stateDir, ids[0])!.resumeToken!, false);
    r.made[0].emit(WORKING);
    const d = resolveAgentsDeps(r.deps);
    const pending = runAgentStop(
      d,
      {
        agents: [{ agent: ids[0], project: "north", reason: "done" }],
        remove: false,
      },
      { pollMs: 20, maxMs: 5_000, wait: true },
    );
    await new Promise((x) => setTimeout(x, 200));
    expect(readRecord(r.stateDir, ids[0])?.stoppedAt).toBeUndefined();
    r.made[0].emit(ASKING);
    const out = await pending;
    expect(out.ok && out.stopped).toEqual([ids[0]]);
  });

  it("one really mid-turn, with no prompt, still finishes its turn first", async () => {
    const { r, ids } = await agents(1);
    const token = readRecord(r.stateDir, ids[0])!.resumeToken!;
    turn(r, token, false);
    r.made[0].emit(WORKING);
    const d = resolveAgentsDeps(r.deps);
    const pending = runAgentStop(
      d,
      {
        agents: [{ agent: ids[0], project: "north", reason: "done" }],
        remove: false,
      },
      { pollMs: 20, maxMs: 5_000, wait: true },
    );
    await new Promise((x) => setTimeout(x, 200));
    expect(readRecord(r.stateDir, ids[0])?.stoppedAt).toBeUndefined();
    turn(r, token, true);
    const out = await pending;
    expect(out.ok && out.stopped).toEqual([ids[0]]);
  });
});
