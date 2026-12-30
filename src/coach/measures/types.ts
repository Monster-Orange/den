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

export interface MeasuredWeek {
  at: string;
  idleMinutes: number;
  agents: Record<string, AgentWeek>;
}

export interface Measures {
  version: 1;
  weeks: Record<string, MeasuredWeek>;
}
