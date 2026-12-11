import * as fs from "fs";

export const FOLLOW_MAX_BYTES = 1024 * 1024;
const CHUNK = 64 * 1024;
const MAX_LINE = 64 * 1024;
export const MAX_NAME = 80;
const FOLLOW_CACHE_BYTES = 64 * 1024 * 1024;

interface Follow<T> {
  offset: number;
  state: T;
  rest: Buffer;
  skipping: boolean;
  bytes: number;
}

interface Follower<T> {
  files: Map<string, Follow<T>>;
  bytes: number;
  needle: string;
  init: () => T;
  onLine: (line: Buffer, state: T) => T;
}

const titles: Follower<string | null> = {
  files: new Map(),
  bytes: 0,
  needle: "custom-title",
  init: () => null,
  onLine: (line, state) => titleOf(line) ?? state,
};

export function cleanName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return null;
  return [...s].slice(0, MAX_NAME).join("").trim() || null;
}

function titleOf(line: Buffer): string | undefined {
  try {
    const rec = JSON.parse(line.toString("utf-8")) as {
      type?: unknown;
      customTitle?: unknown;
    };
    if (rec?.type !== "custom-title") return undefined;
    return cleanName(rec.customTitle) ?? undefined;
  } catch {
    return undefined;
  }
}

function unfollow<T>(f: Follower<T>, file: string): void {
  const s = f.files.get(file);
  if (!s) return;
  f.bytes -= s.bytes;
  f.files.delete(file);
}

function follow<T>(
  f: Follower<T>,
  file: string,
  maxBytes = FOLLOW_MAX_BYTES,
  startBack = Infinity,
): T | null {
  let fd: number | undefined;
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) {
      unfollow(f, file);
      return null;
    }
    let s = f.files.get(file);
    if (!s || st.size < s.offset) {
      unfollow(f, file);
      const offset = Math.max(0, st.size - startBack);
      s = {
        offset,
        state: f.init(),
        rest: Buffer.alloc(0),
        skipping: offset > 0,
        bytes: 0,
      };
    }
    f.files.delete(file);
    f.files.set(file, s);
    if (st.size === s.offset) return s.state;
    fd = fs.openSync(file, "r");
    const end = Math.min(st.size, s.offset + maxBytes);
    const buf = Buffer.alloc(CHUNK);
    while (s.offset < end) {
      const n = fs.readSync(
        fd,
        buf,
        0,
        Math.min(CHUNK, end - s.offset),
        s.offset,
      );
      if (n <= 0) break;
      s.offset += n;
      let data = buf.subarray(0, n);
      for (;;) {
        const nl = data.indexOf(0x0a);
        if (nl < 0) {
          if (!s.skipping) {
            s.rest = Buffer.concat([s.rest, data]);
            if (s.rest.length > MAX_LINE) {
              s.rest = Buffer.alloc(0);
              s.skipping = true;
            }
          }
          break;
        }
        const piece = data.subarray(0, nl);
        data = data.subarray(nl + 1);
        if (s.skipping) {
          s.skipping = false;
          continue;
        }
        const line = s.rest.length ? Buffer.concat([s.rest, piece]) : piece;
        s.rest = Buffer.alloc(0);
        if (line.includes(f.needle)) s.state = f.onLine(line, s.state);
      }
    }
    f.bytes -= s.bytes;
    s.bytes = 256 + s.rest.length + 2 * (JSON.stringify(s.state)?.length ?? 0);
    f.bytes += s.bytes;
    for (const k of f.files.keys()) {
      if (f.bytes <= FOLLOW_CACHE_BYTES || k === file) break;
      unfollow(f, k);
    }
    return s.state;
  } catch {
    return null;
  } finally {
    if (fd !== undefined)
      try {
        fs.closeSync(fd);
      } catch {
        /* empty */
      }
  }
}

export function transcriptTitle(file: string): string | null {
  return follow(titles, file);
}

export interface Compaction {
  at: number;
  auto: boolean;
}

const MAX_COMPACTIONS = 200;

function compactionOf(line: Buffer): Compaction | undefined {
  try {
    const rec = JSON.parse(line.toString("utf-8")) as {
      type?: unknown;
      subtype?: unknown;
      timestamp?: unknown;
      compactMetadata?: { trigger?: unknown };
    };
    if (rec?.type !== "system" || rec.subtype !== "compact_boundary")
      return undefined;
    const at =
      typeof rec.timestamp === "string" ? Date.parse(rec.timestamp) : NaN;
    if (!Number.isFinite(at)) return undefined;
    return { at, auto: rec.compactMetadata?.trigger === "auto" };
  } catch {
    return undefined;
  }
}

const compactions: Follower<Compaction[]> = {
  files: new Map(),
  bytes: 0,
  needle: "compact_boundary",
  init: () => [],
  onLine: (line, state) => {
    const c = compactionOf(line);
    if (!c) return state;
    const next = [...state, c];
    return next.length > MAX_COMPACTIONS ? next.slice(-MAX_COMPACTIONS) : next;
  },
};

export function transcriptCompactions(
  file: string,
  readMaxBytes: number,
): Compaction[] | null {
  const got = follow(compactions, file, readMaxBytes, readMaxBytes);
  return got ? [...got] : null;
}

function contextOf(line: Buffer): number | undefined {
  try {
    const rec = JSON.parse(line.toString("utf-8")) as {
      type?: unknown;
      isSidechain?: unknown;
      message?: { usage?: Record<string, unknown> };
    };
    const u = rec?.message?.usage;
    if (rec?.type !== "assistant" || rec.isSidechain === true || !u)
      return undefined;
    const n = (k: string) => (typeof u[k] === "number" ? (u[k] as number) : 0);
    return (
      n("input_tokens") +
      n("cache_read_input_tokens") +
      n("cache_creation_input_tokens")
    );
  } catch {
    return undefined;
  }
}

const contexts: Follower<{ tokens?: number }> = {
  files: new Map(),
  bytes: 0,
  needle: '"usage"',
  init: () => ({}),
  onLine: (line, state) => {
    const tokens = contextOf(line);
    return tokens === undefined ? state : { tokens };
  },
};

export function transcriptContextTokens(
  file: string,
  readMaxBytes: number,
): number | null {
  return follow(contexts, file, readMaxBytes, readMaxBytes)?.tokens ?? null;
}

interface Created {
  pending: string[];
  urls: string[];
  trees: string[];
}

const CREATE = /(^|[;&|(\n])\s*(\w+=\S*\s+)*gh\s+pr\s+create\b/;
const WORKTREE_ADD = /\bgit\s+(?:-C\s+\S+\s+)?worktree\s+add\s+([^;&|\n]+)/g;

function treeNames(command: string): string[] {
  return [...command.matchAll(WORKTREE_ADD)].flatMap((m) =>
    m[1]
      .split(/\s+/)
      .map((w) => w.replace(/["']/g, "").replace(/\/+$/, ""))
      .filter((w) => w && !w.startsWith("-"))
      .map((w) => w.slice(w.lastIndexOf("/") + 1)),
  );
}

const PR_LINE = /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+$/gm;

const createdPrs: Follower<Created> = {
  files: new Map(),
  bytes: 0,
  needle: '"tool_',
  init: () => ({ pending: [], urls: [], trees: [] }),
  onLine: (line, state) =>
    line.includes("gh pr create") ||
    line.includes("worktree add") ||
    state.pending.some((id) => line.includes(id))
      ? createdIn(line, state)
      : state,
};

function createdIn(line: Buffer, state: Created): Created {
  let content: unknown;
  try {
    content = (
      JSON.parse(line.toString("utf-8")) as { message?: { content?: unknown } }
    ).message?.content;
  } catch {
    return state;
  }
  if (!Array.isArray(content)) return state;
  let { pending, urls, trees } = state;
  for (const c of content as {
    type?: string;
    id?: string;
    name?: string;
    input?: { command?: unknown };
    tool_use_id?: string;
    content?: unknown;
  }[]) {
    if (
      c.type === "tool_use" &&
      c.name === "Bash" &&
      c.id &&
      typeof c.input?.command === "string" &&
      CREATE.test(c.input.command)
    )
      pending = [...pending, c.id];
    if (c.type === "tool_use" && typeof c.input?.command === "string")
      trees = [...new Set([...trees, ...treeNames(c.input.command)])];
    if (c.type !== "tool_result" || !pending.includes(c.tool_use_id ?? ""))
      continue;
    pending = pending.filter((id) => id !== c.tool_use_id);
    const text = Array.isArray(c.content)
      ? c.content.map((p) => (p as { text?: string }).text ?? "").join("\n")
      : String(c.content ?? "");
    urls = [...new Set([...urls, ...(text.match(PR_LINE) ?? [])])];
  }
  return { pending, urls, trees };
}

export function transcriptCreatedPrs(
  file: string,
  readMaxBytes: number,
): { urls: string[]; trees: string[] } | null {
  const s = follow(createdPrs, file, readMaxBytes);
  return s ? { urls: s.urls, trees: s.trees } : null;
}

const starts: Follower<{ tokens?: number }> = {
  files: new Map(),
  bytes: 0,
  needle: '"usage"',
  init: () => ({}),
  onLine: (line, state) =>
    state.tokens ? state : { tokens: contextOf(line) || undefined },
};

export function transcriptStartTokens(
  file: string,
  readMaxBytes: number,
): number | null {
  return follow(starts, file, readMaxBytes)?.tokens ?? null;
}

export function transcriptReads(
  find: (
    token: string | undefined,
    env: NodeJS.ProcessEnv,
  ) => string | null | undefined,
  defaultMax: number,
) {
  const read = <T>(
    rec: { resumeToken?: string },
    env: NodeJS.ProcessEnv,
    opts: { readMaxBytes?: number },
    from: (file: string, max: number) => T | null,
  ): T | null => {
    try {
      const file = find(rec.resumeToken, env);
      return file ? from(file, opts.readMaxBytes ?? defaultMax) : null;
    } catch {
      return null;
    }
  };
  return {
    compactions: (
      rec: { resumeToken?: string },
      env: NodeJS.ProcessEnv = process.env,
      opts: { readMaxBytes?: number } = {},
    ) => read(rec, env, opts, transcriptCompactions),
    contextTokens: (
      rec: { resumeToken?: string },
      env: NodeJS.ProcessEnv = process.env,
      opts: { readMaxBytes?: number } = {},
    ) => read(rec, env, opts, transcriptContextTokens),
    createdPrs: (
      rec: { resumeToken?: string },
      env: NodeJS.ProcessEnv = process.env,
      opts: { readMaxBytes?: number } = {},
    ) => read(rec, env, opts, transcriptCreatedPrs),
    startTokens: (
      rec: { resumeToken?: string },
      env: NodeJS.ProcessEnv = process.env,
      opts: { readMaxBytes?: number } = {},
    ) => read(rec, env, opts, transcriptStartTokens),
  };
}

export function followState(file: string): { offset: number } | undefined {
  const f = titles.files.get(file);
  return f ? { offset: f.offset } : undefined;
}

export function resetFollowers(): void {
  titles.files.clear();
  compactions.files.clear();
  titles.bytes = 0;
  compactions.bytes = 0;
}

const MAX_CARRY = 1024;
const OSC_START = "\u001b]";

export function oscTitles(
  chunk: string,
  carry: string,
): { titles: string[]; carry: string } {
  const s = carry + chunk;
  const titles: string[] = [];
  let i = 0;
  for (;;) {
    const at = s.indexOf(OSC_START, i);
    if (at < 0) {
      return { titles, carry: s.endsWith("\u001b") ? "\u001b" : "" };
    }
    const bel = s.indexOf("\u0007", at + 2);
    const st = s.indexOf("\u001b\\", at + 2);
    const ends = [bel, st].filter((x) => x >= 0);
    if (!ends.length) return { titles, carry: s.slice(at, at + MAX_CARRY) };
    const stop = Math.min(...ends);
    const body = s.slice(at + 2, stop);
    const m = /^([02]);([\s\S]*)$/.exec(body);
    if (m) {
      const t = cleanName(m[2]);
      if (t) titles.push(t);
    }
    i = stop + (stop === bel ? 1 : 2);
  }
}
