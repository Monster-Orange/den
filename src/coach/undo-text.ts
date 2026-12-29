import * as yaml from "yaml";
import { dropRules, setModel } from "./undo-front.js";

export interface PersonaText {
  front: string | null;
  body: string;
  allowed: string[];
  model: string | null;
}

const FRONT = /^---\n([\s\S]*?)\n---(?:\n|$)/;
const MARK = "<!-- coach:";

const trimmed = (s: string) => s.replace(/^\n+/, "").trimEnd();

export function personaText(text: string): PersonaText {
  const lf = text.replace(/\r\n/g, "\n");
  const m = FRONT.exec(lf);
  let fm: Record<string, unknown> = {};
  try {
    const v = m ? (yaml.parse(m[1]) as unknown) : null;
    if (v && typeof v === "object") fm = v as Record<string, unknown>;
  } catch {
    fm = {};
  }
  return {
    front: m ? m[1] : null,
    body: trimmed(m ? lf.slice(m[0].length) : lf),
    allowed: Array.isArray(fm.allowed_commands)
      ? fm.allowed_commands.filter((r): r is string => typeof r === "string")
      : [],
    model: typeof fm.subagent_model === "string" ? fm.subagent_model : null,
  };
}

export function addedBlock(base: PersonaText, after: PersonaText): string {
  if (after.body === base.body || !after.body.startsWith(base.body)) return "";
  return trimmed(after.body.slice(base.body.length));
}

export function rebuilds(base: PersonaText, after: PersonaText): boolean {
  const block = addedBlock(base, after);
  return block.startsWith(MARK) && block === lastMarkedBlock(after);
}

export function lastMarkedBlock(after: PersonaText): string {
  const at = after.body.lastIndexOf(MARK);
  return at < 0 ? "" : after.body.slice(at);
}

export function blockOf(after: PersonaText, kind: string): string {
  const mark = `${MARK}${kind} -->`;
  const at = after.body.lastIndexOf(mark);
  if (at < 0) return "";
  const next = after.body.indexOf(MARK, at + mark.length);
  return trimmed(after.body.slice(at, next < 0 ? undefined : next));
}

function withoutBlock(rest: string, block: string): string | null {
  for (
    let at = rest.indexOf(block);
    at >= 0;
    at = rest.indexOf(block, at + 1)
  ) {
    const end = at + block.length;
    if (at > 0 && rest[at - 1] !== "\n") continue;
    if (end < rest.length && rest[end] !== "\n") continue;
    const head = rest.slice(0, at);
    const tail = rest.slice(end).replace(/^\n+/, "");
    return tail.trim() ? head + tail : `${head.replace(/\n+$/, "")}\n`;
  }
  return null;
}

export interface TakeBack {
  blocks: string[];
  rules: string[];
  model?: { from: string | null; to: string };
}

function readable(front: string | null, t: TakeBack): boolean {
  if (!t.rules.length && !t.model) return true;
  if (front === null) return false;
  let fm: unknown;
  try {
    fm = yaml.parse(front);
  } catch {
    return false;
  }
  if (!fm || typeof fm !== "object" || Array.isArray(fm)) return false;
  const { allowed_commands: rules, subagent_model: model } = fm as Record<
    string,
    unknown
  >;
  if (t.rules.length && rules != null && !Array.isArray(rules)) return false;
  return !t.model || model == null || typeof model === "string";
}

export function takeBack(current: string, t: TakeBack): string | null {
  const now = personaText(current);
  if (!readable(now.front, t)) return null;
  const lf = current.replace(/\r\n/g, "\n");
  let rest =
    now.front === null ? lf : lf.slice("---\n\n---".length + now.front.length);
  for (const block of t.blocks) {
    const next = withoutBlock(rest, block);
    if (next === null) return null;
    rest = next;
  }
  if (t.rules.some((r) => !now.allowed.includes(r))) return null;
  let front = now.front;
  if (front !== null && t.rules.length) front = dropRules(front, t.rules);
  if (t.model && now.model !== t.model.from) {
    if (now.model !== t.model.to || front === null) return null;
    front = setModel(front, t.model.from);
  }
  if (now.front !== null && front === null) return null;
  const out = front === null ? rest : `---\n${front}\n---${rest}`;
  return current.includes("\r\n") ? out.replace(/\n/g, "\r\n") : out;
}
