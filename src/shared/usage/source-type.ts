import type { AskStats } from "../../coach/asks.js";
import type { AgentRecord } from "../agents/records.js";
import type { TranscriptStats } from "./transcript.js";

export interface UsageSource {
  id: string;
  runtimes: readonly string[];
  root(env?: NodeJS.ProcessEnv): string;
  agentFiles(resumeToken: string, env?: NodeJS.ProcessEnv): string[];
  files(since: number, env?: NodeJS.ProcessEnv, stateDir?: string): string[];
  agentSessions?(
    rec: AgentRecord,
    o: {
      records: readonly AgentRecord[];
      stateDir?: string;
      env?: NodeJS.ProcessEnv;
    },
  ): Promise<{ files: string[]; why?: string }>;
  mine(file: string, opts?: { since?: number }): Promise<TranscriptStats>;
  asks?(
    file: string,
    opts?: { since?: number; maxWords?: number },
  ): Promise<AskStats>;
}
