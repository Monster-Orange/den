import type { NotificationStore } from "../notifications/notifications.js";
import { agentPagePath } from "../shared/agent-links.js";
import type { AgentRecord } from "../shared/agents/records.js";
import type { OutboxMsg } from "./outbox.js";
import { whyFailed } from "./row.js";

const ACTIONABLE: ReadonlySet<string> = new Set([
  "expired",
  "could-not-confirm",
  "no-route",
  "agent-replaced",
  "agent-not-resumable",
  "cannot-resume",
]);

const PREVIEW_MAX = 200;

function ownWords(msg: OutboxMsg): string {
  if (msg.sender.kind !== "hub") return msg.text;
  const lines = msg.text.split("\n");
  const from = lines.findIndex((l) => l.startsWith("> "));
  if (from < 0)
    return lines
      .filter((l) => !l.startsWith("from:"))
      .join("\n")
      .trim();
  const quoted = lines.slice(from);
  const end = quoted.findIndex((l) => !l.startsWith("> "));
  return quoted
    .slice(0, end < 0 ? undefined : end)
    .map((l) => l.slice(2))
    .join("\n")
    .trim();
}

const preview = (msg: OutboxMsg): string =>
  Array.from(ownWords(msg)).slice(0, PREVIEW_MAX).join("");

export function failedBell(
  agent: string,
  msg: OutboxMsg,
  o: {
    store: Pick<NotificationStore, "add">;
    recOf: (id: string) => AgentRecord | null;
  },
): void {
  const from = msg.sender.kind;
  if (from !== "person" && from !== "hub") return;
  const why = whyFailed(msg);
  if (!ACTIONABLE.has(why.reason)) return;
  const rec = o.recOf(agent);
  if (!rec) return;
  const name = rec.displayName || rec.persona || agent;
  o.store.add({
    kind: "waiting",
    subject: `record:message-failed:${agent}:${msg.id}`,
    scope: `workspace/${rec.workspace}`,
    text: `A message to ${name} failed`,
    msg: {
      key: "bell.m.msgFailed",
      vars: { name, from, preview: preview(msg), ...why },
    },
    link: agentPagePath(rec.workspace, agent),
  });
}

const rang = new Map<string, number>();
const cleared = new Set<string>();

export function waitingBell(
  agent: string,
  waiting: OutboxMsg[],
  o: {
    store: Pick<NotificationStore, "add" | "withdraw">;
    recOf: (id: string) => AgentRecord | null;
    now: number;
    afterMs: number;
    quiet?: boolean;
  },
): void {
  const subject = `record:message-waiting:${agent}`;
  const n = waiting.length;
  if (!n) {
    if (rang.delete(agent) || !cleared.has(agent))
      o.store.withdraw(subject, "service");
    cleared.add(agent);
    return;
  }
  if (o.quiet) return;
  const waited = o.now - Math.min(...waiting.map((m) => m.createdAt));
  const last = rang.get(agent);
  if (waited < o.afterMs || (last !== undefined && o.now - last < 60_000))
    return;
  const rec = o.recOf(agent);
  if (!rec) return;
  rang.set(agent, o.now);
  const name = rec.displayName || rec.persona || agent;
  const m = Math.max(1, Math.round(waited / 60_000));
  o.store.add({
    kind: "service",
    subject,
    scope: `workspace/${rec.workspace}`,
    text: `${name}: ${n} message${n === 1 ? " waits" : "s wait"} for ${m} min. Waiting: the agent isn't at its prompt`,
    msg: { key: "bell.m.notAtPrompt", vars: { name, n, m } },
    link: agentPagePath(rec.workspace, agent),
  });
}
