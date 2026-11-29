import type { AgentRecord } from "./records.js";

export type ConversationWhy = "start" | "fresh" | "rotation" | "bring-in";

export interface ConversationEntry {
  id: string;
  from: string;
  to?: string;
  why: ConversationWhy;
  backfilled?: true;
}

export const CONVERSATION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

const WHYS: readonly ConversationWhy[] = [
  "start",
  "fresh",
  "rotation",
  "bring-in",
];

const firstWhy = (r: AgentRecord): ConversationWhy =>
  r.broughtInAt ? "bring-in" : "start";
const firstFrom = (r: AgentRecord): string => r.broughtInAt ?? r.startedAt;

export function backfillConversations(r: AgentRecord): ConversationEntry[] {
  const out: ConversationEntry[] = [];
  const add = (id: string, from: string, why: ConversationWhy) =>
    out.push({ id, from, why, backfilled: true });
  for (const rot of r.rotations ?? []) {
    const last = out.at(-1);
    if (rot.conversation && last?.id !== rot.conversation)
      add(
        rot.conversation,
        last ? (last.to ?? last.from) : firstFrom(r),
        last ? "fresh" : firstWhy(r),
      );
    const ended = out.at(-1);
    if (ended && ended.id === rot.conversation) ended.to = rot.at;
    if (rot.next) add(rot.next, rot.at, "rotation");
  }
  const last = out.at(-1);
  if (r.resumeToken && last?.id !== r.resumeToken)
    add(
      r.resumeToken,
      last ? (last.to ?? last.from) : firstFrom(r),
      last ? "fresh" : firstWhy(r),
    );
  return out;
}

export function isCurrent(
  list: readonly ConversationEntry[] | null,
  id: string | undefined,
): boolean {
  return !id || (!!list && list.at(-1)?.id === id);
}

export function nextConversations(
  stored: readonly ConversationEntry[] | null,
  prev: AgentRecord | null,
  next: AgentRecord,
  now: string,
): ConversationEntry[] | null {
  const base = !prev ? [] : (stored ?? backfillConversations(prev));
  const list = base.map((c) => ({ ...c }));
  const token = next.resumeToken;
  const id = token && CONVERSATION_ID_RE.test(token) ? token : undefined;
  if (!id || list.at(-1)?.id === id) return stored && prev ? null : list;
  const last = list.at(-1);
  if (last && !last.to) last.to = now;
  const rot = next.rotations?.at(-1);
  const why: ConversationWhy =
    next.broughtInAt && next.broughtInAt !== prev?.broughtInAt
      ? "bring-in"
      : rot?.next === id
        ? "rotation"
        : list.length
          ? "fresh"
          : "start";
  list.push({ id, from: now, why });
  return list;
}

export function parseConversations(v: unknown): ConversationEntry[] | null {
  if (!Array.isArray(v)) return null;
  return v.filter(
    (c): c is ConversationEntry =>
      !!c &&
      typeof c === "object" &&
      typeof c.id === "string" &&
      CONVERSATION_ID_RE.test(c.id) &&
      typeof c.from === "string" &&
      (c.to === undefined || typeof c.to === "string") &&
      WHYS.includes(c.why),
  );
}

export function conversationIds(list: readonly ConversationEntry[]): string[] {
  return [...new Set(list.map((c) => c.id))];
}
