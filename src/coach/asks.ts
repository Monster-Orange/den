import crypto from "node:crypto";
import fs from "node:fs";
import readline from "node:readline";
import { bareIds } from "../shared/agents/handback.js";
import { redactSecrets } from "../secrets/redact.js";
import { commandProblem } from "../shared/agents/permissions.js";
import { POLL } from "../shared/usage/transcript.js";
import { FINDING_DEFAULTS } from "./settings.js";

export type AskTool = "ask_human" | "AskUserQuestion";

export interface AskSeen {
  at: number;
  tool: AskTool;
  text: string;
  problems: string[];
  answeredAt?: number;
}

export interface SendSeen {
  at: number;
  to: string;
  hash: string;
  text: string;
}

export interface RefusedSeen {
  at: number;
  label: string;
  rule?: string;
}

export interface AskStats {
  refused?: RefusedSeen[];
  polls?: { at: number; text: string }[];
  asks: AskSeen[];
  sends: SendSeen[];
  received: { at: number; from: string; fromName?: string }[];
  prompts?: { at: number; text: string }[];
}

export interface AskMetrics {
  asks: number;
  asks_per_day: number;
  ask_r12_pass_pct: number;
  ask_wait_min: number;
  asks_unanswered: number;
  sends: number;
  sends_repeated: number;
  sends_no_reply: number;
}

export const MAX_TEXT = 300;
export const SENTENCE_WORDS = FINDING_DEFAULTS.sentence_words;

const QUESTION_WORD = /^(what|which|how|why|when|where|who|whom|whose)\b/i;
const CAVEAT =
  /^\s*(?:#{1,6}\s*|\*\*)?(?:caveats?|risks?|limitations?|notes?)\s*:?\s*(?:\*\*)?\s*$/im;

export function askProblems(
  text: string,
  maxWords: number = SENTENCE_WORDS,
): string[] {
  const out: string[] = [];
  const body = String(text ?? "");
  for (const id of bareIds(body)) out.push(`"${id}" is not explained.`);
  const sentences = body
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/^\s*(?:\d+[.)]|[-*+])\s+/, "").trim())
    .filter(Boolean);
  const longest = Math.max(0, ...sentences.map((s) => s.split(/\s+/).length));
  if (longest > maxWords)
    out.push(
      `A sentence is long (${longest} words; keep each to ${maxWords}).`,
    );
  const questions = body
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.endsWith("?"));
  const numbered = (l: string) => /^\d+[.)]\s+/.test(l);
  if (questions.length > 1 && questions.some((q) => !numbered(q)))
    out.push("It asks more than one thing: number each as a yes/no question.");
  for (const q of questions) {
    const words = q.replace(/^\d+[.)]\s+/, "");
    if (/\sor\s/i.test(words) || (numbered(q) && QUESTION_WORD.test(words))) {
      out.push("A decision is not a yes/no question.");
      break;
    }
  }
  if (CAVEAT.test(body)) out.push("It has a caveat section.");
  return out;
}

function keep(text: string): string {
  const t = redactSecrets(String(text ?? ""))
    .replace(/\s+/g, " ")
    .trim();
  return t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT - 1)}…` : t;
}

const hashOf = (text: string) =>
  crypto
    .createHash("sha256")
    .update(
      String(text ?? "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim(),
    )
    .digest("hex")
    .slice(0, 16);

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((c) =>
      c && typeof c === "object" && (c as { type?: unknown }).type === "text"
        ? String((c as { text?: unknown }).text ?? "")
        : "",
    )
    .join("\n");
}

const PEER_HEAD =
  /^(?:Another Claude session sent a message:\s*)?<(?:cross-session|agent)-message\s([^>]*)>/;

function peerOf(text: string): { from: string; fromName?: string } | null {
  const head = PEER_HEAD.exec(text)?.[1];
  if (head === undefined) return null;
  const from = /\bfrom="([^"]*)"/.exec(head)?.[1] ?? "";
  const name = /\bfrom-name="([^"]*)"/.exec(head)?.[1];
  return name ? { from, fromName: name } : { from };
}

export async function mineAsks(
  file: string,
  opts: { since?: number; maxWords?: number } = {},
): Promise<AskStats> {
  const r: AskStats = {
    asks: [],
    sends: [],
    received: [],
    prompts: [],
    refused: [],
    polls: [],
  };
  const uses = new Map<string, { label: string; rule?: string }>();
  if (/[\\/]subagents[\\/]/.test(file)) return r;
  const since = opts.since ?? -Infinity;
  let pending: AskSeen[] = [];
  const byUse = new Map<string, AskSeen>();
  const lines = readline.createInterface({
    input: fs.createReadStream(file, { encoding: "utf-8" }),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    if (
      !line.includes('"assistant"') &&
      !line.includes('"user"') &&
      !line.includes('"queued_command"')
    )
      continue;
    let d: Record<string, unknown>;
    try {
      const v: unknown = JSON.parse(line);
      if (!v || typeof v !== "object" || Array.isArray(v)) continue;
      d = v as Record<string, unknown>;
    } catch {
      continue;
    }
    const at = Date.parse(String(d.timestamp ?? ""));
    if (!Number.isFinite(at) || at < since) continue;
    if (d.isSidechain) continue;
    const m = (d.message ?? {}) as Record<string, unknown>;
    if (d.type === "assistant") {
      for (const c of Array.isArray(m.content) ? m.content : []) {
        if (!c || typeof c !== "object") continue;
        const tu = c as Record<string, unknown>;
        if (tu.type !== "tool_use") continue;
        const name = typeof tu.name === "string" ? tu.name : "";
        const input = (tu.input ?? {}) as Record<string, unknown>;
        if (typeof tu.id === "string" && name)
          uses.set(tu.id, refusedOf(name, input));
        if (name === "Bash" && POLL.test(String(input.command ?? "")))
          r.polls!.push({ at, text: keep(String(input.command)) });
        if (name === "ask_human" || name.endsWith("__ask_human")) {
          const q = String(input.question ?? "");
          const a: AskSeen = {
            at,
            tool: "ask_human",
            text: keep(q),
            problems: askProblems(q, opts.maxWords),
          };
          r.asks.push(a);
          pending.push(a);
        } else if (name === "AskUserQuestion") {
          const qs = Array.isArray(input.questions) ? input.questions : [];
          const words = qs
            .map((x) =>
              x && typeof x === "object"
                ? String((x as { question?: unknown }).question ?? "")
                : "",
            )
            .filter(Boolean);
          const a: AskSeen = {
            at,
            tool: "AskUserQuestion",
            text: keep(words.join("\n")),
            problems: [
              ...new Set(words.flatMap((w) => askProblems(w, opts.maxWords))),
            ],
          };
          r.asks.push(a);
          if (typeof tu.id === "string") byUse.set(tu.id, a);
        } else if (name === "SendMessage") {
          const to = String(input.to ?? "").trim();
          const msg = String(input.message ?? "");
          if (to && msg)
            r.sends.push({ at, to, hash: hashOf(msg), text: keep(msg) });
        }
      }
      continue;
    }
    if (d.type === "attachment") {
      const q = (d.attachment ?? {}) as Record<string, unknown>;
      const peer =
        q.type === "queued_command" ? peerOf(textOf(q.prompt).trim()) : null;
      if (peer) r.received.push({ at, ...peer });
      continue;
    }
    if (d.type !== "user") continue;
    const content = m.content;
    if (Array.isArray(content))
      for (const c of content) {
        if (!c || typeof c !== "object") continue;
        const tr = c as Record<string, unknown>;
        if (tr.type !== "tool_result") continue;
        const use = uses.get(String(tr.tool_use_id ?? ""));
        if (use && tr.is_error === true && REFUSED.test(textOf(tr.content)))
          r.refused!.push({ at, ...use });
        const a = byUse.get(String(tr.tool_use_id ?? ""));
        if (a && tr.is_error !== true) a.answeredAt = at;
      }
    if (d.isCompactSummary || d.isVisibleInTranscriptOnly) continue;
    const text = textOf(content).trim();
    const peer = peerOf(text);
    if (peer !== null) {
      r.received.push({ at, ...peer });
      continue;
    }
    if (d.isMeta) continue;
    if (!text || text.startsWith("<") || text.startsWith("Caveat:")) continue;
    r.prompts!.push({ at, text: keep(text) });
    for (const a of pending) a.answeredAt = at;
    pending = [];
  }
  return r;
}

const REFUSED = /doesn't want to proceed|denied|rejected|blocked/i;
const PLAIN_COMMAND = /^[A-Za-z][\w.-]*\s+[A-Za-z][\w:.-]*(?=\s|$)/;

function refusedOf(name: string, input: Record<string, unknown>) {
  if (name !== "Bash") return { label: name };
  const cmd = String(input.command ?? "").trim();
  const rule = PLAIN_COMMAND.exec(cmd)?.[0].replace(/\s+/, " ");
  if (rule && !commandProblem(rule)) return { label: rule, rule };
  return { label: keep(cmd.split(/\s+/)[0] || name) };
}

const bare = (name: string) =>
  name
    .replace(/\s*\[[^\]]*\]\s*$/, "")
    .replace(/^.*:/, "")
    .trim()
    .toLowerCase();

export const sendKey = (s: SendSeen) => `${bare(s.to)}\n${s.hash}`;

export function replied(s: SendSeen, received: AskStats["received"]): boolean {
  const who = bare(s.to);
  return received.some(
    (m) =>
      m.at > s.at &&
      (bare(m.from) === who ||
        (m.fromName !== undefined && bare(m.fromName) === who)),
  );
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function askMetrics(
  stats: readonly AskStats[],
  days: number,
): AskMetrics {
  const asks = stats.flatMap((s) => s.asks);
  const sends = stats.flatMap((s) => s.sends).sort((a, b) => a.at - b.at);
  const received = stats.flatMap((s) => s.received);
  const waits = asks
    .filter((a) => a.answeredAt !== undefined)
    .map((a) => (a.answeredAt! - a.at) / 60_000);
  const seen = new Set<string>();
  let repeated = 0;
  let noReply = 0;
  for (const s of sends) {
    const key = sendKey(s);
    if (seen.has(key)) repeated++;
    seen.add(key);
    if (!replied(s, received)) noReply++;
  }
  const pass = asks.filter((a) => !a.problems.length).length;
  return {
    asks: asks.length,
    asks_per_day: round2(asks.length / Math.max(1, days)),
    ask_r12_pass_pct: asks.length
      ? Math.round((pass / asks.length) * 100)
      : 100,
    ask_wait_min: Math.round(median(waits)),
    asks_unanswered: asks.length - waits.length,
    sends: sends.length,
    sends_repeated: repeated,
    sends_no_reply: noReply,
  };
}
