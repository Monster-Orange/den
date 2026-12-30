import * as fs from "fs";
import * as path from "path";
import {
  getStrategy,
  registerStrategy,
  strategyIds,
  type StrategyEntry,
} from "../strategies/registry.js";
import { mineTranscript, type TranscriptStats } from "./transcript.js";
import { mineAsks, type AskStats } from "../../coach/asks.js";
import type { AgentRecord } from "../agents/records.js";
import { codexSource } from "./codex.js";

export const USAGE_KIND = "usage";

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

const TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

import { claudeProjectsDir } from "./paths.js";
export { claudeProjectsDir };

function dirs(p: string): string[] {
  try {
    return fs
      .readdirSync(p, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => path.join(p, e.name));
  } catch {
    return [];
  }
}

function jsonl(p: string): string[] {
  try {
    return fs
      .readdirSync(p, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith(".jsonl"))
      .map((e) => path.join(p, e.name));
  } catch {
    return [];
  }
}

export const claudeCodeSource: UsageSource = {
  id: "claude-code",
  runtimes: ["den-claude"],
  root: claudeProjectsDir,
  agentFiles(token, env) {
    if (!TOKEN_RE.test(token)) return [];
    const out: string[] = [];
    for (const proj of dirs(claudeProjectsDir(env))) {
      const f = path.join(proj, `${token}.jsonl`);
      if (fs.existsSync(f)) out.push(f);
      out.push(...jsonl(path.join(proj, token, "subagents")));
    }
    return out;
  },
  files(since, env) {
    const out: string[] = [];
    const walk = (p: string, depth: number) => {
      for (const f of jsonl(p)) {
        try {
          if (fs.statSync(f).mtimeMs >= since) out.push(f);
        } catch {
          /* empty */
        }
      }
      if (depth < 3) for (const d of dirs(p)) walk(d, depth + 1);
    };
    walk(claudeProjectsDir(env), 0);
    return out.sort();
  },
  mine: (file, opts) => mineTranscript(file, opts),
  asks: (file, opts) => mineAsks(file, opts),
};

export function registerUsageSource(src: UsageSource): void {
  const entry: StrategyEntry<typeof USAGE_KIND, UsageSource> = {
    id: src.id,
    kind: USAGE_KIND,
    detect(env) {
      return fs.existsSync(src.root(env))
        ? { available: true }
        : { available: false, reason: `no transcripts at ${src.root(env)}` };
    },
    capabilities: src,
  };
  registerStrategy(entry);
}

export function usageSources(): UsageSource[] {
  return strategyIds(USAGE_KIND)
    .map(
      (id) =>
        getStrategy<typeof USAGE_KIND, UsageSource>(USAGE_KIND, id)
          ?.capabilities,
    )
    .filter((s): s is UsageSource => Boolean(s));
}

export function sourceFor(runtime: string): UsageSource | undefined {
  return usageSources().find((s) => s.runtimes.includes(runtime));
}

registerUsageSource(claudeCodeSource);
registerUsageSource(codexSource);
