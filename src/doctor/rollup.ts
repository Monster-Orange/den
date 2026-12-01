import * as rollup from "../shared/health/rollup-rule.js";

export type RepoState = "down" | "degraded" | "ok" | "unknown";

export interface HealthSignal {
  service: string;
  ok: boolean | null | undefined;
  isEntrypoint?: boolean;
  awaiting?: boolean;
  redirect?: boolean;
}

export interface RepoRollup {
  state: RepoState;
  entry: string | null;
  down: string[];
  checked: number;
  unchecked: number;
  awaiting: number;
  redirected?: number;
}

export const STATE_RANK: Record<RepoState, number> = rollup.STATE_RANK;

export const rollupRepo = rollup.rollupRepo as (
  repo: string,
  signals: HealthSignal[],
) => RepoRollup;

export const describeRollup = rollup.describeRollup as (
  r: RepoRollup,
) => string;

export const compareRepos = rollup.compareRepos as (
  a: { state: RepoState; repo: string; focused?: boolean },
  b: { state: RepoState; repo: string; focused?: boolean },
) => number;
