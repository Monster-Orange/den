import { createHash } from "node:crypto";
import { actorTokenOf } from "../../../sign-in/actor-token.js";
import { recordLost } from "./lost-marks.js";
import {
  HOOK_CALL_DEFAULT,
  callDen,
  hookCallOf,
  type HookCall,
} from "./hook-call.js";

export type AttentionEvent =
  | {
      event: "waiting";
      why: "permission" | "input" | "asked";
      text: string;
      dialog?: true;
      what: string;
      input?: string;
      idle?: true;
      hooked: true;
    }
  | {
      event: "resumed";
      from: "tool" | "prompt" | "session";
      what?: string;
      input?: string;
      hooked: true;
    }
  | {
      event: "finished";
      text: string;
      question?: string;
      hooked: true;
    };

export const ATTENTION_EVENTS = [
  "PermissionRequest",
  "Notification",
  "PostToolUse",
  "UserPromptSubmit",
  "Stop",
  "SessionStart",
] as const;

export const WHAT_MAX = 80;

export function trimWhat(s: string): string {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > WHAT_MAX ? `${one.slice(0, WHAT_MAX - 1)}…` : one;
}

export function endingQuestion(text: string): string | null {
  const last =
    text
      .split(/\r?\n/)
      .filter((l) => l.trim())
      .pop() ?? "";
  const bare = last.trim().replace(/[\s*_`"'”’)\]]+$/u, "");
  return /[?？]$/u.test(bare) ? last.trim().slice(0, 300) : null;
}

export function inputKey(input: unknown): string | undefined {
  if (input === undefined || input === null) return undefined;
  let s: string | undefined;
  try {
    s = JSON.stringify(input);
  } catch {
    return undefined;
  }
  if (s === undefined) return undefined;
  return createHash("sha256").update(s).digest("hex").slice(0, 16);
}

const ASKS = new Set([
  "elicitation_dialog",
  "elicitation_url_dialog",
  "agent_needs_input",
]);

function noticeWhy(
  type: unknown,
  msg: string,
): "permission" | "input" | "asked" {
  if (type === "permission_prompt") return "permission";
  if (typeof type === "string" && ASKS.has(type)) return "asked";
  if (type === "idle_prompt") return "input";
  return /permission/i.test(msg) ? "permission" : "input";
}

function askedOf(input: unknown): string {
  const qs = (input as { questions?: unknown } | null)?.questions;
  const q = Array.isArray(qs)
    ? (qs[0] as { question?: unknown })?.question
    : "";
  return typeof q === "string"
    ? q.replace(/\s+/g, " ").trim().slice(0, 300)
    : "";
}

export function attentionOf(input: unknown): AttentionEvent | null {
  if (!input || typeof input !== "object") return null;
  const i = input as {
    hook_event_name?: unknown;
    message?: unknown;
    stop_hook_active?: unknown;
    tool_name?: unknown;
    tool_input?: unknown;
    notification_type?: unknown;
    source?: unknown;
    last_assistant_message?: unknown;
  };
  const msg = typeof i.message === "string" ? i.message.slice(0, 300) : "";
  const tool = typeof i.tool_name === "string" ? trimWhat(i.tool_name) : "";
  const key = inputKey(i.tool_input);
  if (i.hook_event_name === "PermissionRequest") {
    if (tool === "AskUserQuestion") {
      const q = askedOf(i.tool_input) || "Claude Code needs your input";
      return {
        event: "waiting",
        why: "asked",
        text: q,
        what: trimWhat(q),
        dialog: true,
        ...(key ? { input: key } : {}),
        hooked: true,
      };
    }
    return {
      event: "waiting",
      why: "permission",
      text: tool
        ? `Claude needs your permission to use ${tool}`
        : "Claude needs your permission",
      what: tool,
      ...(key ? { input: key } : {}),
      hooked: true,
    };
  }
  if (i.hook_event_name === "Notification") {
    const why = noticeWhy(i.notification_type, msg);
    return {
      event: "waiting",
      why,
      text: msg,
      what: trimWhat(msg),
      ...(why === "asked" ? { dialog: true as const } : {}),
      ...(i.notification_type === "idle_prompt" ? { idle: true as const } : {}),
      hooked: true,
    };
  }
  if (i.hook_event_name === "SessionStart" && i.source !== "compact")
    return { event: "resumed", from: "session", hooked: true };
  if (i.hook_event_name === "PostToolUse")
    return {
      event: "resumed",
      from: "tool",
      ...(tool ? { what: tool } : {}),
      ...(key ? { input: key } : {}),
      hooked: true,
    };
  if (i.hook_event_name === "UserPromptSubmit")
    return { event: "resumed", from: "prompt", hooked: true };
  if (i.hook_event_name === "Stop" && i.stop_hook_active !== true) {
    const q =
      typeof i.last_assistant_message === "string"
        ? endingQuestion(i.last_assistant_message)
        : null;
    return {
      event: "finished",
      text: "",
      ...(q ? { question: q } : {}),
      hooked: true,
    };
  }
  return null;
}

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export async function sendAttention(
  base: string,
  ev: AttentionEvent,
  opts: {
    env?: Record<string, string | undefined>;
    fetch?: FetchFn;
    call?: HookCall;
    sleep?: (ms: number) => Promise<void>;
    onMiss?: (reason: string) => void;
  } = {},
): Promise<boolean> {
  const t = actorTokenOf(opts.env ?? process.env);
  if (!t || !/^[\x21-\x7e]+$/.test(t)) return false;
  const r = await callDen(
    `${base.replace(/\/+$/, "")}/api/agents/self/attention`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${t}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(ev),
      redirect: "error",
    },
    opts.call ?? HOOK_CALL_DEFAULT,
    { fetch: opts.fetch, sleep: opts.sleep, onMiss: opts.onMiss },
  );
  if (r && !r.ok) opts.onMiss?.(`refused (HTTP ${r.status})`);
  return r?.ok === true;
}

function argOf(argv: readonly string[], name: string): string {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : "";
}

export function denArg(argv: readonly string[]): string {
  const i = argv.indexOf("--den");
  return i >= 0 && argv[i + 1] ? argv[i + 1] : "";
}

async function main(): Promise<void> {
  let text = "";
  for await (const chunk of process.stdin) text += String(chunk);
  const argv = process.argv.slice(2);
  const base = denArg(argv);
  if (!base) return;
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    return;
  }
  const ev = attentionOf(input);
  if (!ev) return;
  const lost = argOf(argv, "--lost");
  let why = "";
  const ok = await sendAttention(base, ev, {
    call: hookCallOf(argv),
    onMiss: (r) => (why = r),
  });
  if (!ok && why && lost)
    recordLost(lost, {
      agent: argOf(argv, "--agent") || "?",
      event: ev.event,
      reason: why,
    });
}

if (process.argv[1] && /attention-hook\.[jt]s$/.test(process.argv[1]))
  main().then(
    () => process.exit(0),
    () => process.exit(0),
  );
