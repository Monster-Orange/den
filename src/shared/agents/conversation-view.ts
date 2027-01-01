import * as fs from "node:fs";
import { redactSecrets } from "../../secrets/redact.js";
import { summarizeToolInput } from "./claude-helpers.js";
import {
  attribute,
  type Attributed,
  type ItemSender,
} from "./conversation-senders.js";
import { notATurn } from "./conversations.js";
import type { MsgState, OutboxMsg } from "../../outbox/outbox.js";

export interface ConversationItem {
  id: string;
  kind: "incoming" | "text" | "tool";
  text: string;
  tool?: string;
  at?: number;
  truncated?: boolean;
  redacted?: boolean;
  from?: ItemSender;
  state?: MsgState;
  reason?: string;
}

export interface PendingMessage {
  id: string;
  text: string;
  state: MsgState;
  reason?: string;
  redacted?: boolean;
}

export interface ConversationPage {
  items: ConversationItem[];
  older: number | null;
  pending?: PendingMessage[];
}

export interface ConversationPageOptions {
  before?: number;
  limit?: number;
  queue?: OutboxMsg[];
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

function resendable(text: string): { text: string; redacted?: true } {
  const safe = shown(text);
  return safe.text === text ? { text } : { text: safe.text, redacted: true };
}

function redactedInput(input: unknown): Json {
  return Object.fromEntries(
    Object.entries(obj(input) ?? {}).map(([k, v]) => [
      k,
      typeof v === "string" ? redactSecrets(v) : v,
    ]),
  );
}

function said(rec: Json): { rec: Json; content: unknown } | null {
  if (rec.type === "attachment") {
    const a = obj(rec.attachment);
    return a?.type === "queued_command"
      ? {
          rec: { type: "user", origin: a.origin, timestamp: rec.timestamp },
          content: a.prompt,
        }
      : null;
  }
  if (rec.type !== "user" && rec.type !== "assistant") return null;
  const kept =
    rec.isCompactSummary === true || obj(rec.origin)?.kind === "peer";
  if (!kept && notATurn(rec)) return null;
  return { rec, content: obj(rec.message)?.content };
}

function incoming(who: Attributed): Omit<ConversationItem, "id" | "at"> {
  return {
    kind: "incoming",
    ...shown(
      who.from.kind === "den" ? who.text.replace(/^Den: /, "") : who.text,
    ),
    ...(who.msg?.state === "failed" ? resendable(who.text) : {}),
    from: who.from,
    ...(who.msg ? { state: who.msg.state } : {}),
    ...(who.msg?.reason ? { reason: who.msg.reason } : {}),
  };
}

function itemsOf(
  line: Json,
  offset: number,
  queue: OutboxMsg[],
  matched: Set<string>,
): ConversationItem[] {
  const found = line.isSidechain === true ? null : said(line);
  if (!found) return [];
  const { rec, content } = found;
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
    if (b?.type === "text" && typeof b.text === "string" && b.text.trim()) {
      if (rec.type !== "user") {
        add({ kind: "text", ...shown(b.text) });
        continue;
      }
      const who = attribute(b.text, rec, queue);
      if (!who) continue;
      if (who.msg) matched.add(who.msg.id);
      add(incoming(who));
    } else if (b?.type === "tool_use" && rec.type === "assistant") {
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

function unsent(queue: OutboxMsg[], seen: Set<string>): PendingMessage[] {
  return queue
    .filter(
      (m) =>
        m.sender.kind === "person" &&
        m.state !== "delivered" &&
        !seen.has(m.id),
    )
    .map((m) => ({
      id: m.id,
      ...resendable(m.text),
      state: m.state,
      ...(m.reason ? { reason: m.reason } : {}),
    }));
}

export function readConversationPage(
  file: string,
  opts: ConversationPageOptions = {},
): ConversationPage {
  const limit = Math.max(
    1,
    Math.min(MAX_PAGE, Math.floor(opts.limit ?? CONVERSATION_PAGE)),
  );
  const queue = opts.queue ?? [];
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const end = Math.max(0, Math.min(size, Math.floor(opts.before ?? size)));
    for (let window = FIRST_WINDOW; ; window *= 2) {
      const start = Math.max(0, end - window);
      const lines = wholeLines(fd, start, end);
      const items: ConversationItem[] = [];
      const matched = new Set<string>();
      let from = lines.length;
      while (from > 0 && items.length < limit) {
        const { line, offset } = lines[--from];
        const rec = parse(line);
        if (rec) items.unshift(...itemsOf(rec, offset, queue, matched));
      }
      if (items.length < limit && start > 0 && window < MAX_WINDOW) continue;
      const first = lines[from]?.offset ?? start;
      return {
        items,
        older: first > 0 ? first : null,
        ...(opts.before === undefined
          ? { pending: unsent(queue, matched) }
          : {}),
      };
    }
  } finally {
    fs.closeSync(fd);
  }
}
