import type { AgentsResolved } from "./deps-cli.js";
import { sessionOf } from "./start-cli.js";
import {
  accountRestarting,
  restartIfAllowed,
  type AccountRestartControl,
} from "./account-restart.js";
import { loginAccount } from "../shared/agents/login-account.js";
import type { HostClient } from "../sessions/client.js";
import {
  listRecords,
  readRecord,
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

export async function accountTick(
  d: AgentsResolved,
  control: AccountRestartControl = {},
): Promise<string[]> {
  let c: HostClient | null = null;
  try {
    c = await d.connectExisting();
    if (!c) return [];
    const sessions = await c.list();
    const held: AgentRecord[] = [];
    const screens = new Map<string, string>();
    const fresh = new Set<string>();
    const account = loginAccount(d.env);
    let joined = false;
    let changed = false;
    for (const rec of listRecords(d.stateDir())) {
      const s = sessionOf(sessions, rec);
      let on = false;
      if (s && !s.exited && !rec.stoppedAt)
        try {
          const screen = (await c.scrollback(s.ref.id, 16 * 1024)).toString(
            "utf-8",
          );
          on = accountDialogOnScreen(screen);
          if (on) screens.set(rec.id, screen);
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
      if (on) fresh.add(rec.id);
    }
    for (const rec of listRecords(d.stateDir())) {
      if (!account || !rec.accountPairNoted) continue;
      if (rec.accountPairNoted.endsWith(`>${account}`)) continue;
      const { accountPairNoted: _old, ...rest } = rec;
      writeRecord(d.stateDir(), rest);
    }
    for (const rec of held) {
      const screen = screens.get(rec.id);
      if (screen) await restartIfAllowed(d, rec, screen, account, control);
    }
    const mine = held.filter((r) => !accountRestarting(d, r.id));
    for (const r of mine) {
      const cur = readRecord(d.stateDir(), r.id);
      const mark = cur?.accountRestart;
      if (mark && account && mark.to !== account) {
        delete cur.accountRestart;
        writeRecord(d.stateDir(), cur);
      } else if (mark && !mark.told) {
        writeRecord(d.stateDir(), {
          ...cur,
          accountRestart: { ...mark, told: true },
        });
        changed = joined = true;
      }
      joined ||= fresh.has(r.id);
    }
    if (changed) note(new NotificationStore(d.stateDir()), mine, joined);
    return held.map((r) => r.id).sort();
  } finally {
    c?.close();
  }
}
