import * as fs from "fs";
import * as readline from "readline";
import { weekOf } from "./week.js";
import type { Tokens } from "./types.js";

export type Span = [from: number, to: number];

export interface Turns {
  tokens: Map<string, Tokens>;
  gaps: Span[];
}

interface Entry {
  type?: unknown;
  timestamp?: unknown;
  isMeta?: unknown;
  isSidechain?: unknown;
  isCompactSummary?: unknown;
  message?: { id?: unknown; content?: unknown; usage?: unknown };
}

const isPrompt = (d: Entry): boolean => {
  if (d.type !== "user" || d.isMeta || d.isSidechain || d.isCompactSummary)
    return false;
  const c = d.message?.content;
  if (typeof c === "string") return true;
  return Array.isArray(c) && !c.some((p) => p?.type === "tool_result");
};

function addUsage(out: Turns, week: string, usage: unknown): void {
  const u = (usage ?? {}) as Record<string, unknown>;
  const n = (k: string) => (typeof u[k] === "number" ? (u[k] as number) : 0);
  const t = out.tokens.get(week) ?? {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    calls: 0,
  };
  t.input += n("input_tokens");
  t.output += n("output_tokens");
  t.cacheRead += n("cache_read_input_tokens");
  t.cacheWrite += n("cache_creation_input_tokens");
  t.calls++;
  out.tokens.set(week, t);
}

export async function readTurns(files: string[]): Promise<Turns> {
  const out: Turns = { tokens: new Map(), gaps: [] };
  const seen = new Set<string>();
  for (const file of files) {
    const sub = /[\\/]subagents[\\/]/.test(file);
    let last: number | undefined;
    const lines = readline.createInterface({
      input: fs.createReadStream(file, { encoding: "utf-8" }),
      crlfDelay: Infinity,
    });
    for await (const line of lines) {
      if (!line.includes('"timestamp"')) continue;
      let d: Entry;
      try {
        d = JSON.parse(line) as Entry;
      } catch {
        continue;
      }
      const at = Date.parse(String(d.timestamp));
      if (d.type !== "assistant" && d.type !== "user") continue;
      if (!Number.isFinite(at)) continue;
      if (!sub && last !== undefined && at > last && isPrompt(d))
        out.gaps.push([last, at]);
      last = at;
      const id = d.message?.id;
      if (d.type !== "assistant" || typeof id !== "string" || seen.has(id))
        continue;
      seen.add(id);
      addUsage(out, weekOf(at), d.message?.usage);
    }
  }
  return out;
}
