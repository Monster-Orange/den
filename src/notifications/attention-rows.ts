import type { NoteMsg, Notification } from "./notifications.js";
import { trimWhat } from "../shared/agents/guardrails/attention-hook.js";

export type WaitingWhy = "permission" | "input" | "asked";

export function rowWhy(n: Notification): "permission" | "asked" | null {
  const k = n.msg?.key;
  if (k === "bell.m.permission" || k === "bell.m.permissionWhat")
    return "permission";
  if (k === "bell.m.asked") return "asked";
  if (k) return null;
  if (/ needs your permission(:|$)/.test(n.text)) return "permission";
  if (/ asked: /.test(n.text)) return "asked";
  return null;
}

const KEPT_WHAT: Record<string, string> = {
  "bell.m.permissionWhat": "what",
  "bell.m.asked": "text",
};

export function keptWhat(n: Notification): string {
  if (n.msg?.key) {
    const v = n.msg.vars[KEPT_WHAT[n.msg.key] ?? ""];
    return typeof v === "string" ? trimWhat(v) : "";
  }
  const m = / needs your permission: (.+)$| asked: (.+)$/s.exec(n.text);
  return trimWhat(m?.[1] ?? m?.[2] ?? "");
}

export function waitingNote(
  name: string,
  what: string,
  ev: { why: WaitingWhy; text?: string; turn?: boolean; dialog?: boolean },
): { text: string; msg: NoteMsg } {
  if (ev.why === "permission")
    return what
      ? {
          text: `${name} needs your permission: ${what}`,
          msg: { key: "bell.m.permissionWhat", vars: { name, what } },
        }
      : {
          text: `${name} needs your permission`,
          msg: { key: "bell.m.permission", vars: { name } },
        };
  if (ev.why === "input")
    return {
      text: `${name} is waiting for you`,
      msg: { key: "bell.m.input", vars: { name } },
    };
  const text = ev.text ?? "";
  return {
    text: `${name} asked: ${text}`,
    msg: {
      key: "bell.m.asked",
      vars: {
        name,
        text,
        ...(ev.turn ? { turn: 1 } : {}),
        ...(ev.dialog ? { dialog: 1 } : {}),
      },
    },
  };
}

export function settledSay(
  how: "agent" | "person" | "late",
  v: { name: string; question: string; reason: string },
): { text: string; msg: NoteMsg } {
  const vars = { name: v.name, text: v.question, reason: v.reason };
  if (how === "late")
    return {
      text: `${v.name}'s question was settled: ${v.reason}; your answer came after it and was passed on (${v.question})`,
      msg: { key: "bell.m.settledLate", vars },
    };
  if (how === "person")
    return {
      text: `You withdrew ${v.name}'s question, settled: ${v.reason} (${v.question})`,
      msg: { key: "bell.m.settledYou", vars },
    };
  return {
    text: `${v.name} withdrew its question, settled: ${v.reason} (${v.question})`,
    msg: { key: "bell.m.settled", vars },
  };
}

export function namesKey(text: string, key: string): boolean {
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9_-])${esc}($|[^A-Za-z0-9_-])`, "i").test(
    text,
  );
}

export function askedVersions(text: string): Set<number> {
  const plain = text.replace(/\bhttps?:\/\/\S+/gi, " ");
  const out = new Set<number>();
  for (const m of plain.matchAll(/\b(?:v|version\s+)(\d+)\b/gi))
    out.add(Number(m[1]));
  return out;
}

export function ownRun(
  w: { why: WaitingWhy; what: string; input?: string },
  run: { what: string; input?: string },
): boolean {
  return (
    w.why === "permission" &&
    !!w.what &&
    w.what === run.what &&
    (!w.input || !run.input || w.input === run.input)
  );
}

export interface Waiting {
  why: WaitingWhy;
  text: string;
  what: string;
  at: number;
  askedAt?: number;
  mark: string | null;
  workspace: string;
  byHook: boolean;
  byStatus?: boolean;
  fromStatus?: boolean;
  input?: string;
  lead?: string;
  turn?: boolean;
  dialog?: boolean;
  rowed?: boolean;
  behind?: boolean;
}

export const openAsk = (w: Waiting | undefined): boolean =>
  w?.why === "asked" && !w.turn && !w.dialog && !w.lead;

export function markFrom(n: Notification, hooked: boolean): Waiting {
  const at = Date.parse(n.at);
  return {
    why: "asked",
    text: n.text,
    what: keptWhat(n),
    at: Number.isFinite(at) ? at : 0,
    mark: null,
    workspace: n.scope.replace(/^workspace\//, ""),
    byHook: hooked,
    rowed: true,
  };
}
