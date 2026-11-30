import { loadCurrentPerfRunReport } from "../../shared/perf/report-store.js";
import type { Pillar } from "../../shared/types/index.js";
import {
  VERDICT_EXIT,
  verdictOf,
  type Verdict,
} from "../../shared/run-outcome.js";

interface RunDonePayloadInput {
  pillar: Pillar;
  exitCode: number;
  duration: number;
  rootDir?: string;
  signal?: NodeJS.Signals | null;
}

export function getRunDonePayload(input: RunDonePayloadInput): {
  type: "done";
  exitCode: number;
  verdict: Verdict;
  duration: number;
  nothingRan?: true;
  cancelled?: true;
  perfReport?: {
    available: boolean;
    url: string;
  };
} {
  const verdict = verdictOf(input.pillar, input.exitCode, {
    signal: input.signal,
  });
  const base = {
    type: "done" as const,
    exitCode: VERDICT_EXIT[verdict],
    verdict,
    duration: input.duration,
    ...(verdict === "nothing ran" ? { nothingRan: true as const } : {}),
    ...(verdict === "cancelled" ? { cancelled: true as const } : {}),
  };

  if (input.pillar !== "performance") {
    return base;
  }

  const report = loadCurrentPerfRunReport(input.rootDir);
  if (!report) {
    return base;
  }

  return {
    ...base,
    perfReport: {
      available: true,
      url: "/api/perf-report/current",
    },
  };
}
