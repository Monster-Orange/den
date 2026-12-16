import type { AgentsResolved } from "./deps-cli.js";
import { sessionOf } from "./start-cli.js";
import type { HostClient } from "../sessions/client.js";
import {
  listRecords,
  writeRecord,
  type AgentRecord,
} from "../shared/agents/records.js";
import { agentPagePath } from "../shared/agent-links.js";
import { accountDialogOnScreen } from "../shared/agents/account-dialog.js";
import { NotificationStore } from "../notifications/notifications.js";

export const ACCOUNT_SUBJECT = "record:agents-account-dialog";

function linksOf(held: readonly AgentRecord[]) {
  return [...held]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((r) => ({
      href: agentPagePath(r.workspace, r.id),
      label: r.displayName || r.persona || r.id,
    }));
}

function note(
  store: NotificationStore,
  held: readonly AgentRecord[],
  joined: boolean,
): void {
  const n = held.length;
  const mine = (x: { subject: string; read?: unknown }) =>
    x.subject === ACCOUNT_SUBJECT;
  if (n === 0) {
    store.remove(mine);
    return;
  }
  if (!joined && !store.remove((x) => mine(x) && !x.read)) return;
  if (joined) store.remove(mine);
  const links = linksOf(held);
  store.add({
    kind: "waiting",
    subject: ACCOUNT_SUBJECT,
    scope: "workspace/den-server",
    text: `${n} agent${n === 1 ? "" : "s"} stopped: the conversation belongs to another login. Answer in each agent.`,
    msg: { key: "bell.m.accountWaiting", vars: { n } },
    link: links[0].href,
    links,
  });
}

export async function accountTick(d: AgentsResolved): Promise<string[]> {
  let c: HostClient | null = null;
  try {
    c = await d.connectExisting();
    if (!c) return [];
    const sessions = await c.list();
    const held: AgentRecord[] = [];
    let joined = false;
    let changed = false;
    for (const rec of listRecords(d.stateDir())) {
      const s = sessionOf(sessions, rec);
      let on = false;
      if (s && !s.exited && !rec.stoppedAt)
        try {
          on = accountDialogOnScreen(
            (await c.scrollback(s.ref.id, 16 * 1024)).toString("utf-8"),
          );
        } catch {
          on = Boolean(rec.accountHeld);
        }
      if (on) held.push(rec);
      if (on === Boolean(rec.accountHeld)) continue;
      const { accountHeld: _was, ...rest } = rec;
      writeRecord(
        d.stateDir(),
        on ? { ...rest, accountHeld: new Date().toISOString() } : rest,
      );
      changed = true;
      joined ||= on;
    }
    if (changed) note(new NotificationStore(d.stateDir()), held, joined);
    return held.map((r) => r.id).sort();
  } finally {
    c?.close();
  }
}
