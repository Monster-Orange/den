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
