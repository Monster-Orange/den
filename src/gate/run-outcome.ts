import type { Pillar } from "../shared/types/index.js";

export const PASSED_EXIT = 0;
export const FAILED_EXIT = 1;
export const NOTHING_RAN_EXIT = 3;
export const CANCELLED_EXIT = 4;

export type Verdict = "passed" | "failed" | "nothing ran" | "cancelled";

export const VERDICT_EXIT: Readonly<Record<Verdict, number>> = {
  passed: PASSED_EXIT,
  failed: FAILED_EXIT,
  "nothing ran": NOTHING_RAN_EXIT,
  cancelled: CANCELLED_EXIT,
};

export const OLD_KINDS: readonly Pillar[] = [
  "smoke",
  "synthetic",
  "integration",
  "performance",
  "journeys",
  "security",
  "suites",
];

const OLD_EXITS: Readonly<
  Record<
    Pillar,
    { nothingRan: readonly number[]; cancelled: readonly number[] }
  >
> = {
  smoke: { nothingRan: [], cancelled: [] },
  synthetic: { nothingRan: [], cancelled: [] },
  integration: { nothingRan: [], cancelled: [] },
  performance: { nothingRan: [], cancelled: [105] },
  journeys: { nothingRan: [NOTHING_RAN_EXIT], cancelled: [] },
  security: { nothingRan: [NOTHING_RAN_EXIT], cancelled: [] },
  suites: { nothingRan: [NOTHING_RAN_EXIT], cancelled: [] },
};

const STOPPED_BY_SIGNAL = [130, 143, CANCELLED_EXIT];
const STOP_SIGNALS: readonly string[] = ["SIGINT", "SIGTERM", "SIGHUP"];

export interface ExitFacts {
  signal?: NodeJS.Signals | string | null;
  cancelled?: boolean;
}

export function verdictOf(
  kind: Pillar | string,
  exitCode: number | null | undefined,
  facts: ExitFacts = {},
): Verdict {
  if (facts.cancelled) return "cancelled";
  if (facts.signal && STOP_SIGNALS.includes(facts.signal)) return "cancelled";
  if (exitCode === PASSED_EXIT) return "passed";
  if (exitCode === null || exitCode === undefined) return "failed";
  if (STOPPED_BY_SIGNAL.includes(exitCode)) return "cancelled";
  const old = OLD_EXITS[kind as Pillar];
  if (old) {
    if (old.nothingRan.includes(exitCode)) return "nothing ran";
    if (old.cancelled.includes(exitCode)) return "cancelled";
    return "failed";
  }
  if (exitCode === NOTHING_RAN_EXIT) return "nothing ran";
  return "failed";
}

export function exitCodeOf(
  kind: Pillar | string,
  exitCode: number | null | undefined,
  facts: ExitFacts = {},
): number {
  return VERDICT_EXIT[verdictOf(kind, exitCode, facts)];
}

export function nothingRan(
  kind: Pillar | string,
  exitCode: number | null | undefined,
): boolean {
  return verdictOf(kind, exitCode) === "nothing ran";
}

export function wasCancelled(
  kind: Pillar | string,
  exitCode: number | null | undefined,
  facts: ExitFacts = {},
): boolean {
  return verdictOf(kind, exitCode, facts) === "cancelled";
}

export const NEW_FORM: Readonly<Record<Pillar, string>> = {
  smoke: "<layer>/<service> with kind smoke",
  synthetic: "<layer>/<name> with kind synthetic and playwright: { config }",
  integration:
    "<layer>/<name> with kind integration, declared in the project's repo",
  performance: "<layer>/<name> with kind performance and k6: { script }",
  journeys:
    "<layer>/<name> with kind synthetic and journey: <file>.journey.yml",
  security: "<layer>/<name> with kind security and zap: { mode, openapi }",
  suites: "a repo check (unit tests and lint), shown apart from Verify",
};

export function oldKindWarning(kind: Pillar | string): string | undefined {
  const form = NEW_FORM[kind as Pillar];
  if (!form) return undefined;
  return `⚠ The test kind "${kind}" is retiring. It still runs for now. Its new form is ${form}.`;
}
