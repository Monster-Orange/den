import type { NotificationStore } from "../notifications/notifications.js";
import type { Approval } from "./approvals.js";

export const UNDOABLE_ACTIONS: ReadonlySet<string> = new Set([
  "setting_change",
  "project_event_feed_add",
  "project_event_feed_remove",
]);

export function notePolicyRun(
  store: Pick<NotificationStore, "add">,
  a: Pick<Approval, "id" | "agent" | "summary"> &
    Partial<Pick<Approval, "action" | "result">>,
  project: string | undefined,
): void {
  const name = a.agent ?? "An agent";
  const result = a.result as { ok?: unknown; error?: unknown } | undefined;
  const undo =
    UNDOABLE_ACTIONS.has(a.action ?? "") && result?.ok === true
      ? { undo: { approval: a.id } }
      : {};
  const error = String(result?.error ?? "")
    .split("\n")[0]!
    .slice(0, 120);
  const line: {
    text: string;
    msg: { key: string; vars: Record<string, string> };
  } =
    result?.ok === false
      ? {
          text: `Tried for you, and it failed: ${a.summary} (${name}). ${error}`,
          msg: {
            key: "bell.m.policyFailed",
            vars: { name, what: a.summary, error },
          },
        }
      : {
          text: `Done for you: ${a.summary} (${name})`,
          msg: { key: "bell.m.policyRan", vars: { name, what: a.summary } },
        };
  store.add({
    ...undo,
    ...line,
    read: true,
    kind: "service",
    subject: `record:approval-${a.id}`,
    scope: `workspace/${project ?? "den-server"}`,
    link: "/agents",
  });
}
