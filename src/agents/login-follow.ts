import * as fs from "fs";
import * as path from "path";
import type { AgentsResolved } from "./deps-cli.js";
import { accountTick } from "./account-held.js";
import { accountRestarting, carryOnFor } from "./account-restart.js";
import { agentScreenCheck } from "./input-cli.js";
import { agentBusy, restartAgent } from "./lifecycle-cli.js";
import { restartStateOf } from "./restart-many.js";
import { sessionOf } from "./start-cli.js";
import { recordAction } from "../logs-audit/audit.js";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { sharedOutbox } from "../outbox/shared.js";
import { accountDialogOnScreen } from "../shared/agents/account-dialog.js";
import {
  loginAccount,
  usesLoginAccount,
} from "../shared/agents/login-account.js";
import type { RestartQueue } from "../shared/agents/restart-queue.js";
import {
  listRecords,
  readRecord,
  writeRecord,
  type AgentRecord,
} from "../shared/agents/records.js";

export const LOGIN_SEEN_FILE = "claude-login.json";
const SETTLE_MS = 30_000;

interface Login {
  account: string;
  since: number;
}
type Seen = Login & { prev?: Login };

export interface LoginFollowControl {
  queue?: Pick<RestartQueue, "add">;
  audit?: (detail: string) => void;
  now?: () => number;
  settleMs?: number;
}

const inFlight = new Map<string, Promise<void>>();

export async function loginFollowSettled(): Promise<void> {
  await Promise.all(inFlight.values());
}

function seenLogin(
  d: AgentsResolved,
  account: string,
  now: number,
  settleMs: number,
): Login {
  const file = path.join(d.stateDir(), LOGIN_SEEN_FILE);
  let was: Seen | null = null;
  try {
    was = JSON.parse(fs.readFileSync(file, "utf-8")) as Seen;
  } catch {
    was = null;
  }
  if (was?.account === account) return was;
  const back =
    was?.prev?.account === account && now - was.since < settleMs
      ? was.prev
      : null;
  const next: Seen = back ?? {
    account,
    since: was ? now : 0,
    ...(was ? { prev: { account: was.account, since: was.since } } : {}),
  };
  writeFileAtomic(file, JSON.stringify(next));
  return next;
}

function onOldLogin(rec: AgentRecord, login: Login): boolean {
  if (rec.stoppedAt || rec.endedAt || rec.accountHeld) return false;
  if (!usesLoginAccount(rec) || rec.loginMoved === login.account) return false;
  if (rec.accountRestart?.to === login.account) return false;
  if (rec.account) return rec.account !== login.account;
  return Date.parse(rec.resumedAt ?? rec.startedAt) < login.since;
}

async function idleNow(d: AgentsResolved, rec: AgentRecord): Promise<boolean> {
  const c = await d.connectExisting();
  if (!c) return false;
  let screen: string;
  try {
    const s = sessionOf(await c.list(), rec);
    if (!s || s.exited) return false;
    screen = (await c.scrollback(s.ref.id, 16 * 1024)).toString("utf-8");
  } finally {
    c.close();
  }
  if (accountDialogOnScreen(screen)) return false;
  if (agentScreenCheck(rec.runtime, screen) === "dialog") return false;
  const plan = await restartStateOf(d, rec.id, rec.workspace, {
    waitHelpers: true,
  });
  return plan.state === "now" && (await agentBusy(d, rec)) === false;
}

export async function followLogin(
  d: AgentsResolved,
  o: LoginFollowControl = {},
): Promise<void> {
  const account = loginAccount(d.env);
  if (!account) return;
  const now = (o.now ?? Date.now)();
  const settleMs = o.settleMs ?? SETTLE_MS;
  const login = seenLogin(d, account, now, settleMs);
  if (now - login.since < settleMs) return;
  const audit =
    o.audit ??
    ((detail: string) => recordAction(null, { verb: "agents", detail }));
  for (const rec of listRecords(d.stateDir())) {
    const key = `${d.stateDir()}/${rec.id}`;
    if (!onOldLogin(rec, login) || inFlight.has(key)) continue;
    if (accountRestarting(d, rec.id)) continue;
    if (!(await idleNow(d, rec).catch(() => false))) continue;
    const move = async (): Promise<void> => {
      const cur = readRecord(d.stateDir(), rec.id);
      if (!cur || loginAccount(d.env) !== account) return;
      if (!onOldLogin(cur, login) || !(await idleNow(d, cur))) return;
      writeRecord(d.stateDir(), { ...cur, loginMoved: account });
      const s = await restartAgent(d, cur.id, cur.workspace, "after-turn");
      audit(`moved ${cur.id} to the new Claude login`);
      const outbox = sharedOutbox(d);
      outbox.send(cur.id, carryOnFor(s), { kind: "den" });
      await outbox.tick(cur.id);
    };
    const queue =
      o.queue ??
      (await import("../ui/server/restart-queue-service.js")).restartQueue();
    inFlight.set(
      key,
      queue
        .add({ id: rec.id, why: "resume", run: move })
        .then(() => undefined)
        .catch((e: unknown) =>
          audit(`login move failed ${rec.id}: ${(e as Error).message}`),
        )
        .finally(() => void inFlight.delete(key)),
    );
  }
}

export async function loginTick(d: AgentsResolved): Promise<void> {
  await accountTick(d);
  await followLogin(d);
}
