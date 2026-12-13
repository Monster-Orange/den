import { type HostClient } from "../sessions/client.js";
import { NotificationStore } from "../notifications/notifications.js";
import { agentPagePath } from "../shared/agent-links.js";
import { dialogOf, type OpenDialog } from "../shared/agents/dialog-text.js";
import { listRecords } from "../shared/agents/records.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import { type AgentsResolved } from "./deps-cli.js";
import { sessionOf } from "./start-cli.js";

export const DIALOG_SUBJECT_PREFIX = "record:dialog-";

export interface SeenDialog extends OpenDialog {
  workspace: string;
  screen: string;
}

const open = new Map<string, SeenDialog>();
const told = new Map<string, number>();
let looking = false;

export const openDialog = (id: string): SeenDialog | undefined => open.get(id);

export function forgetDialogs(): void {
  open.clear();
  told.clear();
}

export function dialogFields(
  id: string,
  trustWait: unknown,
  why: string | undefined,
): {
  waiting?: true;
  waitingWhy?: string;
  dialog?: Pick<OpenDialog, "question" | "choices" | "text">;
} {
  const d = open.get(id);
  const said = d
    ? { dialog: { question: d.question, choices: d.choices, text: d.text } }
    : {};
  if (trustWait) return { waiting: true, waitingWhy: "trust", ...said };
  if (!d) return {};
  return {
    waiting: true,
    ...(why && why !== "input" ? {} : { waitingWhy: "dialog" }),
    ...said,
  };
}

export function shownRows<T extends { workspace?: string }>(
  rows: T[],
  keep: ((workspace: string) => boolean) | null | undefined,
  ioAllowed: boolean,
): T[] {
  const mine = keep ? rows.filter((r) => keep(r.workspace ?? "")) : rows;
  return ioAllowed ? mine : mine.map((r) => ({ ...r, dialog: undefined }));
}

async function look(d: AgentsResolved, c: HostClient): Promise<void> {
  const sessions = await c.list();
  const live = new Set<string>();
  for (const rec of listRecords(d.stateDir())) {
    if (isServerScope(rec.workspace) || rec.stoppedAt) continue;
    const s = sessionOf(sessions, rec);
    if (!s || s.exited) continue;
    live.add(rec.id);
    let out: string;
    try {
      out = (await c.scrollback(s.ref.id, 16 * 1024)).toString("utf-8");
    } catch {
      continue;
    }
    const found = dialogOf(out, rec.runtime);
    if (found)
      open.set(rec.id, { ...found, workspace: rec.workspace, screen: out });
    else open.delete(rec.id);
  }
  for (const id of open.keys()) if (!live.has(id)) open.delete(id);
}

function syncBell(store: NotificationStore): void {
  const groups = new Map<string, [string, SeenDialog][]>();
  for (const entry of open) {
    const list = groups.get(entry[1].key) ?? [];
    groups.set(entry[1].key, [...list, entry]);
  }
  store.remove(
    (n) =>
      !n.read &&
      n.subject.startsWith(DIALOG_SUBJECT_PREFIX) &&
      !groups.has(n.subject.slice(DIALOG_SUBJECT_PREFIX.length)),
  );
  for (const key of told.keys()) if (!groups.has(key)) told.delete(key);
  for (const [key, members] of groups) {
    const n = members.length;
    if (n < 2 && !told.has(key)) continue;
    const subject = `${DIALOG_SUBJECT_PREFIX}${key}`;
    const mine = new Set(members.map(([id]) => `agent:${id}`));
    store.remove(
      (x) => !x.read && x.kind === "waiting" && mine.has(x.subject),
    );
    const said = told.get(key);
    told.set(key, n);
    if (said === n) continue;
    const unread = store.list().find((x) => x.subject === subject && !x.read);
    if (!unread && said !== undefined && n < said) continue;
    if (unread && Number(unread.msg?.vars?.n) === n) continue;
    const [id, first] = members[0];
    const one = members.every(([, m]) => m.workspace === first.workspace);
    store.add({
      kind: "waiting",
      subject,
      scope: `workspace/${one ? first.workspace : "den-server"}`,
      text: `${n} agents wait on the same dialog: ${first.question}`,
      msg: { key: "bell.m.dialogMany", vars: { n, what: first.question } },
      link: agentPagePath(first.workspace, id),
    });
  }
}

export async function dialogTick(d: AgentsResolved): Promise<void> {
  if (looking) return;
  looking = true;
  let c: HostClient | null = null;
  try {
    c = await d.connectExisting();
    if (!c) return;
    await look(d, c);
    syncBell(new NotificationStore(d.stateDir()));
  } finally {
    c?.close();
    looking = false;
  }
}
