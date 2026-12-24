import type { AgentsResolved } from "./deps-cli.js";
import { sessionOf } from "./start-cli.js";
import {
  accountRestarting,
  accountRestartPending,
  allowedAccountPairs,
  declinedAccountPairs,
  restartIfAllowed,
  type AccountRestartControl,
} from "./account-restart.js";
import {
  loginAccount,
  usesLoginAccount,
} from "../shared/agents/login-account.js";
import { askedNotes, loginNumbers, seeLogins } from "./account-pairs.js";
import { onOldLogin, readSeenLogin } from "./login-move.js";
import type { HostClient } from "../sessions/client.js";
import {
  listRecords,
  readRecord,
  writeRecord,
  type AgentRecord,
} from "../shared/agents/records.js";
import { agentPagePath } from "../shared/agent-links.js";
import {
  accountDialogOnScreen,
  pairKey,
} from "../shared/agents/account-dialog.js";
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

interface Wanted {
  subject: string;
  held: AgentRecord[];
  text: string;
  msg: { key: string; vars: Record<string, number> };
  pair?: { from: number; to: number };
}

const plural = (n: number) => `${n} agent${n === 1 ? "" : "s"}`;

function wanted(
  d: AgentsResolved,
  held: readonly AgentRecord[],
  account: string | null,
  control: AccountRestartControl,
): Wanted[] {
  const out = new Map<string, Wanted>();
  const allowed = (control.pairs ?? allowedAccountPairs)();
  const declined = (control.declined ?? declinedAccountPairs)();
  const join = (rec: AgentRecord, w: Omit<Wanted, "held" | "text" | "msg">) => {
    const one = out.get(w.subject) ?? { ...w, held: [], text: "", msg: null! };
    one.held.push(rec);
    out.set(w.subject, one);
  };
  for (const rec of held) {
    if (account && rec.accountRestart?.to === account) {
      join(rec, { subject: `${ACCOUNT_SUBJECT}-still` });
      continue;
    }
    if (!account || !rec.account || rec.account === account) {
      join(rec, { subject: ACCOUNT_SUBJECT });
      continue;
    }
    const pair = pairKey(rec.account, account);
    if (usesLoginAccount(rec)) seeLogins(d.stateDir(), rec.account, account);
    const n = loginNumbers(d.stateDir(), pair);
    if (declined.includes(pair)) continue;
    if (allowed.includes(pair)) {
      if (!accountRestartPending(d, rec.id))
        join(rec, { subject: ACCOUNT_SUBJECT });
      continue;
    }
    if (!n) join(rec, { subject: ACCOUNT_SUBJECT });
    else
      join(rec, {
        subject: `${ACCOUNT_SUBJECT}-${n.from}-${n.to}`,
        pair: { from: n.from, to: n.to },
      });
  }
  return [...out.values()].map((w) => {
    const n = w.held.length;
    if (w.pair)
      return {
        ...w,
        text: `${plural(n)} stopped: their conversations began on Login ${w.pair.from}, and this computer is now on Login ${w.pair.to}.`,
        msg: { key: "bell.m.accountPair", vars: { n, ...w.pair } },
      };
    if (w.subject.endsWith("-still"))
      return {
        ...w,
        text: `${plural(n)} still stopped after Den restarted ${n === 1 ? "it" : "them"}.`,
        msg: { key: "bell.m.accountStill", vars: { n } },
      };
    return {
      ...w,
      text: `${plural(n)} stopped: the conversation belongs to another login. Answer in each agent.`,
      msg: { key: "bell.m.accountWaiting", vars: { n } },
    };
  });
}

function runningUndecided(
  d: AgentsResolved,
  account: string | null,
  live: (rec: AgentRecord) => boolean,
  control: AccountRestartControl,
): AgentRecord[] {
  const seen = readSeenLogin(d.stateDir());
  if (!account || seen?.account !== account || !seen.settled) return [];
  const allowed = (control.pairs ?? allowedAccountPairs)();
  const declined = (control.declined ?? declinedAccountPairs)();
  const undecided = (pair: string) =>
    !allowed.includes(pair) && !declined.includes(pair);
  return listRecords(d.stateDir()).filter(
    (r) => onOldLogin(r, account, undecided) && live(r),
  );
}

function reconcile(
  store: NotificationStore,
  notes: readonly Wanted[],
  asked: ReturnType<typeof askedNotes> | null,
): void {
  const mine = (x: { subject: string }) =>
    x.subject.startsWith(ACCOUNT_SUBJECT);
  const there = store.list().filter(mine);
  if (!asked && there.some((x) => x.pair)) return;
  const keep = new Set(notes.map((w) => w.subject));
  const gone = there.filter((x) => !keep.has(x.subject));
  if (gone.length) store.remove((x) => mine(x) && !keep.has(x.subject));
  asked?.drop(gone.map((x) => x.subject));
  for (const w of notes) {
    const links = linksOf(w.held);
    const old = there.find((x) => x.subject === w.subject);
    const stops = w.held
      .filter((r) => r.accountHeld)
      .map((r) => `${w.subject} ${r.id}`);
    const cleared = !old && w.pair && asked?.has(w.subject);
    if (cleared && stops.every((x) => asked?.has(x))) continue;
    if (w.pair) asked?.add(w.subject, ...stops);
    const has = new Set(old?.links?.map((l) => l.href));
    const news = links.some((l) => !has.has(l.href));
    const same = !news && has.size === links.length;
    if (old && (same || (old.read && !news))) continue;
    store.remove((x) => x.subject === w.subject);
    store.add({
      kind: "waiting",
      subject: w.subject,
      scope: "workspace/den-server",
      text: w.text,
      msg: w.msg,
      ...(w.pair ? { pair: w.pair } : {}),
      link: links[0]!.href,
      links,
    });
  }
}

function forget(d: AgentsResolved, rec: AgentRecord, account: string): void {
  const pair =
    rec.accountPairNoted && !rec.accountPairNoted.endsWith(`>${account}`);
  const mark =
    rec.accountRestart &&
    rec.accountRestart.to !== account &&
    !accountRestarting(d, rec.id);
  if (!pair && !mark) return;
  const next = { ...rec };
  if (pair) delete next.accountPairNoted;
  if (mark) delete next.accountRestart;
  writeRecord(d.stateDir(), next);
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
    const account = loginAccount(d.env);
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
    }
    for (const rec of listRecords(d.stateDir()))
      if (account) forget(d, rec, account);
    for (const rec of held) {
      const screen = screens.get(rec.id);
      if (screen) await restartIfAllowed(d, rec, screen, account, control);
    }
    const mine: AgentRecord[] = [];
    for (const r of held) {
      if (accountRestarting(d, r.id)) continue;
      const cur = readRecord(d.stateDir(), r.id) ?? r;
      const mark = cur.accountRestart;
      if (mark && !mark.told) {
        cur.accountRestart = { ...mark, told: true };
        writeRecord(d.stateDir(), cur);
      }
      mine.push(cur);
    }
    const running = runningUndecided(
      d,
      account,
      (rec) => {
        const s = sessionOf(sessions, rec);
        return Boolean(s && !s.exited);
      },
      control,
    );
    reconcile(
      new NotificationStore(d.stateDir()),
      wanted(d, [...mine, ...running], account, control),
      account ? askedNotes(d.stateDir(), account) : null,
    );
    return held.map((r) => r.id).sort();
  } finally {
    c?.close();
  }
}
