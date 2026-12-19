import type { AgentRecord } from "../shared/agents/records.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import { withClient } from "../sessions/sessions-command.js";
import {
  agentJobDetail,
  agentTurnBusy,
  liveSince,
  restartAgent,
  restartWaitOf,
} from "./lifecycle-cli.js";
import { AgentError, type AgentsResolved } from "./deps-cli.js";
import { agentRecord } from "./import-create-cli.js";
import { sessionOf } from "./start-cli.js";
import { helperSettings } from "./rows-cli.js";

export type RestartState = "now" | "turn" | "job" | "unknown";
export interface RestartPlan {
  id: string;
  workspace: string;
  state: RestartState;
  job?: { command: string; minutes: number };
}
export interface RestartOutcome {
  id: string;
  workspace: string;
  outcome: "restarted" | "job" | "timedOut" | "failed";
  job?: { command: string; minutes: number };
  minutes?: number;
  error?: string;
}

async function helpersRunning(
  d: AgentsResolved,
  rec: AgentRecord,
): Promise<boolean> {
  const live = await withClient(d, async (c) => {
    const s = sessionOf(await c.list(), rec);
    return s && !s.exited ? s : null;
  });
  if (!live) return false;
  const since = liveSince(live, rec);
  try {
    return (
      getRuntime(rec.runtime)?.helpers?.(rec, {
        env: d.env,
        settings: helperSettings(d),
        agentLive: true,
        ...(since !== undefined ? { liveSince: since } : {}),
      }) ?? []
    ).some((h) => !h.earlier && h.status === "running");
  } catch {
    return false;
  }
}

export async function restartStateOf(
  d: AgentsResolved,
  id: string,
  ws: string,
  o: { waitHelpers?: boolean } = {},
): Promise<RestartPlan> {
  const rec = agentRecord(d, id, ws);
  const base = { id: rec.id, workspace: rec.workspace };
  const live = await withClient(d, async (c) => {
    const s = sessionOf(await c.list(), rec);
    return s && !s.exited ? s : null;
  });
  if (!live) return { ...base, state: "now" };
  const turn = await agentTurnBusy(d, rec, live).catch(() => null);
  if (turn === null && !rec.accountHeld)
    return { ...base, state: "unknown" };
  if (turn) return { ...base, state: "turn" };
  const job = await agentJobDetail(d, rec, live.pid).catch(() => null);
  if (job) return { ...base, state: "job", job };
  if (o.waitHelpers && (await helpersRunning(d, rec)))
    return { ...base, state: "turn" };
  return { ...base, state: "now" };
}

export function restartOutcomeOf(
  id: string,
  workspace: string,
  e: unknown,
  waitedMs: number,
): RestartOutcome {
  const err = e as AgentError;
  if (err?.code === "job_running" && err.job)
    return {
      id,
      workspace,
      outcome: "job",
      job: { command: err.job.command ?? "", minutes: err.job.minutes },
    };
  if (err?.code === "still_busy")
    return {
      id,
      workspace,
      outcome: "timedOut",
      minutes: Math.round(waitedMs / 60_000),
    };
  return {
    id,
    workspace,
    outcome: "failed",
    error: e instanceof Error ? e.message : String(e),
  };
}

export async function restartMany(
  d: AgentsResolved,
  agents: readonly { id: string; workspace: string }[],
  o: {
    pollMs?: number;
    maxMs?: number;
    onDone?: (r: RestartOutcome) => void;
    slot?: (id: string, workspace: string) => Promise<() => void>;
    stateOf?: typeof restartStateOf;
    restart?: typeof restartAgent;
    waitHelpers?: boolean;
  } = {},
): Promise<RestartPlan[]> {
  const plan: RestartPlan[] = [];
  const waited = o.maxMs ?? restartWaitOf(d);
  const stateOf = o.stateOf ?? restartStateOf;
  const restart = o.restart ?? restartAgent;
  for (const a of agents) {
    let p: RestartPlan;
    try {
      p = await stateOf(d, a.id, a.workspace, {
        ...(o.waitHelpers ? { waitHelpers: true } : {}),
      });
    } catch {
      p = { id: a.id, workspace: a.workspace, state: "unknown" };
    }
    plan.push(p);
    if (p.state !== "now" && p.state !== "turn") continue;
    const base = { id: p.id, workspace: p.workspace };
    void restart(d, p.id, p.workspace, "after-turn", {
      ...(o.pollMs !== undefined ? { pollMs: o.pollMs } : {}),
      ...(o.maxMs !== undefined ? { maxMs: o.maxMs } : {}),
      jobStops: true,
      ...(o.waitHelpers
        ? { alsoBusy: () => helpersRunning(d, agentRecord(d, p.id)) }
        : {}),
      ...(o.slot ? { slot: () => o.slot!(p.id, p.workspace) } : {}),
    }).then(
      () => o.onDone?.({ ...base, outcome: "restarted" }),
      (e: unknown) =>
        o.onDone?.(restartOutcomeOf(p.id, p.workspace, e, waited)),
    );
  }
  return plan;
}
