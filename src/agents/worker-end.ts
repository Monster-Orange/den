import { agentTurnBusy, leftRunningOf, stopAgent } from "./lifecycle-cli.js";
import type { AgentsResolved } from "./deps-cli.js";
import {
  readRecord,
  writeRecord,
  type AgentRecord,
} from "../shared/agents/records.js";
import type { RotationPolicy } from "../shared/agents/rotation.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import type { SessionInfo } from "../sessions/types.js";
import { ghPrState } from "../github/git/gh-pr-state.js";
import type { PrStateCheck } from "../shared/usage/report.js";

export const WORKER_END_GRACE_MS = 10 * 60_000;
export const WORKER_PR_GAP_MS = 5 * 60_000;
const OVER = new Set(["MERGED", "CLOSED"]);

interface Seen {
  checkedAt: number;
  overSince?: number;
}

const seen = new Map<string, Seen>();

async function lookUp(
  key: string,
  url: string,
  cwd: string,
  now: number,
  prState: PrStateCheck,
): Promise<Seen> {
  const was = seen.get(key);
  if (was && now - was.checkedAt < WORKER_PR_GAP_MS) return was;
  const next: Seen = { checkedAt: now, overSince: was?.overSince };
  seen.set(key, next);
  const got = await prState(url, { cwd });
  const state = typeof got === "string" ? got : got?.state;
  if (OVER.has(state?.trim().toUpperCase() ?? "")) next.overSince ??= now;
  else delete next.overSince;
  return next;
}

export async function endFinishedWorker(
  d: AgentsResolved,
  rec: AgentRecord,
  s: SessionInfo,
  pol: RotationPolicy,
  now: Date,
  prState: PrStateCheck = ghPrState(d.env),
): Promise<boolean> {
  if (pol.standing !== false || !pol.onPrMerged || rec.stoppedAt) return false;
  const url = getRuntime(rec.runtime)?.openedPr?.(rec, d.env);
  if (!url || rec.endedFor === url) return false;
  const key = `${d.stateDir()}\0${rec.id}\0${url}`;
  let pr: Seen;
  try {
    pr = await lookUp(key, url, rec.cwd, now.getTime(), prState);
  } catch {
    return false;
  }
  if (
    pr.overSince === undefined ||
    now.getTime() - pr.overSince < WORKER_END_GRACE_MS
  )
    return false;
  if ((await agentTurnBusy(d, rec, s)) !== false) return false;
  if ((await leftRunningOf(d, rec, s)).length) return false;
  await stopAgent(d, rec.id, rec.workspace, { only: s.ref.id });
  const after = readRecord(d.stateDir(), rec.id);
  if (after) writeRecord(d.stateDir(), { ...after, endedFor: url });
  seen.delete(key);
  return true;
}
