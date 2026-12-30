import * as fs from "node:fs";
import { redactSecrets } from "../../secrets/redact.js";
import { summarizeToolInput } from "./claude-helpers.js";
import { notATurn } from "./conversations.js";

export interface ConversationItem {
  id: string;
  kind: "incoming" | "text" | "tool";
  text: string;
  tool?: string;
  at?: number;
  truncated?: boolean;
}

export interface ConversationPage {
  items: ConversationItem[];
  older: number | null;
}

export interface ConversationPageOptions {
  before?: number;
  limit?: number;
}

export const CONVERSATION_PAGE = 50;
const MAX_PAGE = 200;
const MAX_TEXT = 100_000;
const FIRST_WINDOW = 1024 * 1024;
const MAX_WINDOW = 16 * 1024 * 1024;

type Json = Record<string, unknown>;

const obj = (v: unknown): Json | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null;

function parse(line: string): Json | null {
  try {
    return obj(JSON.parse(line));
  } catch {
    return null;
  }
}

function shown(text: string): { text: string; truncated?: true } {
  const safe = redactSecrets(text);
  return safe.length > MAX_TEXT
    ? { text: safe.slice(0, MAX_TEXT), truncated: true }
    : { text: safe };
}

function redactedInput(input: unknown): Json {
  return Object.fromEntries(
    Object.entries(obj(input) ?? {}).map(([k, v]) => [
      k,
      typeof v === "string" ? redactSecrets(v) : v,
    ]),
  );
}

function itemsOf(rec: Json, offset: number): ConversationItem[] {
  if (rec.type !== "user" && rec.type !== "assistant") return [];
  if (rec.isSidechain === true || notATurn(rec)) return [];
  const content = obj(rec.message)?.content;
  const blocks = (
    typeof content === "string"
      ? [{ type: "text", text: content }]
      : Array.isArray(content)
        ? content
        : []
  ).map(obj);
  const at = Date.parse(String(rec.timestamp));
  const out: ConversationItem[] = [];
  const add = (item: Omit<ConversationItem, "id" | "at">) =>
    out.push({
      id: `${offset}.${out.length}`,
      ...item,
      ...(Number.isFinite(at) ? { at } : {}),
    });
  for (const b of blocks) {
    if (b?.type === "text" && typeof b.text === "string" && b.text.trim())
      add({
        kind: rec.type === "user" ? "incoming" : "text",
        ...shown(b.text),
      });
    else if (b?.type === "tool_use" && rec.type === "assistant") {
      const tool = typeof b.name === "string" ? b.name.slice(0, 80) : "tool";
      add({
        kind: "tool",
        tool,
        ...shown(summarizeToolInput(tool, redactedInput(b.input))),
      });
    }
  }
  return out;
}

function wholeLines(
  fd: number,
  start: number,
  end: number,
): { offset: number; line: string }[] {
  const buf = Buffer.alloc(end - start);
  const read = buf.subarray(0, fs.readSync(fd, buf, 0, buf.length, start));
  const out: { offset: number; line: string }[] = [];
  let at = start > 0 ? read.indexOf(10) + 1 || read.length : 0;
  while (at < read.length) {
    const nl = read.indexOf(10, at);
    const stop = nl < 0 ? read.length : nl;
    out.push({ offset: start + at, line: read.toString("utf-8", at, stop) });
    at = stop + 1;
  }
  return out;
}

export function readConversationPage(
  file: string,
  opts: ConversationPageOptions = {},
): ConversationPage {
  const limit = Math.max(
    1,
    Math.min(MAX_PAGE, Math.floor(opts.limit ?? CONVERSATION_PAGE)),
  );
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const end = Math.max(0, Math.min(size, Math.floor(opts.before ?? size)));
    for (let window = FIRST_WINDOW; ; window *= 2) {
      const start = Math.max(0, end - window);
      const lines = wholeLines(fd, start, end);
      const items: ConversationItem[] = [];
      let from = lines.length;
      while (from > 0 && items.length < limit) {
        const { line, offset } = lines[--from];
        const rec = parse(line);
        if (rec) items.unshift(...itemsOf(rec, offset));
      }
      if (items.length < limit && start > 0 && window < MAX_WINDOW) continue;
      const first = lines[from]?.offset ?? start;
      return { items, older: first > 0 ? first : null };
    }
  } finally {
    fs.closeSync(fd);
  }
}
