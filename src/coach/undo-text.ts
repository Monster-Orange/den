import * as yaml from "yaml";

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

function withoutBlock(body: string, block: string): string | null {
  for (
    let at = body.indexOf(block);
    at >= 0;
    at = body.indexOf(block, at + 1)
  ) {
    const end = at + block.length;
    if (at > 0 && body[at - 1] !== "\n") continue;
    if (end < body.length && body[end] !== "\n") continue;
    return [body.slice(0, at).trimEnd(), trimmed(body.slice(end))]
      .filter(Boolean)
      .join("\n\n");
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
  let body = now.body;
  for (const block of t.blocks) {
    const next = withoutBlock(body, block);
    if (next === null) return null;
    body = next;
  }
  if (t.rules.some((r) => !now.allowed.includes(r))) return null;
  let model: TakeBack["model"];
  if (t.model && now.model !== t.model.from) {
    if (now.model !== t.model.to) return null;
    model = t.model;
  }
  let front = now.front;
  if (front !== null && (t.rules.length || model)) {
    const doc = yaml.parseDocument(front);
    if (t.rules.length) {
      const left = now.allowed.filter((r) => !t.rules.includes(r));
      if (left.length) doc.set("allowed_commands", left);
      else doc.delete("allowed_commands");
    }
    if (model) {
      if (model.from === null) doc.delete("subagent_model");
      else doc.set("subagent_model", model.from);
    }
    front = doc.toString().trimEnd();
  }
  const out = `${front === null ? "" : `---\n${front}\n---\n\n`}${body}\n`;
  return current.includes("\r\n") ? out.replace(/\n/g, "\r\n") : out;
}
