import * as fs from "node:fs";
import { notATurn } from "../shared/agents/conversations.js";

const TAIL_BYTES = 2 * 1024 * 1024;

const tail = (file: string): string | null => {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - TAIL_BYTES);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    return buf.toString("utf8");
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
};

const marker = (id: string): RegExp =>
  new RegExp(`\\[den:${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\] ]`, "g");

const inboundText = (line: string): string | null => {
  if (!line.startsWith("{")) return line;
  try {
    const o = JSON.parse(line) as {
      type?: unknown;
      message?: { content?: unknown };
      attachment?: { type?: unknown; prompt?: unknown; content?: unknown };
    };
    if (o.type === "user") {
      const c = o.message?.content;
      if (typeof c === "string") return c;
      if (!Array.isArray(c)) return null;
      return c
        .filter((b: { type?: unknown }) => b.type === "text")
        .map((b: { text?: unknown }) => String(b.text ?? ""))
        .join("\n");
    }
    if (o.type === "attachment" && o.attachment?.type === "queued_command") {
      const a = o.attachment;
      return typeof a.prompt === "string" ? a.prompt : typeof a.content === "string" ? a.content : null;
    }
    return null;
  } catch {
    return null;
  }
};

export const recordCountId = (file: string, id: string): number => {
  if (!id) return 0;
  const text = tail(file);
  if (text === null) return 0;
  const re = marker(id);
  let n = 0;
  for (const line of text.split("\n")) {
    if (!line.includes("[den:")) continue;
    const said = inboundText(line);
    if (said !== null) n += (said.match(re) ?? []).length;
  }
  return n;
};

export const recordHasId = (file: string, id: string): boolean => recordCountId(file, id) > 0;

export const recordSeenId = (file: string | null, id: string): boolean | null => {
  if (file === null) return false;
  return tail(file) === null ? null : recordHasId(file, id);
};

const HANDOVER_SLACK_MS = 5000;

export const recordStartsAfter = (file: string, sinceMs: number): boolean => {
  const text = tail(file);
  if (text === null || fs.statSync(file).size <= TAIL_BYTES) return false;
  const first = /"timestamp":"([^"]+)"/.exec(text)?.[1];
  return first === undefined || Date.parse(first) > sinceMs - HANDOVER_SLACK_MS;
};

const beforeHandover = (timestamp: unknown, sinceMs: number): boolean =>
  typeof timestamp === "string" && Date.parse(timestamp) < sinceMs - HANDOVER_SLACK_MS;

const queueOperation = (line: string, sinceMs: number): string | null => {
  try {
    const o = JSON.parse(line) as { type?: unknown; operation?: unknown; timestamp?: unknown };
    if (beforeHandover(o.timestamp, sinceMs)) return null;
    return o.type === "queue-operation" && typeof o.operation === "string" ? o.operation : null;
  } catch {
    return null;
  }
};

const lastQueueOp = (file: string, id: string, sinceMs = 0): string | null => {
  if (!id) return null;
  const text = tail(file);
  if (text === null) return null;
  const re = marker(id);
  let last: string | null = null;
  for (const line of text.split("\n")) {
    if (!line.includes("[den:") || !line.startsWith("{")) continue;
    re.lastIndex = 0;
    if (!re.test(line)) continue;
    const op = queueOperation(line, sinceMs);
    if (op !== null) last = op;
  }
  return last;
};

export const recordQueuedId = (file: string, id: string, sinceMs = 0): boolean =>
  lastQueueOp(file, id, sinceMs) === "enqueue";

export const recordTakenBackId = (file: string, id: string): boolean => lastQueueOp(file, id) === "popAll";

export const recordHeldId = (file: string, id: string, sinceMs = 0): boolean => {
  if (!id) return false;
  const text = tail(file);
  if (text === null) return false;
  const re = new RegExp(`«den:${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s»]`);
  return text.split("\n").some((line) => {
    if (!line.startsWith("{") || !line.includes("«den:")) return false;
    try {
      const o = JSON.parse(line) as { type?: unknown; subtype?: unknown; content?: unknown; timestamp?: unknown };
      if (beforeHandover(o.timestamp, sinceMs)) return false;
      return o.type === "system" && o.subtype === "informational" && typeof o.content === "string" && re.test(o.content);
    } catch {
      return false;
    }
  });
};

const WRAPPED = /^Another Claude session sent a message:\n([\s\S]*)\n\nThis came from another Claude session/;

const unwrapped = (said: string): string | null => WRAPPED.exec(said)?.[1] ?? null;

type Line = {
  type?: unknown;
  timestamp?: unknown;
  origin?: { kind?: unknown };
  attachment?: { type?: unknown; origin?: { kind?: unknown } };
};

const saysText = (line: string, o: Line, text: string): boolean => {
  if (o.type === "user") {
    const said = inboundText(line);
    return said === text || (o.origin?.kind === "peer" && unwrapped(said ?? "") === text);
  }
  const a = o.attachment;
  return o.type === "attachment" && a?.type === "queued_command" && a.origin?.kind === "peer" && inboundText(line) === text;
};

export const recordHoldsText = (file: string, text: string, afterMs: number): boolean => {
  const needle = text.trim();
  if (!needle) return false;
  let queued = false;
  for (const line of (tail(file) ?? "").split("\n")) {
    if (!line.startsWith("{") || !/"(user|queued_command|queue-operation)"/.test(line)) continue;
    try {
      const o = JSON.parse(line) as Line & { operation?: unknown; content?: unknown };
      const at = typeof o.timestamp === "string" ? Date.parse(o.timestamp) : Number.NaN;
      if (!(at >= afterMs)) continue;
      if (o.type === "queue-operation") {
        if (o.operation === "popAll") queued = false;
        else if (o.operation === "enqueue" && typeof o.content === "string") queued ||= o.content.includes(needle);
        continue;
      }
      const said = o.type === "user" || o.attachment?.type === "queued_command";
      if (said && (inboundText(line) ?? "").includes(needle)) return true;
    } catch {
      continue;
    }
  }
  return queued;
};

export const recordCountText = (file: string, text: string, afterMs: number): number => {
  if (!text) return 0;
  const tailText = tail(file);
  if (tailText === null) return 0;
  let n = 0;
  for (const line of tailText.split("\n")) {
    if (!line.startsWith("{") || !(line.includes('"user"') || line.includes('"queued_command"'))) continue;
    try {
      const o = JSON.parse(line) as Line;
      const at = typeof o.timestamp === "string" ? Date.parse(o.timestamp) : Number.NaN;
      if (!Number.isNaN(at) && at < afterMs) continue;
      if (saysText(line, o, text)) n += 1;
    } catch {
      continue;
    }
  }
  return n;
};

type QueueScan = { at: number; queue: { content: unknown; counts: boolean }[] };
const MAX_SCANS = 64;
const scans = new Map<string, QueueScan>();

const readAt = (fd: number, at: number, length: number): Buffer => {
  const buf = Buffer.alloc(length);
  return buf.subarray(0, fs.readSync(fd, buf, 0, length, at));
};

const firstStamp = (chunk: string): number => {
  for (const line of chunk.split("\n").slice(1)) {
    try {
      const at = Date.parse((JSON.parse(line) as { timestamp?: string }).timestamp ?? "");
      if (!Number.isNaN(at)) return at;
    } catch {
      continue;
    }
  }
  return Number.NaN;
};

const scanStart = (fd: number, size: number, sinceMs: number): number => {
  let at = size;
  while (at > 0) {
    const end = at;
    at = Math.max(0, at - TAIL_BYTES);
    if (firstStamp(readAt(fd, at, end - at).toString("utf8")) < sinceMs - HANDOVER_SLACK_MS) break;
  }
  return Math.max(0, at - TAIL_BYTES);
};

const replay = (scan: QueueScan, line: string, text: string, sinceMs: number): void => {
  if (!line.startsWith("{") || !line.includes('"queue-operation"')) return;
  try {
    const o = JSON.parse(line) as { type?: unknown; operation?: unknown; content?: unknown; timestamp?: unknown };
    if (o.type !== "queue-operation") return;
    if (o.operation === "enqueue") {
      scan.queue.push({ content: o.content, counts: o.content === text && !beforeHandover(o.timestamp, sinceMs) });
      return;
    }
    const taken = typeof o.content === "string" ? scan.queue.findIndex((q) => q.content === o.content) : 0;
    if (taken >= 0) scan.queue.splice(taken, 1);
  } catch {
    return;
  }
};

const scanFrom = (key: string, fd: number, size: number, sinceMs: number): QueueScan => {
  const known = scans.get(key);
  if (known && known.at <= size) return known;
  const scan: QueueScan = { at: scanStart(fd, size, sinceMs), queue: [] };
  scans.delete(key);
  scans.set(key, scan);
  if (scans.size > MAX_SCANS) scans.delete(scans.keys().next().value as string);
  return scan;
};

export const recordQueuedText = (file: string, text: string, sinceMs: number): number => {
  if (!text) return 0;
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const scan = scanFrom(`${file}\0${sinceMs}\0${text}`, fd, size, sinceMs);
    const fresh = readAt(fd, scan.at, size - scan.at);
    const whole = fresh.subarray(0, fresh.lastIndexOf(10) + 1);
    for (const line of whole.toString("utf8").split("\n")) replay(scan, line, text, sinceMs);
    scan.at += whole.length;
    return scan.queue.filter((q) => q.counts).length;
  } catch {
    return 0;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
};

const FINISHED = new Set(["end_turn", "stop_sequence", "max_tokens"]);
const plain = (s: string): string => s.replace(/\r\n?/g, "\n").trim();

type TurnLine = Record<string, unknown> & {
  message?: { stop_reason?: unknown; content?: unknown };
};

const turnLine = (line: string): TurnLine | null => {
  try {
    return JSON.parse(line) as TurnLine;
  } catch {
    return null;
  }
};

const finishes = (o: TurnLine): boolean => {
  const content = o.message?.content;
  const calls =
    Array.isArray(content) &&
    content.some((b: { type?: unknown }) => b.type === "tool_use");
  return !calls && FINISHED.has(String(o.message?.stop_reason));
};

const readSince = (
  line: string,
  o: TurnLine,
  sinceMs: number,
): string | null => {
  if (
    o.queueTranscriptOnly === true ||
    o.isVisibleInTranscriptOnly === true ||
    o.isCompactSummary === true
  )
    return null;
  return Date.parse(String(o.timestamp)) >= sinceMs ? inboundText(line) : null;
};

export const recordTurnEnded = (
  file: string,
  said: readonly string[],
  sinceMs: number,
): boolean => {
  const text = tail(file);
  if (!said.length || !text?.endsWith("\n")) return false;
  const unread = new Set(said.map(plain));
  let ended = false;
  for (const line of text.split("\n")) {
    if (!line) continue;
    const o = turnLine(line);
    if (!o) ended = false;
    if (!o || o.isSidechain === true) continue;
    if (o.type === "assistant") ended = finishes(o);
    if (o.type !== "user") continue;
    const got = readSince(line, o, sinceMs);
    const held =
      got === null ? [] : [...unread].filter((s) => plain(got).includes(s));
    for (const s of held) unread.delete(s);
    if (held.length || !notATurn(o)) ended = false;
  }
  return ended && unread.size === 0;
};
