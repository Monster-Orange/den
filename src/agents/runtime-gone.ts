import { readRecord } from "../shared/agents/records.js";
import { getRuntime } from "../shared/agents/runtime.js";
import {
  ensureInteractivePath,
  interactivePathAsked,
  interactivePathFailed,
  refreshShellPaths,
} from "../shared/agents/runtime-search.js";
import type { AgentsResolved } from "./deps-cli.js";
import {
  detectRuntime,
  interactiveSearch,
  syncCatalog,
} from "./personas-cli.js";

export const GONE_AFTER_MS = 60_000;

const missingSince = new Map<string, number>();

async function surelyMissing(
  d: AgentsResolved,
  agent: string,
): Promise<string | null> {
  try {
    const rec = readRecord(d.stateDir(), agent);
    if (!rec) return null;
    syncCatalog(d);
    const rt = getRuntime(rec.runtime);
    if (!rt) return null;
    await interactiveSearch(d, [rt], rec.workspace);
    if (interactivePathAsked()) await ensureInteractivePath();
    if (detectRuntime(d, rt, rec.workspace).available) return null;
    if (interactivePathFailed()) return null;
    return [d.stateDir(), agent, rec.session.id, rec.stoppedAt].join();
  } catch {
    return null;
  }
}

export async function runtimeGone(
  d: AgentsResolved,
  agent: string,
): Promise<boolean> {
  const key = await surelyMissing(d, agent);
  if (!key) {
    for (const k of missingSince.keys())
      if (k.startsWith(`${d.stateDir()},${agent},`)) missingSince.delete(k);
    return false;
  }
  const first = missingSince.get(key);
  if (first === undefined) missingSince.set(key, Date.now());
  if (first === undefined || Date.now() - first < GONE_AFTER_MS) return false;
  await refreshShellPaths({
    env: d.env,
    timeoutMs: d.shellPathTimeoutSeconds() * 1000,
  });
  return (await surelyMissing(d, agent)) === key;
}
