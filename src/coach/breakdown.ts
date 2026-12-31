import * as fs from "fs";
import type { AgentRecord } from "../shared/agents/records.js";
import { agentFilesDir, readConversations } from "../shared/agents/records.js";
import { readRotation } from "../shared/agents/rotation.js";
import {
  subagentShare,
  weeklyMetrics,
  type UsageMetrics,
} from "../shared/usage/report.js";
import { subagentModelChangedAt } from "./applies.js";
import { sourceFor, type UsageSource } from "../shared/usage/sources.js";
import type { TranscriptStats } from "../shared/usage/transcript.js";
import type { CoachFinding } from "./findings.js";
import {
  MAX_KEPT_PROMPTS,
  askMetrics,
  keepNewest,
  type AskMetrics,
  type AskStats,
} from "./asks.js";
import type { ConversationWhy } from "../shared/agents/conversation-history.js";
import { mapLimited } from "../shared/map-limited.js";
import { CoachRunError, classifyReadError } from "./run-error.js";

const DAY_MS = 86_400_000;

export interface CoachWindow {
  from: string;
  to: string;
  days: number;
}

export function coachWindow(now: number, days: number): CoachWindow {
  return {
    from: new Date(now - days * DAY_MS).toISOString(),
    to: new Date(now).toISOString(),
    days,
  };
}

export const PER_DAY_METRICS = [
  "calls",
  "cache_read_B",
  "output_M",
  "compactions",
  "polls",
  "denials",
  "prompts",
  "rotations",
] as const;

export type PerDay = Partial<
  Record<`${(typeof PER_DAY_METRICS)[number]}_per_day`, number>
>;

export interface CoachAgentRow {
  agent: string;
  workspace: string;
  persona: string;
  runtime: string;
  why?: string;
  conversations: {
    inWindow: number;
    total: number;
    byWhy: Partial<Record<ConversationWhy, number>>;
    list?: CoachConversation[];
  };
  transcripts: number;
  metrics?: UsageMetrics;
  perDay?: PerDay;
  models?: { main: Record<string, number>; subagent: Record<string, number> };
  current?: { compactions: number; after: number };
  transcriptBytes?: number;
  asks?: { metrics: AskMetrics; stats?: AskStats };
}

export interface CoachReport {
  version: 1;
  ranAt: string;
  window: CoachWindow;
  agents: CoachAgentRow[];
  totals: UsageMetrics;
  totalsPerDay: PerDay;
  cost: { model: string | null; tokens: number };
  judge?: {
    model: string;
    tokens: number;
    items: number;
    skipped: number;
    why?: string[];
  };
  judged_kinds?: string[];
  findings?: CoachFinding[];
  managedFiles?: { missing: number; stale: number; at: string };
}

function sizeOf(file: string): number {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function perDayOf(m: UsageMetrics, days: number): PerDay {
  const out: PerDay = {};
  for (const k of PER_DAY_METRICS) {
    const v = m[k];
    if (typeof v === "number") out[`${k}_per_day`] = round2(v / days);
  }
  return out;
}

function modelsOf(stats: readonly TranscriptStats[]) {
  const main: Record<string, number> = {};
  const subagent: Record<string, number> = {};
  for (const s of stats) {
    if (s.fork) continue;
    const to = s.subagent ? subagent : main;
    for (const [m, n] of Object.entries(s.models)) to[m] = (to[m] ?? 0) + n;
  }
  return { main, subagent };
}

export interface CoachOptions {
  stateDir: string;
  now?: number;
  days: number;
  source?: (runtime: string) => UsageSource | undefined;
  env?: NodeJS.ProcessEnv;
  after?: number;
  sentenceWords?: number;
  progress?: (done: number, total: number) => void;
}

export interface CoachConversation {
  from: string;
  to?: string;
  why: ConversationWhy;
  backfilled?: true;
}

const MAX_LISTED = 50;

const MINE_AT_ONCE = 8;

const SUBAGENT_FILE = /[\\/]subagents[\\/]/;

export { mapLimited };

async function statsSinceModelChange(
  o: CoachOptions,
  rec: AgentRecord,
  src: UsageSource,
  files: readonly string[],
  stats: readonly TranscriptStats[],
  since: number,
): Promise<readonly TranscriptStats[]> {
  const changed = subagentModelChangedAt(o.stateDir, rec);
  if (changed === undefined || changed <= since) return stats;
  return mapLimited(
    files.filter((f) => SUBAGENT_FILE.test(f)),
    MINE_AT_ONCE,
    (f) => src.mine(f, { since: changed }),
  );
}

async function asksOf(
  o: CoachOptions,
  src: UsageSource,
  files: readonly string[],
  since: number,
): Promise<CoachAgentRow["asks"]> {
  const read = src.asks;
  if (!read) return undefined;
  const asks = await mapLimited(
    files.filter((f) => !SUBAGENT_FILE.test(f)),
    MINE_AT_ONCE,
    (f) => read(f, { since, maxWords: o.sentenceWords }),
  );
  const merged: AskStats = {
    asks: asks.flatMap((a) => a.asks),
    sends: asks.flatMap((a) => a.sends),
    received: asks.flatMap((a) => a.received),
    prompts: keepNewest(
      asks.flatMap((a) => a.prompts ?? []),
      MAX_KEPT_PROMPTS,
    ),
    refused: asks.flatMap((a) => a.refused ?? []),
    polls: asks.flatMap((a) => a.polls ?? []),
  };
  return { metrics: askMetrics(asks, o.days), stats: merged };
}

export async function coachBreakdown(
  records: readonly AgentRecord[],
  o: CoachOptions,
): Promise<CoachReport> {
  const now = o.now ?? Date.now();
  const window = coachWindow(now, o.days);
  const since = now - o.days * DAY_MS;
  const pick = o.source ?? sourceFor;
  const agents: CoachAgentRow[] = [];
  const all: TranscriptStats[] = [];
  let rotations = 0;
  o.progress?.(0, records.length);
  const readOne = async (rec: AgentRecord): Promise<void> => {
    const list = readConversations(o.stateDir, rec);
    const inWindow = list.filter((c) => !c.to || Date.parse(c.to) >= since);
    const byWhy: CoachAgentRow["conversations"]["byWhy"] = {};
    for (const c of inWindow) byWhy[c.why] = (byWhy[c.why] ?? 0) + 1;
    const row: CoachAgentRow = {
      agent: rec.id,
      workspace: rec.workspace,
      persona: rec.persona,
      runtime: rec.runtime,
      conversations: {
        inWindow: inWindow.length,
        total: list.length,
        byWhy,
        list: inWindow
          .slice(-MAX_LISTED)
          .reverse()
          .map((c) => ({
            from: c.from,
            ...(c.to ? { to: c.to } : {}),
            why: c.why,
            ...(c.backfilled ? { backfilled: true as const } : {}),
          })),
      },
      transcripts: 0,
    };
    agents.push(row);
    const src = pick(rec.runtime);
    if (!inWindow.length && !src?.agentSessions) {
      row.why = "no conversation in the window";
      return;
    }
    if (!src) {
      row.why = `no usage source reads ${rec.runtime}`;
      return;
    }
    const joined = await src.agentSessions?.(rec, {
      records,
      stateDir: o.stateDir,
      env: o.env,
    });
    const files = joined?.files ?? [
      ...new Set(
        [...new Set(inWindow.map((c) => c.id))].flatMap((id) =>
          src.agentFiles(id, o.env),
        ),
      ),
    ];
    const stats = (
      await mapLimited(files, MINE_AT_ONCE, (f) => src.mine(f, { since }))
    ).filter((s) => s.calls > 0 || s.prompts > 0);
    if (!stats.length) {
      row.why = joined?.why ?? "no conversation in the window";
      return;
    }
    const agentRotations = (rec.rotations ?? []).filter(
      (r) => Date.parse(r.at) >= since,
    ).length;
    rotations += agentRotations;
    const metrics = {
      ...weeklyMetrics(stats, undefined, o.after),
      rotations: agentRotations,
    };
    row.transcripts = stats.length;
    if (joined)
      row.conversations.inWindow = row.conversations.total = stats.length;
    row.transcriptBytes = files.reduce((n, f) => n + sizeOf(f), 0);
    const rot = readRotation(agentFilesDir(o.stateDir, rec.id));
    if (rot && rot.conversation && rot.conversation === rec.resumeToken)
      row.current = { compactions: rot.compactions, after: rot.after };
    const moved = await statsSinceModelChange(o, rec, src, files, stats, since);
    row.metrics = { ...metrics, ...subagentShare(moved) };
    row.perDay = perDayOf(metrics, o.days);
    row.models = {
      main: modelsOf(stats).main,
      subagent: modelsOf(moved).subagent,
    };
    const asks = await asksOf(o, src, files, since);
    if (asks) row.asks = asks;
    all.push(...stats);
  };
  for (const [i, rec] of records.entries()) {
    if (i > 0) o.progress?.(i, records.length);
    try {
      await readOne(rec);
    } catch (e) {
      const err = new CoachRunError(String((e as Error)?.message ?? e));
      err.agentId = rec.id;
      err.reasonCode = classifyReadError(e);
      throw err;
    }
  }
  if (records.length) o.progress?.(records.length, records.length);
  const totals = { ...weeklyMetrics(all, undefined, o.after), rotations };
  return {
    version: 1,
    ranAt: new Date(now).toISOString(),
    window,
    agents,
    totals,
    totalsPerDay: perDayOf(totals, o.days),
    cost: { model: null, tokens: 0 },
  };
}
