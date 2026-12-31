import type {
  AgentOutcome,
  AgentRecord,
  AgentUsage,
} from "../agents/records.js";
import { sourceFor, type UsageSource } from "./sources.js";
import type { TranscriptStats } from "./transcript.js";

export interface AgentUsageRow {
  agent: string;
  workspace: string;
  persona: string;
  runtime: string;
  why?: string;
  transcripts: number;
  usage?: AgentUsage;
  outcome?: AgentOutcome;
  attributed: boolean;
  compactions?: number;
  rotations: number;
}

export function sumUsage(stats: readonly TranscriptStats[]): AgentUsage {
  const u: AgentUsage = {
    calls: 0,
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    compactions: 0,
  };
  for (const s of stats) {
    u.calls += s.calls;
    u.input += s.tokens.input;
    u.output += s.tokens.output;
    u.cacheRead += s.tokens.cacheRead;
    u.cacheWrite += s.tokens.cacheWrite;
    u.compactions += s.compactions;
  }
  return u;
}

export function outcomeOf(
  rec: AgentRecord,
  stats: readonly TranscriptStats[],
): AgentOutcome {
  const own = stats.filter((s) => !s.subagent);
  const all = own.length ? own : stats;
  const firsts = all
    .map((s) => s.first)
    .filter((x): x is number => x !== undefined);
  const lasts = all
    .map((s) => s.last)
    .filter((x): x is number => x !== undefined);
  const out: AgentOutcome = {};
  if (firsts.length && lasts.length)
    out.wallClockMs = Math.max(...lasts) - Math.min(...firsts);
  else {
    const start = Date.parse(rec.startedAt);
    const end = Date.parse(
      rec.stoppedAt ?? rec.endedAt ?? rec.interruptedAt ?? "",
    );
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start)
      out.wallClockMs = end - start;
  }
  const pr = [...all].reverse().find((s) => s.prOpened)?.prOpened;
  if (pr) out.prOpened = pr;
  const tested = all
    .filter((s) => s.testsGreen !== undefined)
    .sort((a, b) => (a.last ?? 0) - (b.last ?? 0));
  if (tested.length) out.testsGreen = tested[tested.length - 1].testsGreen;
  return out;
}

export type PrStateAnswer = string | { state: string; number?: number };

export type PrStateCheck = (
  ref: string,
  o: { repo?: string; cwd: string },
) => Promise<PrStateAnswer | undefined>;

async function mergeVerified(
  rec: AgentRecord,
  stats: readonly TranscriptStats[],
  outcome: AgentOutcome,
  prState?: PrStateCheck,
): Promise<string | undefined> {
  if (!prState) return undefined;
  const seen = new Set<string>();
  for (const c of stats.flatMap((s) => s.prMerges)) {
    const ref = c.ref || outcome.prOpened || "";
    const key = `${c.repo ?? ""} ${ref}`;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const st = await prState(ref, {
        ...(c.repo ? { repo: c.repo } : {}),
        cwd: rec.cwd,
      });
      const state = typeof st === "string" ? st : st?.state;
      if (state?.trim().toUpperCase() !== "MERGED") continue;
      const n = typeof st === "object" ? st.number : undefined;
      const key = ref || (Number.isInteger(n) && n! > 0 ? String(n) : "");
      if (key) return key;
    } catch {
      /* empty */
    }
  }
  return undefined;
}

export async function agentUsage(
  records: readonly AgentRecord[],
  opts: {
    env?: NodeJS.ProcessEnv;
    source?: (runtime: string) => UsageSource | undefined;
    prState?: PrStateCheck;
    stateDir?: string;
    records?: readonly AgentRecord[];
  } = {},
): Promise<AgentUsageRow[]> {
  const pick = opts.source ?? sourceFor;
  const rows: AgentUsageRow[] = [];
  for (const rec of records) {
    const base = {
      agent: rec.id,
      workspace: rec.workspace,
      persona: rec.persona,
      runtime: rec.runtime,
      rotations: rec.rotations?.length ?? 0,
    };
    const src = pick(rec.runtime);
    if (!src) {
      rows.push({
        ...base,
        why: `no usage source reads ${rec.runtime}`,
        transcripts: 0,
        attributed: false,
      });
      continue;
    }
    const joined = await src.agentSessions?.(rec, {
      records: opts.records ?? records,
      stateDir: opts.stateDir,
      env: opts.env,
    });
    if (!joined && !rec.resumeToken) {
      rows.push({
        ...base,
        why: "no conversation id to join on",
        transcripts: 0,
        attributed: false,
      });
      continue;
    }
    const files =
      joined?.files ?? src.agentFiles(rec.resumeToken ?? "", opts.env);
    const stats = await Promise.all(files.map((f) => src.mine(f)));
    if (!stats.length) {
      rows.push({
        ...base,
        why: joined?.why ?? "no transcript found",
        transcripts: 0,
        attributed: false,
      });
      continue;
    }
    const usage = sumUsage(stats);
    const outcome = outcomeOf(rec, stats);
    const confirmed =
      rec.outcome?.prMerged && rec.outcome.prMergeConfirmed
        ? rec.outcome.prMergeConfirmed
        : await mergeVerified(rec, stats, outcome, opts.prState);
    if (confirmed) {
      outcome.prMerged = true;
      outcome.prMergeConfirmed = confirmed;
    }
    rows.push({
      ...base,
      transcripts: files.length,
      usage,
      outcome,
      compactions: usage.compactions,
      attributed: usage.calls > 0 && outcome.wallClockMs !== undefined,
    });
  }
  return rows;
}

export function attributedPct(rows: readonly AgentUsageRow[]): number {
  if (!rows.length) return 0;
  return Math.round(
    (100 * rows.filter((r) => r.attributed).length) / rows.length,
  );
}

export interface UsageMetrics {
  calls: number;
  cache_read_B: number;
  output_M: number;
  avg_context_k_main: number;
  top15_share_pct: number;
  reread_share_pct: number;
  compactions: number;
  polls: number;
  denials: number;
  tool_error_pct: number;
  prompts: number;
  correction_pct: number;
  subagent_opus_pct: number;
  fork_opus_calls?: number;
  attributed_pct?: number;
  long_session_context_k: number;
  never_ending_reread_pct: number;
  rotations?: number;
}

export function contextPerCall(s: TranscriptStats): number {
  const t = s.tokens.input + s.tokens.cacheRead + s.tokens.cacheWrite;
  return s.calls ? t / s.calls : 0;
}

export function isNeverEnding(s: TranscriptStats, after: number): boolean {
  return !s.subagent && s.compactions > after;
}

const round = (n: number, d = 0) => {
  const f = 10 ** d;
  return Math.round(n * f) / f;
};

export function subagentShare(stats: readonly TranscriptStats[]) {
  let total = 0;
  let opus = 0;
  let forkOpus = 0;
  for (const s of stats)
    if (s.subagent)
      for (const [m, n] of Object.entries(s.models)) {
        const dear = m.includes("opus");
        if (s.fork) {
          if (dear) forkOpus += n;
          continue;
        }
        total += n;
        if (dear) opus += n;
      }
  return {
    subagent_opus_pct: round((100 * opus) / Math.max(1, total)),
    fork_opus_calls: forkOpus,
  };
}

export function weeklyMetrics(
  stats: readonly TranscriptStats[],
  agents?: readonly AgentUsageRow[],
  after = 3,
): UsageMetrics {
  const sum = (
    xs: readonly TranscriptStats[],
    f: (s: TranscriptStats) => number,
  ) => xs.reduce((a, s) => a + f(s), 0);
  const calls = sum(stats, (s) => s.calls);
  const reads = sum(stats, (s) => s.tokens.cacheRead);
  const writes = sum(stats, (s) => s.tokens.cacheWrite);
  const out = sum(stats, (s) => s.tokens.output);
  const main = stats.filter((s) => !s.subagent);
  const mainCalls = sum(main, (s) => s.calls);
  const top15 = [...main]
    .sort((a, b) => b.tokens.cacheRead - a.tokens.cacheRead)
    .slice(0, 15);
  const tools = sum(stats, (s) =>
    Object.values(s.tools).reduce((a, b) => a + b, 0),
  );
  const errors = sum(stats, (s) =>
    Object.values(s.toolErrors).reduce((a, b) => a + b, 0),
  );
  const sub = subagentShare(stats);
  const prompts = sum(stats, (s) => s.prompts);
  const m: UsageMetrics = {
    calls,
    cache_read_B: round(reads / 1e9, 2),
    output_M: round(out / 1e6, 1),
    avg_context_k_main: round(
      sum(main, (s) => s.tokens.cacheRead) / Math.max(1, mainCalls) / 1e3,
    ),
    top15_share_pct: round(
      (100 * sum(top15, (s) => s.tokens.cacheRead)) / Math.max(1, reads),
    ),
    reread_share_pct: round(
      (100 * reads * 0.1) / Math.max(1, reads * 0.1 + writes * 1.25 + out * 5),
    ),
    compactions: sum(stats, (s) => s.compactions),
    polls: sum(stats, (s) => s.polls),
    denials: sum(stats, (s) => s.denials),
    tool_error_pct: round((100 * errors) / Math.max(1, tools), 1),
    prompts,
    correction_pct: round(
      (100 * sum(stats, (s) => s.corrections)) / Math.max(1, prompts),
      1,
    ),
    ...sub,
    long_session_context_k: round(
      Math.max(0, ...main.map(contextPerCall)) / 1e3,
    ),
    never_ending_reread_pct: round(
      (100 *
        sum(
          main.filter((s) => isNeverEnding(s, after)),
          (s) => s.tokens.cacheRead,
        )) /
        Math.max(1, reads),
    ),
  };
  if (agents) {
    m.attributed_pct = attributedPct(agents);
    m.rotations = agents.reduce((a, r) => a + r.rotations, 0);
  }
  return m;
}

const BETTER_HIGH = new Set(["attributed_pct"]);
const CONTEXT = new Set(["calls", "output_M", "prompts", "rotations"]);

export function renderReport(
  m: UsageMetrics,
  date: string,
  prev?: { date: string; metrics: Partial<UsageMetrics> },
): string {
  const lines = [`# Agent usage, week to ${date}`, ""];
  if (prev) lines.push(`Compared with ${prev.date}.`, "");
  lines.push(
    "| Metric | This week | Last | Change |",
    "| --- | --- | --- | --- |",
  );
  for (const [k, v] of Object.entries(m) as [keyof UsageMetrics, number][]) {
    const p = prev?.metrics[k];
    let change = "";
    if (typeof p === "number" && p) {
      const d = round(v - p, 2);
      const mark =
        !d || CONTEXT.has(k)
          ? ""
          : (BETTER_HIGH.has(k) ? d > 0 : d < 0)
            ? "better"
            : "worse";
      change = `${d > 0 ? "+" : ""}${d} ${mark}`.trim();
    }
    lines.push(`| ${k} | ${v} | ${p ?? ""} | ${change} |`);
  }
  lines.push(
    "",
    "Read from this machine's transcripts; none of this was sent anywhere.",
  );
  return lines.join("\n") + "\n";
}
