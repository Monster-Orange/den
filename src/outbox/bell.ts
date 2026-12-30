import type { NotificationStore } from "../notifications/notifications.js";
import { agentPagePath } from "../shared/agent-links.js";
import type { AgentRecord } from "../shared/agents/records.js";
import type { OutboxMsg } from "./outbox.js";

const ACTIONABLE: ReadonlySet<string> = new Set([
  "expired",
  "could-not-confirm",
  "no-route",
  "agent-replaced",
  "agent-not-resumable",
]);

const PREVIEW_MAX = 200;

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
  if (!ACTIONABLE.has(msg.reason ?? "")) return;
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
      vars: { name, from, preview: msg.text.slice(0, PREVIEW_MAX), reason: msg.reason! },
    },
    link: agentPagePath(rec.workspace, agent),
  });
}
