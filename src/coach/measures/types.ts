export interface Tokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  calls: number;
}

export type Waits = Record<string, number>;

export interface AgentWeek {
  project: string;
  tokens?: Tokens;
  idle?: number;
  person?: Waits;
  queue?: Waits;
}

export type ReleaseFail =
  "signin" | "access" | "offline" | "budget" | "unknown";

export interface RepoReleaseRead {
  projects: string[];
  releases?: { at: number; lead?: number }[];
  failed?: ReleaseFail;
}

export type RepoReleases = Record<string, RepoReleaseRead>;

export interface ReleaseWeek {
  projects: string[];
  count?: number;
  leads?: number[];
  failed?: ReleaseFail;
}

export interface MeasuredWeek {
  at: string;
  idleMinutes: number;
  agents: Record<string, AgentWeek>;
  releases?: Record<string, ReleaseWeek>;
}

export interface Measures {
  version: 1;
  weeks: Record<string, MeasuredWeek>;
}
