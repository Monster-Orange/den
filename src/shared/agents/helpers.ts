
export type HelperStatus = "running" | "idle" | "done" | "failed" | "stopped";

export interface Helper {
  id: string;
  description?: string;
  type?: string;
  model?: string;
  branch?: string;
  worktree?: string;
  background?: boolean;
  depth: number;
  parentId?: string;
  workflow?: { runId: string; name?: string; phase?: string; label?: string };
  earlier?: true;
  status: HelperStatus;
  statusFrom: string;
  startedAt?: number;
  lastActivityAt?: number;
  durationMs?: number;
  lastTool?: string;
}

export interface HelperTranscriptItem {
  at?: number;
  kind: "prompt" | "text" | "tool" | "result" | "note";
  tool?: string;
  text: string;
  error?: boolean;
}

export interface HelperTranscript {
  helper: Helper;
  items: HelperTranscriptItem[];
  omitted: number;
}

export const HELPERS_READ_ONLY_NOTE =
  "Helpers run inside this agent's own session, so Den shows them but can't stop or steer them. To change what they do, tell the agent.";

export interface HelperSettings {
  activeMinutes: number;
  collapseDoneMinutes: number;
  rowMax: number;
  readMaxMb: number;
  factsCacheMb: number;
  refreshSeconds: number;
  listWaitSeconds: number;
  readerRestMs: number;
}

export const HELPER_DEFAULTS: HelperSettings = {
  activeMinutes: 10,
  collapseDoneMinutes: 30,
  rowMax: 4,
  readMaxMb: 64,
  factsCacheMb: 256,
  refreshSeconds: 5,
  listWaitSeconds: 0.25,
  readerRestMs: 2,
};

export interface HelperReadOptions {
  env?: NodeJS.ProcessEnv;
  now?: number;
  settings?: Partial<HelperSettings>;
  agentLive?: boolean;
  liveSince?: number;
  limit?: number;
}

export function sortHelpers(hs: Helper[]): Helper[] {
  const ids = new Set(hs.map((h) => h.id));
  const kids = new Map<string, Helper[]>();
  const roots: Helper[] = [];
  for (const h of hs)
    if (h.parentId && h.parentId !== h.id && ids.has(h.parentId))
      kids.set(h.parentId, [...(kids.get(h.parentId) ?? []), h]);
    else roots.push(h);
  const busy = new Map<string, boolean>();
  const runs = (h: Helper, path = new Set<string>()): boolean => {
    const known = busy.get(h.id);
    if (known !== undefined) return known;
    if (path.has(h.id)) return h.status === "running";
    path.add(h.id);
    const r =
      h.status === "running" ||
      (kids.get(h.id) ?? []).some((k) => runs(k, path));
    path.delete(h.id);
    busy.set(h.id, r);
    return r;
  };
  const live = (h: Helper) => (runs(h) ? 0 : 1);
  const order = (a: Helper, b: Helper) =>
    live(a) - live(b) ||
    (b.startedAt ?? b.lastActivityAt ?? 0) -
      (a.startedAt ?? a.lastActivityAt ?? 0) ||
    a.id.localeCompare(b.id);
  const out: Helper[] = [];
  const seen = new Set<string>();
  const walk = (h: Helper) => {
    if (seen.has(h.id)) return;
    seen.add(h.id);
    out.push(h);
    for (const k of (kids.get(h.id) ?? []).sort(order)) walk(k);
  };
  for (const r of roots.sort(order)) walk(r);
  for (const h of [...hs].sort(order)) if (!seen.has(h.id)) out.push(h);
  return out;
}

export function capHelpers(list: readonly Helper[], n: number): Helper[] {
  const kept = new Set(
    [
      ...list.filter((h) => h.status === "running"),
      ...list.filter((h) => h.status !== "running"),
    ].slice(0, Math.max(0, n)),
  );
  return list.filter((h) => kept.has(h));
}

export function shownDepths(list: readonly Helper[]): Map<string, number> {
  const at = new Map<string, number>();
  for (const h of list)
    at.set(
      h.id,
      h.parentId && at.has(h.parentId) ? at.get(h.parentId)! + 1 : 0,
    );
  return at;
}

export function helperCounts(hs: readonly Helper[]): {
  running: number;
  total: number;
} {
  return {
    running: hs.filter((h) => h.status === "running").length,
    total: hs.length,
  };
}
