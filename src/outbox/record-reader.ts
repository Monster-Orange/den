import * as fs from "node:fs";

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

const HANDOVER_SLACK_MS = 5000;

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

const WRAP_HEAD = "Another Claude session sent a message:\n"; // words-ok: Claude Code's own record text, never shown
const WRAP_NOTE = "\n\nThis came from another Claude session"; // words-ok: Claude Code's own record text, never shown

const unwrapped = (said: string): string | null => {
  if (!said.startsWith(WRAP_HEAD)) return null;
  const end = said.lastIndexOf(WRAP_NOTE);
  return end < WRAP_HEAD.length ? null : said.slice(WRAP_HEAD.length, end);
};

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

export const recordQueuedText = (file: string, text: string, sinceMs: number): number => {
  if (!text) return 0;
  let n = 0;
  for (const line of (tail(file) ?? "").split("\n")) {
    if (!line.startsWith("{") || !line.includes('"queue-operation"')) continue;
    try {
      const o = JSON.parse(line) as { type?: unknown; operation?: unknown; content?: unknown; timestamp?: unknown };
      if (o.type !== "queue-operation" || o.content !== text || beforeHandover(o.timestamp, sinceMs)) continue;
      if (o.operation === "enqueue") n += 1;
      else if (o.operation === "popAll") n -= 1;
    } catch {
      continue;
    }
  }
  return n;
};
