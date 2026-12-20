import { afterEach, describe, expect, it } from "@jest/globals";
import { readRecord } from "../../../src/shared/agents/records.js";
import { SERVER_AGENT_ID } from "../../../src/shared/agents/server-agent.js";
import { resolveAgentsDeps, stopAgent } from "../../../src/agents/agent-ops.js";
import {
  checkAgentRestart,
  runAgentRestart,
  type AgentRestartArgs,
  type AgentRestartResult,
} from "../../../src/agents/agent-restart-cli.js";
import { cleanupRigs, type Rig } from "./helpers/rig.js";
import { agents, turn } from "./helpers/stop-rig.js";

afterEach(cleanupRigs);

const lead = { agent: "lead", project: "north" };
const fast = { pollMs: 20, maxMs: 5_000 };
const quiet = async () => false;

async function ready(n: number, ended = true) {
  const { r, ids } = await agents(n);
  const token = (id: string) => readRecord(r.stateDir, id)!.resumeToken!;
  for (const id of ids) turn(r, token(id), ended);
  return { r, ids, token, d: resolveAgentsDeps(r.deps) };
}

const listOf = (ids: string[]) => ({
  agents: ids.map((agent) => ({ agent, reason: `why-${agent}` })),
});

async function checked(
  r: Rig,
  args: Record<string, unknown>,
  who: { agent?: string; project?: string } = lead,
): Promise<AgentRestartArgs> {
  const c = await checkAgentRestart(resolveAgentsDeps(r.deps), args, who);
  if (!c.ok) throw new Error(c.error);
  return c.args;
}

describe("agent_restart: the check", () => {
  it("one batch is one request, with each agent, its reason and its turn", async () => {
    const { r, ids, token, d } = await ready(2);
    turn(r, token(ids[1]), false);
    const c = await checkAgentRestart(d, listOf(ids), lead);
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(c.args.agents.map((a) => a.agent)).toEqual(ids);
    expect(c.params).toEqual({ count: "2", project: "north" });
    expect(
      c.detailKeys
        ?.map((k) => k?.key)
        .filter((k) => k?.startsWith("ap.det.agent_restart.")),
    ).toEqual([
      "ap.det.agent_restart.reason",
      "ap.det.agent_restart.idle",
      "ap.det.agent_restart.reason",
      "ap.det.agent_restart.midturn",
      "ap.det.agent_restart.conversation",
    ]);
  });

  it("another project's agent is refused", async () => {
    const { ids, d } = await ready(1);
    const c = await checkAgentRestart(d, listOf(ids), {
      agent: "lead",
      project: "south",
    });
    expect(c.ok).toBe(false);
  });

  it("an asker in another project can't reach north's agent by naming the project", async () => {
    const { ids, d } = await ready(1);
    const south = { agent: "lead", project: "south" };
    const reason = "x";
    const forms = [
      { agents: [{ agent: ids[0], reason }], project: "north" },
      { agents: [{ agent: ids[0], reason, project: "north" }] },
    ];
    for (const form of forms)
      expect((await checkAgentRestart(d, form, south)).ok).toBe(false);
    expect((await checkAgentRestart(d, forms[0]!, lead)).ok).toBe(true);
  });

  it("one agent listed twice is refused", async () => {
    const { ids, d } = await ready(1);
    const twice = {
      agents: [
        { agent: ids[0], reason: "a" },
        { agent: ids[0], reason: "b" },
      ],
    };
    expect((await checkAgentRestart(d, twice, lead)).ok).toBe(false);
  });

  it("Den's own agent is never named, and each agent needs a reason", async () => {
    const { ids, d } = await ready(1);
    for (const bad of [
      { agents: [{ agent: SERVER_AGENT_ID, reason: "x" }] },
      { agents: [{ agent: ids[0] }] },
      { agents: [] },
    ])
      expect((await checkAgentRestart(d, bad, lead)).ok).toBe(false);
  });
});

describe("agent_restart: the run", () => {
  it("an idle agent restarts on the same conversation", async () => {
    const { r, ids, token, d } = await ready(2);
    const before = ids.map(token);
    const started = r.made.length;
    const out = await runAgentRestart(d, await checked(r, listOf(ids)), {
      ...fast,
      asks: quiet,
    });
    expect(out).toEqual({
      ok: true,
      restarted: ids,
      afterTurn: [],
      notBack: [],
    });
    expect(r.made.length).toBe(started + 2);
    expect(ids.map(token)).toEqual(before);
    for (const id of ids)
      expect(readRecord(r.stateDir, id)?.stoppedAt).toBeUndefined();
  });

  it("a mid-turn agent is not cut off: it restarts when its turn ends", async () => {
    const { r, ids, token, d } = await ready(1, false);
    const started = r.made.length;
    const late: AgentRestartResult[] = [];
    const out = await runAgentRestart(d, await checked(r, listOf(ids)), {
      ...fast,
      asks: quiet,
      onLate: (x) => late.push(x),
    });
    expect(out.afterTurn).toEqual(ids);
    expect(out.restarted).toEqual([]);
    await new Promise((x) => setTimeout(x, 200));
    expect(r.made.length).toBe(started);
    turn(r, token(ids[0]), true);
    for (let i = 0; i < 200 && !late.length; i++)
      await new Promise((x) => setTimeout(x, 25));
    expect(late).toEqual([
      { ok: true, restarted: ids, afterTurn: [], notBack: [] },
    ]);
    expect(r.made.length).toBe(started + 1);
  });

  it("an agent that comes back on a question counts as not back", async () => {
    const { r, ids, d } = await ready(2);
    const out = await runAgentRestart(d, await checked(r, listOf(ids)), {
      ...fast,
      asks: async (id) => id === ids[1],
    });
    expect(out.restarted).toEqual([ids[0]]);
    expect(out.notBack.map((x) => [x.agent, x.code])).toEqual([
      [ids[1], "question"],
    ]);
  });

  it("a stopped agent is not started by a restart", async () => {
    const { r, ids, d } = await ready(1);
    await stopAgent(d, ids[0], "north", { wait: true });
    const started = r.made.length;
    const out = await runAgentRestart(d, await checked(r, listOf(ids)), {
      ...fast,
      asks: quiet,
    });
    expect(out.notBack.map((x) => [x.agent, x.code])).toEqual([
      [ids[0], "stopped"],
    ]);
    expect(r.made.length).toBe(started);
  });

  it("each restart is in the trail with who asked and why", async () => {
    const { r, ids, d } = await ready(2);
    const trail: { agent: string; by: string; reason: string; ok: boolean }[] =
      [];
    await runAgentRestart(d, await checked(r, listOf(ids)), {
      ...fast,
      asks: quiet,
      by: "lead",
      trail: (e) => trail.push(e),
    });
    expect(trail.map((e) => [e.agent, e.by, e.reason, e.ok]).sort()).toEqual(
      ids.map((id) => [id, "lead", `why-${id}`, true]),
    );
  });
});
