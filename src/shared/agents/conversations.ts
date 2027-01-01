import * as fs from "fs";
import * as path from "path";
import { claudeProjectsDir } from "../usage/paths.js";
import { cleanName } from "./transcript-follow.js";
import { endingQuestion } from "./guardrails/attention-hook.js";
import { TURN_READ_MAX_BYTES } from "./limit-defaults.js";
import { MTIME_TICK_MS, statSettled } from "../stat-settled.js";

export interface RuntimeConversation {
  id: string;
  title: string | null;
  lastAt: string;
  cwd: string;
  model?: string;
  mcp?: string[];
}

export const ENDS_BYTES = 64 * 1024;
export const OPEN_ELSEWHERE_MS = 60_000;
export const MAX_CONVERSATIONS = 50;

export const OPEN_ELSEWHERE_MESSAGE =
  "Still open in another terminal. Close it there first";

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export function claudeSlug(dir: string): string {
  return dir.replace(/[^A-Za-z0-9]/g, "-");
}

function within(p: string, dir: string): boolean {
  const rel = path.relative(dir, p);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export function readEnds(
  file: string,
  bytes = ENDS_BYTES,
): { head: string[]; tail: string[] } {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const read = (at: number, n: number) => {
      const buf = Buffer.alloc(n);
      const got = fs.readSync(fd, buf, 0, n, at);
      return buf.subarray(0, got).toString("utf-8");
    };
    const headText = read(0, Math.min(size, bytes));
    const head = headText.split("\n");
    if (size <= bytes) return { head: head.filter(Boolean), tail: [] };
    head.pop();
    const start = Math.max(bytes, size - bytes);
    const tail = read(start, size - start).split("\n");
    tail.shift();
    return { head: head.filter(Boolean), tail: tail.filter(Boolean) };
  } finally {
    fs.closeSync(fd);
  }
}

function parse(line: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(line) as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function userText(rec: Record<string, unknown>): string {
  const content = (rec.message as { content?: unknown } | undefined)?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const first = content.find(
    (c) => (c as { type?: unknown })?.type === "text",
  ) as { text?: unknown } | undefined;
  return typeof first?.text === "string" ? first.text : "";
}

const SHELL_ECHO_RE = /^<(bash-input|bash-stdout|bash-stderr)>/;
const LOCAL_OUTPUT_RE = /^<(local-command-stdout|local-command-stderr)>/;

export function notATurn(rec: Record<string, unknown>): boolean {
  if (rec.type !== "user") return false;
  if (
    rec.isMeta === true ||
    rec.isCompactSummary === true ||
    rec.isVisibleInTranscriptOnly === true ||
    rec.queueTranscriptOnly === true
  )
    return true;
  const text = userText(rec).trimStart();
  return SHELL_ECHO_RE.test(text) || LOCAL_OUTPUT_RE.test(text);
}

function promptText(rec: Record<string, unknown>): string | null {
  if (rec.type !== "user" || notATurn(rec)) return null;
  const msg = rec.message as { content?: unknown } | undefined;
  let text: unknown = msg?.content;
  if (Array.isArray(text)) {
    const first = text.find(
      (c) => (c as { type?: unknown })?.type === "text",
    ) as { text?: unknown } | undefined;
    text = first?.text;
  }
  if (typeof text !== "string") return null;
  if (text.trimStart().startsWith("<")) return null;
  return cleanName(text);
}

const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/;
const MCP_TOOL_RE = /^mcp__([A-Za-z0-9_.-]+?)__[A-Za-z0-9_.-]+$/;

function toolNames(rec: Record<string, unknown>): string[] {
  const content = (rec.message as { content?: unknown } | undefined)?.content;
  if (!Array.isArray(content)) return [];
  return content.flatMap((c) => {
    const b = c as { type?: unknown; name?: unknown };
    return b?.type === "tool_use" && typeof b.name === "string" ? [b.name] : [];
  });
}

export interface TranscriptSummary {
  cwd: string | null;
  title: string | null;
  model: string | null;
  mcp: string[];
}

export function transcriptSummary(
  file: string,
  bytes = ENDS_BYTES,
): TranscriptSummary {
  const { head, tail } = readEnds(file, bytes);
  let cwd: string | null = null;
  let prompt: string | null = null;
  let title: string | null = null;
  let model: string | null = null;
  const mcp = new Set<string>();
  const titleIn = (line: string) => {
    if (!line.includes("custom-title")) return;
    const r = parse(line);
    if (r?.type === "custom-title") title = cleanName(r.customTitle) ?? title;
  };
  const assistantIn = (line: string) => {
    if (!line.includes('"assistant"')) return;
    const r = parse(line);
    if (r?.type !== "assistant") return;
    const m = (r.message as { model?: unknown } | undefined)?.model;
    if (typeof m === "string" && MODEL_RE.test(m) && m !== "<synthetic>")
      model = m;
    for (const n of toolNames(r)) {
      const hit = MCP_TOOL_RE.exec(n);
      if (hit) mcp.add(hit[1]);
    }
  };
  for (const line of head) {
    titleIn(line);
    assistantIn(line);
    if (cwd && prompt) continue;
    if (!line.includes('"cwd"') && !line.includes('"user"')) continue;
    const r = parse(line);
    if (!r) continue;
    if (!cwd && typeof r.cwd === "string" && path.isAbsolute(r.cwd))
      cwd = r.cwd;
    prompt ??= promptText(r);
  }
  for (const line of tail) {
    titleIn(line);
    assistantIn(line);
  }
  return { cwd, title: title ?? prompt, model, mcp: [...mcp].sort() };
}

export const TURN_QUIET_MS = 5_000;

export { TURN_READ_MAX_BYTES };

type TurnVerdict = boolean | "quiet" | null;

interface TurnRead {
  v: TurnVerdict;
  at?: number;
}

const turnCache = new Map<
  string,
  {
    size: number;
    mtimeMs: number;
    readAt: number;
    bytes: number;
    max: number;
    r: TurnRead;
  }
>();

export { MTIME_TICK_MS };
const TURN_CACHE_MAX = 256;

export function resetTurnCache(): void {
  turnCache.clear();
}

export function transcriptBusy(
  file: string | null,
  now = Date.now(),
  bytes = ENDS_BYTES,
  maxBytes = TURN_READ_MAX_BYTES,
  since?: number,
): boolean | null {
  if (!file) return false;
  let st: fs.Stats;
  try {
    st = fs.statSync(file);
  } catch {
    return false;
  }
  const hit = turnCache.get(file);
  const readAt = Date.now();
  const r =
    hit &&
    hit.size === st.size &&
    hit.mtimeMs === st.mtimeMs &&
    statSettled(hit, hit.readAt) &&
    hit.bytes === bytes &&
    hit.max === maxBytes
      ? hit.r
      : turnVerdict(file, bytes, maxBytes);
  const { v, at } = r;
  if (
    !hit ||
    hit.r !== r ||
    hit.size !== st.size ||
    hit.mtimeMs !== st.mtimeMs
  ) {
    turnCache.delete(file);
    turnCache.set(file, {
      size: st.size,
      mtimeMs: st.mtimeMs,
      readAt,
      bytes,
      max: maxBytes,
      r,
    });
    if (turnCache.size > TURN_CACHE_MAX)
      turnCache.delete(turnCache.keys().next().value as string);
  }
  if (
    (v === true || v === "quiet") &&
    since !== undefined &&
    Number.isFinite(since) &&
    at !== undefined &&
    at < since
  )
    return false;
  return v === "quiet" ? now - st.mtimeMs < TURN_QUIET_MS : v;
}

function turnVerdict(file: string, bytes: number, maxBytes: number): TurnRead {
  for (let want = Math.max(1, Math.min(bytes, maxBytes)); ; want *= 4) {
    const { lines, whole } = readTail(file, Math.min(want, maxBytes));
    const r = lastTurnBusy(lines);
    if (r.v !== null) return r;
    if (whole) return { v: false };
    if (want >= maxBytes) return { v: null };
  }
}

function readTail(
  file: string,
  bytes: number,
): { lines: string[]; whole: boolean } {
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch {
    return { lines: [], whole: true };
  }
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    const got = fs.readSync(fd, buf, 0, buf.length, start);
    const lines = buf.subarray(0, got).toString("utf-8").split("\n");
    if (start > 0) lines.shift();
    return { lines: lines.filter(Boolean), whole: start === 0 };
  } finally {
    fs.closeSync(fd);
  }
}

function lastTurnBusy(lines: string[]): TurnRead {
  let localCommand = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    const system = line.includes('"local_command"');
    if (!system && !line.includes('"user"') && !line.includes('"assistant"'))
      continue;
    const r = parse(line);
    if (!r || r.isSidechain === true) continue;
    if (r.type === "system" && r.subtype === "local_command") {
      const content = String(r.content ?? "").trimStart();
      if (LOCAL_OUTPUT_RE.test(content)) localCommand = true;
      else if (content.startsWith("<command-name>")) localCommand = false;
      continue;
    }
    if (r.type !== "user" && r.type !== "assistant") continue;
    if (notATurn(r)) {
      if (LOCAL_OUTPUT_RE.test(userText(r).trimStart())) localCommand = true;
      continue;
    }
    if (
      localCommand &&
      r.type === "user" &&
      userText(r).trimStart().startsWith("<command-name>")
    ) {
      localCommand = false;
      continue;
    }
    localCommand = false;
    const t =
      typeof r.timestamp === "string" ? Date.parse(r.timestamp) : Number.NaN;
    return { v: turnRecordBusy(r), ...(Number.isFinite(t) ? { at: t } : {}) };
  }
  return { v: null };
}

function turnRecordBusy(r: Record<string, unknown>): TurnVerdict {
  if (r.type === "assistant") {
    const msg = r.message as { stop_reason?: unknown } | undefined;
    const stop = msg?.stop_reason;
    if (stop === "tool_use" || toolNames(r).length) return true;
    if (
      stop === "end_turn" ||
      stop === "stop_sequence" ||
      stop === "max_tokens"
    )
      return false;
    return "quiet";
  }
  return !userText(r).startsWith("[Request interrupted");
}

export function lastTurnFailed(
  file: string | null,
  bytes = ENDS_BYTES,
  maxBytes = TURN_READ_MAX_BYTES,
): boolean {
  if (!file) return false;
  for (let want = Math.max(1, Math.min(bytes, maxBytes)); ; want *= 4) {
    const { lines, whole } = readTail(file, Math.min(want, maxBytes));
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes('"assistant"') && !lines[i].includes('"user"'))
        continue;
      const r = parse(lines[i]);
      if (!r || r.isSidechain === true || notATurn(r)) continue;
      if (r.type !== "user" && r.type !== "assistant") continue;
      return r.isApiErrorMessage === true;
    }
    if (whole || want >= maxBytes) return false;
  }
}

export function lastAnswerQuestion(
  file: string | null,
  bytes = ENDS_BYTES,
  maxBytes = TURN_READ_MAX_BYTES,
): string | null {
  if (!file) return null;
  for (let want = Math.max(1, Math.min(bytes, maxBytes)); ; want *= 4) {
    const { lines, whole } = readTail(file, Math.min(want, maxBytes));
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes('"assistant"') && !lines[i].includes('"user"'))
        continue;
      const r = parse(lines[i]);
      if (!r || r.isSidechain === true) continue;
      if (r.type === "user") {
        if (notATurn(r)) continue;
        return null;
      }
      if (r.type !== "assistant") continue;
      const msg = r.message as
        | { stop_reason?: unknown; content?: unknown }
        | undefined;
      if (msg?.stop_reason !== "end_turn") return null;
      const parts = Array.isArray(msg.content) ? msg.content : [];
      const text = parts
        .map((c) =>
          c &&
          typeof c === "object" &&
          (c as { type?: unknown }).type === "text"
            ? String((c as { text?: unknown }).text ?? "")
            : "",
        )
        .join("\n")
        .trim();
      return endingQuestion(text);
    }
    if (whole || want >= maxBytes) return null;
  }
}

export function lastPrompt(
  file: string | null,
  bytes = ENDS_BYTES,
  maxBytes = TURN_READ_MAX_BYTES,
): { text: string; at?: string } | null {
  if (!file) return null;
  for (let want = Math.max(1, Math.min(bytes, maxBytes)); ; want *= 4) {
    const { lines, whole } = readTail(file, Math.min(want, maxBytes));
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes('"user"')) continue;
      const r = parse(lines[i]);
      if (!r || r.isSidechain === true) continue;
      const text = promptText(r);
      if (!text) continue;
      return typeof r.timestamp === "string"
        ? { text, at: r.timestamp }
        : { text };
    }
    if (whole || want >= maxBytes) return null;
  }
}

function forms(dir: string): string[] {
  const out = [path.resolve(dir)];
  try {
    const real = fs.realpathSync(dir);
    if (!out.includes(real)) out.push(real);
  } catch {
    /* empty */
  }
  return out;
}

export interface ConversationScope {
  under: string[];
  exact?: string[];
}

export function claudeConversations(
  scope: string | ConversationScope,
  env: NodeJS.ProcessEnv = process.env,
): RuntimeConversation[] {
  const sc = typeof scope === "string" ? { under: [scope] } : scope;
  const root = claudeProjectsDir(env);
  const dirs = sc.under.flatMap(forms);
  const exact = (sc.exact ?? []).flatMap(forms);
  const slugs = [...dirs, ...exact].map(claudeSlug);
  let projects: string[];
  try {
    projects = fs.readdirSync(root);
  } catch {
    return [];
  }
  const files: { id: string; file: string; mtimeMs: number }[] = [];
  for (const p of projects) {
    if (!slugs.some((s) => p === s || p.startsWith(`${s}-`))) continue;
    let names: string[];
    try {
      names = fs.readdirSync(path.join(root, p));
    } catch {
      continue;
    }
    for (const n of names) {
      if (!n.endsWith(".jsonl")) continue;
      const id = n.slice(0, -".jsonl".length);
      if (!ID_RE.test(id)) continue;
      const file = path.join(root, p, n);
      try {
        const st = fs.statSync(file);
        if (st.isFile() && st.size > 0)
          files.push({ id, file, mtimeMs: st.mtimeMs });
      } catch {
        /* empty */
      }
    }
  }
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const out: RuntimeConversation[] = [];
  const seen = new Set<string>();
  for (const f of files) {
    if (out.length >= MAX_CONVERSATIONS) break;
    if (seen.has(f.id)) continue;
    let s: ReturnType<typeof transcriptSummary>;
    try {
      s = transcriptSummary(f.file);
    } catch {
      continue;
    }
    const cwd = s.cwd;
    if (
      !cwd ||
      !(
        dirs.some((d) => within(cwd, d)) ||
        exact.some((d) => path.resolve(cwd) === d)
      )
    )
      continue;
    seen.add(f.id);
    out.push({
      id: f.id,
      title: s.title,
      lastAt: new Date(f.mtimeMs).toISOString(),
      cwd,
      ...(s.model ? { model: s.model } : {}),
      ...(s.mcp.length ? { mcp: s.mcp } : {}),
    });
  }
  return out;
}

export function inScope(cwd: string, scope: ConversationScope): boolean {
  return (
    scope.under.flatMap(forms).some((d) => within(cwd, d)) ||
    (scope.exact ?? []).flatMap(forms).some((d) => path.resolve(cwd) === d)
  );
}

export function openElsewhere(lastAt: string, now = Date.now()): boolean {
  const t = Date.parse(lastAt);
  return Number.isFinite(t) && now - t < OPEN_ELSEWHERE_MS;
}

export const MAX_OUTSIDE_SCAN = 400;

export function claudeConversationsWhere(
  accept: (cwd: string) => boolean,
  env: NodeJS.ProcessEnv = process.env,
): RuntimeConversation[] {
  const root = claudeProjectsDir(env);
  let projects: string[];
  try {
    projects = fs.readdirSync(root);
  } catch {
    return [];
  }
  const files: { id: string; file: string; mtimeMs: number }[] = [];
  for (const p of projects) {
    let names: string[];
    try {
      names = fs.readdirSync(path.join(root, p));
    } catch {
      continue;
    }
    for (const n of names) {
      if (!n.endsWith(".jsonl")) continue;
      const id = n.slice(0, -".jsonl".length);
      if (!ID_RE.test(id)) continue;
      const file = path.join(root, p, n);
      try {
        const st = fs.statSync(file);
        if (st.isFile() && st.size > 0)
          files.push({ id, file, mtimeMs: st.mtimeMs });
      } catch {
        /* empty */
      }
    }
  }
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const out: RuntimeConversation[] = [];
  const seen = new Set<string>();
  for (const f of files.slice(0, MAX_OUTSIDE_SCAN)) {
    if (out.length >= MAX_CONVERSATIONS) break;
    if (seen.has(f.id)) continue;
    let s: ReturnType<typeof transcriptSummary>;
    try {
      s = transcriptSummary(f.file);
    } catch {
      continue;
    }
    if (!s.cwd || !accept(s.cwd)) continue;
    seen.add(f.id);
    out.push({
      id: f.id,
      title: s.title,
      lastAt: new Date(f.mtimeMs).toISOString(),
      cwd: s.cwd,
      ...(s.model ? { model: s.model } : {}),
      ...(s.mcp.length ? { mcp: s.mcp } : {}),
    });
  }
  return out;
}
