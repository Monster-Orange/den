import type { CoachCostUnit } from "../../../coach/page-shape.js";
import type { FindingKind } from "../../../coach/findings.js";

export const FINDING_KINDS = [
  "subagent_opus",
  "subagent_fork",
  "polling",
  "no_rotation",
  "denials",
  "transcript_size",
  "ask_r12",
  "ask_wait",
  "msg_repeat",
  "msg_no_reply",
  "repeat_ask",
  "trivial_ask",
  "relay",
] as const;

const UNITS: Record<CoachCostUnit, true> = {
  stops: true,
  extra_calls: true,
  unclear_asks: true,
  slow_answers: true,
  repeated_messages: true,
  unanswered_messages: true,
  megabytes: true,
  repeated_asks: true,
  small_asks: true,
  passed_on: true,
  compactions: true,
  dear_calls: true,
  fork_calls: true,
};
export const COST_UNITS = Object.keys(UNITS) as CoachCostUnit[];

export const MEASURED_IN: Record<FindingKind, string> = {
  subagent_opus: "percent",
  subagent_fork: "count",
  ask_r12: "percent",
  polling: "per_day",
  denials: "per_day",
  ask_wait: "minutes",
  transcript_size: "mb",
  no_rotation: "count",
  msg_repeat: "count",
  msg_no_reply: "count",
  repeat_ask: "count",
  trivial_ask: "count",
  relay: "count",
};

const MEASURES = ["per_day", "percent", "minutes", "mb", "count"];
const CHANGE_KEYS = [
  ...MEASURES.map((m) => `co.pg.down.${m}`),
  ...MEASURES.map((m) => `co.pg.up.${m}`),
  "co.pg.worse",
  "co.pg.same",
  "co.pg.pending",
  "co.pg.cleared",
  "co.pg.failed.general",
  ...Object.keys(MEASURED_IN).map((k) => `co.pg.did.${k}`),
];

export const FAIL_REASONS = [
  "file_being_written",
  "record_missing",
  "read_failed",
] as const;

export const COACH_PAGE_KEYS: string[] = [
  ...CHANGE_KEYS,
  "co.pg.h",
  "co.pg.sub",
  "co.pg.run.line",
  "co.pg.today",
  "co.pg.tomorrow",
  "co.pg.run.never",
  "co.pg.first",
  "co.pg.running",
  "co.pg.title.denials.any",
  "co.pg.title.denialsOnce",
  "co.pg.failed",
  "co.pg.failed.retry",
  "co.pg.failed.noretry",
  "co.pg.failed.shown",
  "co.pg.off",
  "co.pg.turnOn",
  "co.pg.worth",
  "co.pg.also",
  "co.pg.also.sub",
  "co.pg.earlier",
  "co.pg.numbers",
  "co.pg.noworth",
  "co.pg.tell",
  "co.pg.start",
  "sa.start",
  "co.pg.notrunning",
  "co.pg.told.waits",
  "co.pg.where",
  "co.pg.improved",
  "co.pg.earlier.line",
  ...FAIL_REASONS.map((r) => `co.pg.reason.${r}`),
  ...FINDING_KINDS.map((k) => `co.pg.title.${k}`),
  ...COST_UNITS.map((u) => `co.pg.cost.${u}`),
];
