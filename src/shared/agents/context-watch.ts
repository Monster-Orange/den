import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { writePrivate } from "./records.js";
import type { Compaction } from "./transcript-follow.js";

export interface ContextWatchSettings {
  loopCount: number;
  loopMinutes: number;
  pause: boolean;
  sharePercent: number;
  contextTokens: number;
}

export const CONTEXT_WATCH_DEFAULTS: ContextWatchSettings = {
  loopCount: 3,
  loopMinutes: 10,
  pause: false,
  sharePercent: 15,
  contextTokens: 200_000,
};

export const CONTEXT_WATCH_KEYS = {
  compaction_loop_count: { min: 1, max: 1000, int: true },
  compaction_loop_minutes: { min: 1, max: 1440, int: true },
  instruction_share_percent: { min: 1, max: 100, int: false },
  context_tokens: { min: 1000, max: 100_000_000, int: true },
} as const;

function num(
  b: Record<string, unknown>,
  key: keyof typeof CONTEXT_WATCH_KEYS,
  dflt: number,
): number {
  const v = b[key];
  const l = CONTEXT_WATCH_KEYS[key];
  return typeof v === "number" &&
    Number.isFinite(v) &&
    v >= l.min &&
    v <= l.max &&
    (!l.int || Number.isInteger(v))
    ? v
    : dflt;
}

export function contextWatchSettings(block: unknown): ContextWatchSettings {
  const b =
    block && typeof block === "object" && !Array.isArray(block)
      ? (block as Record<string, unknown>)
      : {};
  const d = CONTEXT_WATCH_DEFAULTS;
  return {
    loopCount: num(b, "compaction_loop_count", d.loopCount),
    loopMinutes: num(b, "compaction_loop_minutes", d.loopMinutes),
    pause:
      typeof b.pause_after_loop === "boolean" ? b.pause_after_loop : d.pause,
    sharePercent: num(b, "instruction_share_percent", d.sharePercent),
    contextTokens: num(b, "context_tokens", d.contextTokens),
  };
}

export function contextTokensFor(
  model: string | undefined,
  version: string | undefined,
  fallback: number,
): number {
  return /\[1m\]/i.test(`${model ?? ""} ${version ?? ""}`)
    ? 1_000_000
    : fallback;
}

export interface InstructionFile {
  path: string;
  bytes: number;
  user?: true;
}

const FOLDER_FILES = [
  "CLAUDE.md",
  "CLAUDE.local.md",
  path.join(".claude", "CLAUDE.md"),
  "AGENTS.md",
];

export function instructionFiles(
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): InstructionFile[] {
  const home = path.resolve(env.HOME || os.homedir());
  const config = env.CLAUDE_CONFIG_DIR || path.join(home, ".claude");
  const out: InstructionFile[] = [];
  const seen = new Set<string>();
  const userFiles = new Set(
    [
      path.join(config, "CLAUDE.md"),
      path.join(home, ".claude", "CLAUDE.md"),
    ].map(realOrSelf),
  );
  const add = (p: string) => {
    const real = realOrSelf(p);
    if (seen.has(real)) return;
    seen.add(real);
    try {
      const st = fs.statSync(p);
      if (st.isFile())
        out.push({
          path: p,
          bytes: st.size,
          ...(userFiles.has(real) ? { user: true } : {}),
        });
    } catch {
      /* empty */
    }
  };
  add(path.join(config, "CLAUDE.md"));
  const homes = [...new Set([home, realOrSelf(home)])];
  const isHome = (d: string) => homes.includes(d);
  const underHome = (d: string) =>
    homes.some((h) => d === h || d.startsWith(h + path.sep));
  let dir = path.resolve(cwd);
  const inHome = underHome(dir);
  for (;;) {
    const parent = path.dirname(dir);
    if (parent === dir) break;
    for (const f of FOLDER_FILES) add(path.join(dir, f));
    if (isHome(dir)) break;
    if (!inHome && fs.existsSync(path.join(dir, ".git"))) break;
    dir = parent;
  }
  return out;
}

export interface InstructionCheck {
  at: string;
  files: number;
  totalBytes: number;
  tokens: number;
  contextTokens: number;
  sharePercent: number;
  over: boolean;
  largest?: { path: string; bytes: number };
}

function realOrSelf(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

function shownPath(f: InstructionFile, cwd: string, home: string): string {
  if (!f.user) return path.relative(cwd, f.path) || path.basename(f.path);
  const real = realOrSelf(f.path);
  for (const [p, h] of [
    [f.path, home],
    [real, realOrSelf(home)],
  ])
    if (p.startsWith(h + path.sep)) return `~${path.sep}${path.relative(h, p)}`;
  return f.path;
}

export function instructionCheck(
  files: readonly InstructionFile[],
  cwd: string,
  o: { sharePercent: number; contextTokens: number; home?: string },
  now: Date = new Date(),
): InstructionCheck {
  const totalBytes = files.reduce((n, f) => n + f.bytes, 0);
  const tokens = Math.ceil(totalBytes / 4);
  const limit = (o.contextTokens * o.sharePercent) / 100;
  const big = files.reduce<InstructionFile | null>(
    (a, f) => (!a || f.bytes > a.bytes ? f : a),
    null,
  );
  const home = path.resolve(o.home ?? os.homedir());
  return {
    at: now.toISOString(),
    files: files.length,
    totalBytes,
    tokens,
    contextTokens: o.contextTokens,
    sharePercent: o.sharePercent,
    over: tokens > limit,
    ...(big
      ? {
          largest: {
            path: shownPath(big, path.resolve(cwd), home),
            bytes: big.bytes,
          },
        }
      : {}),
  };
}

export function sizeText(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${Math.round(bytes / 1024)} KB`;
}

export function instructionWarning(c: InstructionCheck): string {
  const big = c.largest
    ? `; the largest is ${c.largest.path} (${sizeText(c.largest.bytes)})`
    : "";
  return `instruction files are ${sizeText(c.totalBytes)}, about ${c.tokens} tokens: more than ${c.sharePercent}% of a ${c.contextTokens}-token context, loaded again after every compaction${big}`;
}

export const INSTRUCTIONS_FILE = "instructions.json";

export function writeInstructionCheck(
  filesDir: string,
  c: InstructionCheck,
): void {
  try {
    writePrivate(
      path.join(filesDir, INSTRUCTIONS_FILE),
      JSON.stringify(c) + "\n",
      { rebuildable: true },
    );
  } catch {
    /* empty */
  }
}

export function readInstructionCheck(
  filesDir: string,
): InstructionCheck | null {
  try {
    const v = JSON.parse(
      fs.readFileSync(path.join(filesDir, INSTRUCTIONS_FILE), "utf-8"),
    ) as InstructionCheck;
    return v && typeof v.totalBytes === "number" && typeof v.over === "boolean"
      ? v
      : null;
  } catch {
    return null;
  }
}

export interface CompactingState {
  token: string | null;
  active: boolean;
  rangAt?: string;
  count?: number;
  lastAt?: string;
  paused?: boolean;
  clearedAt?: string;
}

export const COMPACTING_FILE = "compacting.json";

export function readCompacting(filesDir: string): CompactingState | null {
  try {
    const v = JSON.parse(
      fs.readFileSync(path.join(filesDir, COMPACTING_FILE), "utf-8"),
    ) as CompactingState;
    return v && typeof v.active === "boolean" ? v : null;
  } catch {
    return null;
  }
}

export function writeCompacting(filesDir: string, s: CompactingState): void {
  writePrivate(path.join(filesDir, COMPACTING_FILE), JSON.stringify(s) + "\n");
}

export function stepCompacting(
  prev: CompactingState | null,
  list: readonly Compaction[],
  token: string | null,
  now: number,
  s: Pick<ContextWatchSettings, "loopCount" | "loopMinutes" | "pause">,
): { state: CompactingState; ring: boolean } {
  const base: CompactingState =
    prev && prev.token === token ? prev : { token, active: false };
  const cleared = base.clearedAt ? Date.parse(base.clearedAt) : -Infinity;
  const from = now - s.loopMinutes * 60_000;
  const recent = list.filter((c) => c.auto && c.at > cleared && c.at >= from);
  const looping = recent.length > s.loopCount;
  if (looping) {
    const lastAt = new Date(Math.max(...recent.map((c) => c.at))).toISOString();
    if (base.active)
      return {
        state: { ...base, count: recent.length, lastAt },
        ring: false,
      };
    return {
      state: {
        ...base,
        active: true,
        rangAt: new Date(now).toISOString(),
        count: recent.length,
        lastAt,
        ...(s.pause || base.paused ? { paused: true } : {}),
      },
      ring: true,
    };
  }
  if (!base.active) return { state: base, ring: false };
  return { state: { ...base, active: false }, ring: false };
}

export function clearCompacting(
  token: string | null,
  now: Date = new Date(),
): CompactingState {
  return { token, active: false, clearedAt: now.toISOString() };
}
