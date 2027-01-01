import * as fs from "fs";
import * as path from "path";
import type { Span } from "./turns.js";

export interface Wait {
  id: string;
  agent: string;
  span: Span;
}

const read = (file: string): string | null => {
  try {
    return fs.readFileSync(file, "utf-8");
  } catch {
    return null;
  }
};

const agentOf = (s: unknown): string | null =>
  /(?:^|[\s·])agent:([\w.-]+)$/.exec(String(s ?? ""))?.[1] ?? null;

interface HeldFile {
  items?: Record<string, unknown>[];
  ended?: Record<string, unknown>[];
}

function heldRows(stateDir: string): Record<string, unknown>[] | null {
  const text = read(path.join(stateDir, "held-writes.json"));
  if (!text) return [];
  try {
    const file = JSON.parse(text) as HeldFile;
    return [...(file.items ?? []), ...(file.ended ?? [])];
  } catch {
    return null;
  }
}

export function heldWaits(stateDir: string): Wait[] | null {
  const rows = heldRows(stateDir);
  if (!rows) return null;
  return rows.flatMap((a) => {
    const agent = agentOf(a.actor);
    const from = a.requestedAt;
    const to = a.decidedAt;
    if (!agent || typeof from !== "number" || typeof to !== "number") return [];
    if (!["done", "denied", "running"].includes(String(a.state))) return [];
    if (String(a.decidedBy ?? "").startsWith("auto:")) return [];
    return [{ id: String(a.id), agent, span: [from, to] as Span }];
  });
}

export function queueWaits(
  gateDir: string,
  stateDir: string,
): { since: number; waits: Wait[] } {
  const asked = new Map<string, { agent: string; at: number }>();
  const waits: Wait[] = [];
  let since = Infinity;
  const own = path.resolve(stateDir);
  for (const line of (read(path.join(gateDir, "events.jsonl")) ?? "").split(
    "\n",
  )) {
    if (!line) continue;
    let r: Record<string, unknown>;
    try {
      r = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    const at = Date.parse(String(r.at));
    if (!Number.isFinite(at)) continue;
    since = Math.min(since, at);
    if (typeof r.install === "string" && path.resolve(r.install) !== own)
      continue;
    const id = String(r.id);
    const agent = agentOf(r.actor ?? r.who);
    if (r.event === "asked" && agent) asked.set(id, { agent, at });
    if (r.event !== "granted") continue;
    const a = asked.get(id);
    if (a) waits.push({ id, agent: a.agent, span: [a.at, at] });
    asked.delete(id);
  }
  return { since, waits };
}

export function outside(gap: Span, waits: Span[]): number {
  let [from] = gap;
  let free = 0;
  for (const [a, b] of [...waits].sort((x, y) => x[0] - y[0])) {
    if (b <= from || a >= gap[1]) continue;
    free += Math.max(0, a - from);
    from = Math.max(from, b);
  }
  return free + Math.max(0, gap[1] - from);
}
