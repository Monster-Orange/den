import type { CheckCounts } from "./check-tally.js";

export interface BadRun {
  name: string;
  id: number;
  conclusion: string;
}

export interface RunsState {
  badRuns?: BadRun[];
  runsRead?: string;
  runsDue?: boolean;
}

export type Phase = "waiting" | "running" | "ready" | "done";

export interface Watch extends RunsState {
  id: string;
  agent: string;
  project: string;
  repo: string;
  kind: "pr" | "run";
  number: number;
  head?: string;
  suite?: number;
  createdAt: number;
  phase: Phase;
  note: string;
  print: string;
  checks?: CheckCounts;
  failed?: { name: string; url: string }[];
  checkedAt?: number;
  offPage?: boolean;
  doneAt?: number;
  text?: string;
  delivered?: boolean;
  taken?: boolean;
  deliveredAt?: number;
  undeliveredWhy?: string;
  queued?: boolean;
  startedAt?: number;
  progressAt?: number;
  changedAt?: number;
  resolvedAt?: number;
  headCheck?: "due" | "done";
  suites?: Record<string, number>;
  suitesDue?: number[];
  suitesAsked?: number[];
  dropSuites?: number[];
  underway?: boolean;
  allQueued?: boolean;
  attempt?: number;
  conclusion?: string;
  title?: string;
  branch?: string;
}

export interface Call {
  path: string;
  kind: "resolve" | "list" | "checks" | "jobs" | "headRuns" | "runList";
  watch?: Watch;
  head?: string;
}
