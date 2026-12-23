import type { CoachAgentRow, CoachReport } from "./breakdown.js";
import type { CoachFinding, FindingKind } from "./findings.js";
import type { Improved } from "./improved.js";
import type {
  CoachCost,
  CoachDetail,
  CoachCostUnit,
  CoachEarlierFinding,
  CoachImprovedShape,
  CoachPage,
  CoachPageFinding,
  CoachPageState,
} from "./page-shape.js";
import type { RunSnapshot } from "./run-state.js";
import type { CoachSettings } from "./settings.js";

export interface PageInput {
  settings: CoachSettings;
  report: CoachReport | null;
  open: readonly (CoachFinding & {
    reads?: unknown[];
    applied?: {
      state: string;
      at?: string;
      decidedAt?: string;
      undo?: boolean;
    };
  })[];
  improved: Record<string, Improved>;
  run: RunSnapshot;
  seen: readonly string[];
  nextAt: number | null;
  stopped?: ReadonlySet<string>;
  waiting?: ReadonlySet<string>;
  told?: Readonly<Record<string, string>>;
}

const WEEK = 7;
const MB = 1024 * 1024;

const UNIT: Record<FindingKind, CoachCostUnit> = {
  subagent_opus: "dear_calls",
  subagent_fork: "fork_calls",
  polling: "extra_calls",
  no_rotation: "compactions",
  denials: "stops",
  transcript_size: "megabytes",
  ask_r12: "unclear_asks",
  ask_wait: "slow_answers",
  msg_repeat: "repeated_messages",
  msg_no_reply: "unanswered_messages",
  repeat_ask: "wasted_asks",
  trivial_ask: "wasted_asks",
  relay: "wasted_asks",
};

const whole = (n: number) => Math.round(n);

export function costOf(
  f: Pick<CoachFinding, "kind" | "evidence">,
  days: number,
): CoachCost {
  const e = f.evidence ?? {};
  const week = (n: number) => whole((n * WEEK) / Math.max(1, days));
  const unit = UNIT[f.kind];
  switch (f.kind) {
    case "polling":
      return { count: whole((e.polls_per_day ?? 0) * WEEK), unit };
    case "denials":
      return { count: whole((e.denials_per_day ?? 0) * WEEK), unit };
    case "subagent_opus":
      return {
        count: week(
          ((e.subagent_calls ?? 0) * (e.subagent_opus_pct ?? 0)) / 100,
        ),
        unit,
      };
    case "subagent_fork":
      return { count: week(e.fork_calls ?? 0), unit };
    case "ask_r12":
      return {
        count: week(
          ((e.asks ?? 0) * (100 - (e.ask_r12_pass_pct ?? 100))) / 100,
        ),
        unit,
      };
    case "ask_wait":
      return { count: week(e.asks ?? 0), unit };
    case "msg_repeat":
      return { count: week(e.sends_repeated ?? 0), unit };
    case "msg_no_reply":
      return { count: week(e.sends_no_reply ?? 0), unit };
    case "no_rotation":
      return { count: whole(e.compactions ?? 0), unit };
    case "transcript_size":
      return { count: whole(e.transcript_mb ?? 0), unit };
    default:
      return { count: week(e.judged_yes ?? 0), unit };
  }
}

function detailOf(
  f: Pick<CoachFinding, "kind" | "evidence">,
): CoachDetail | undefined {
  const e = f.evidence ?? {};
  switch (f.kind) {
    case "denials":
      return { perDay: e.denials_per_day };
    case "ask_r12":
      return { of: e.asks };
    case "no_rotation":
      return { limit: e.after };
    default:
      return undefined;
  }
}

function currentMeasure(
  kind: FindingKind,
  row: CoachAgentRow | undefined,
): number | null {
  if (!row) return null;
  switch (kind) {
    case "polling":
      return row.perDay?.polls_per_day ?? null;
    case "denials":
      return row.perDay?.denials_per_day ?? null;
    case "subagent_opus":
      return row.metrics?.subagent_opus_pct ?? null;
    case "subagent_fork":
      return row.metrics?.fork_opus_calls ?? null;
    case "ask_r12":
      return row.asks?.metrics.ask_r12_pass_pct ?? null;
    case "ask_wait":
      return row.asks?.metrics.ask_wait_min ?? null;
    case "no_rotation":
      return row.current?.compactions ?? 0;
    case "transcript_size":
      return row.transcriptBytes === undefined
        ? null
        : Math.round(row.transcriptBytes / MB);
    default:
      return null;
  }
}

function improvedOf(
  i: Improved | undefined,
  after?: number | null,
): CoachImprovedShape | null {
  if (!i) return null;
  return {
    at: i.at,
    before: i.was ?? null,
    after: i.now ?? after ?? null,
  };
}

const KINDS = Object.keys(UNIT);

function earlierOf(
  i: PageInput,
  open: ReadonlySet<string>,
): CoachEarlierFinding[] {
  const out: CoachEarlierFinding[] = [];
  for (const [id, imp] of Object.entries(i.improved)) {
    if (open.has(id) || imp.moved !== "cleared") continue;
    const cut = id.indexOf(":");
    const kind = id.slice(0, cut);
    const agent = id.slice(cut + 1);
    if (!KINDS.includes(kind)) continue;
    const row = i.report?.agents.find((a) => a.agent === agent);
    const after = currentMeasure(kind as FindingKind, row);
    out.push({
      id,
      kind,
      agent,
      project: row?.workspace ?? "",
      cost: { count: imp.was ?? 0, unit: UNIT[kind as FindingKind] },
      improved: improvedOf(imp, after)!,
      canImprove: false,
    });
  }
  return out.sort(
    (a, b) => Date.parse(b.improved.at) - Date.parse(a.improved.at),
  );
}

function stateOf(i: PageInput): CoachPageState {
  if (!i.settings.enabled) return "off";
  if (i.run.running) return "running";
  if (i.run.failed) return "failed";
  return i.report ? "idle" : "first";
}

export function buildCoachPage(i: PageInput): CoachPage {
  const state = stateOf(i);
  const days = i.report?.window?.days ?? i.settings.window_days;
  const shown: CoachPageFinding[] = i.open.map((f) => ({
    id: f.id,
    kind: f.kind,
    agent: f.agent,
    project: f.workspace,
    cost: costOf(f, days),
    ...(detailOf(f) ? { detail: detailOf(f) } : {}),
    improved: improvedOf(i.improved[f.id]),
    canImprove:
      !!(f.apply || f.reads?.length) && f.applied?.state !== "applied",
    ...(f.applied?.state === "applied"
      ? {
          applied: {
            at: f.applied.decidedAt ?? f.applied.at ?? "",
            undo: !!f.applied.undo,
          },
        }
      : {}),
    ...(i.told?.[f.id] ? { told: i.told[f.id] } : {}),
    ...(i.told?.[f.id] && i.waiting?.has(f.id) ? { waits: true as const } : {}),
    ...(i.stopped?.has(f.agent) ? { stopped: true as const } : {}),
  }));
  const order = (a: CoachPageFinding, b: CoachPageFinding) =>
    b.cost.count - a.cost.count || a.id.localeCompare(b.id);
  const inWorth = (f: CoachPageFinding) => f.canImprove || !!f.applied;
  const worth = shown.filter(inWorth).sort(order);
  const also = shown.filter((f) => !inWorth(f)).sort(order);
  const off = state === "off";
  const f = i.run.failed;
  const seen = new Set(i.seen);
  return {
    ok: true,
    state,
    run: {
      lastAt: i.report?.ranAt ?? null,
      nextAt:
        !off && i.nextAt !== null ? new Date(i.nextAt).toISOString() : null,
      progress: state === "running" ? i.run.progress : null,
      failed:
        state === "failed" && f?.agentId !== undefined && f.reasonCode
          ? {
              at: f.at,
              agentId: f.agentId,
              reasonCode: f.reasonCode,
              retryHelps: f.retryHelps === true,
            }
          : state === "failed"
            ? {
                at: f?.at ?? "",
                agentId: "",
                reasonCode: "read_failed",
                retryHelps: false,
              }
            : null,
    },
    worth: off ? [] : worth,
    also: off ? [] : also,
    earlier: off ? [] : earlierOf(i, new Set(i.open.map((x) => x.id))),
    unseenWorth: off
      ? []
      : worth.filter((x) => !seen.has(x.id)).map((x) => x.id),
  };
}
