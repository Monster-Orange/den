import * as path from "path";
import type { AgentsResolved } from "./deps-cli.js";
import { accountTick } from "./account-held.js";
import {
  accountRestarting,
  allowedAccountPairs,
  carryOnFor,
  declinedAccountPairs,
} from "./account-restart.js";
import { agentScreenCheck } from "./input-cli.js";
import { agentBusy, restartAgent } from "./lifecycle-cli.js";
import { restartStateOf } from "./restart-many.js";
import { sessionOf } from "./start-cli.js";
import { recordAction } from "../logs-audit/audit.js";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { sharedOutbox } from "../outbox/shared.js";
import { accountDialogOnScreen } from "../shared/agents/account-dialog.js";
import { lastTurnFailed } from "../shared/agents/conversations.js";
import { transcriptFile } from "../shared/agents/den-claude.js";
import { draftPending } from "../shared/agents/draft-input.js";
import { loginAccount } from "../shared/agents/login-account.js";
import {
  LOGIN_SEEN_FILE,
  onOldLogin,
  readSeenLogin,
  type SeenLogin,
} from "./login-move.js";
import type { RestartQueue } from "../shared/agents/restart-queue.js";
import {
  listRecords,
  readRecord,
  writeRecord,
  type AgentRecord,
} from "../shared/agents/records.js";

const SETTLE_MS = 30_000;

export interface LoginFollowControl {
  queue?: Pick<RestartQueue, "add">;
  pairs?: () => readonly string[];
  declined?: () => readonly string[];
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
): boolean {
  const was = readSeenLogin(d.stateDir());
  const next: SeenLogin =
    was?.account === account ? was : { account, since: was ? now : 0 };
  const settled = now - next.since >= settleMs;
  if (next !== was || (settled && !next.settled))
    writeFileAtomic(
      path.join(d.stateDir(), LOGIN_SEEN_FILE),
      JSON.stringify(settled ? { ...next, settled: true } : next),
    );
  return settled;
}

async function idleNow(d: AgentsResolved, rec: AgentRecord): Promise<boolean> {
  const c = await d.connectExisting();
  if (!c) return false;
  let screen: string;
  try {
    const s = sessionOf(await c.list(), rec);
    if (!s || s.exited || draftPending(rec.session.id)) return false;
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

async function restartOnto(
  d: AgentsResolved,
  rec: AgentRecord,
  account: string,
  audit: (detail: string) => void,
): Promise<void> {
  const cutOff = lastTurnFailed(transcriptFile(rec.resumeToken, d.env));
  const n = rec.loginTries?.to === account ? rec.loginTries.n : 0;
  writeRecord(d.stateDir(), {
    ...rec,
    loginMoved: account,
    loginTries: { to: account, n: n + 1 },
  });
  let s;
  try {
    s = await restartAgent(d, rec.id, rec.workspace, "after-turn");
  } catch (e) {
    const cur = readRecord(d.stateDir(), rec.id);
    if (cur) {
      const { loginMoved: _mark, ...rest } = cur;
      writeRecord(d.stateDir(), rest);
    }
    throw e;
  }
  audit(`moved ${rec.id} to the new Claude login`);
  if (!cutOff) return;
  const outbox = sharedOutbox(d);
  outbox.send(rec.id, carryOnFor(s), { kind: "den" });
  await outbox.tick(rec.id);
}

export async function followLogin(
  d: AgentsResolved,
  o: LoginFollowControl = {},
): Promise<void> {
  const account = loginAccount(d.env);
  if (!account) return;
  const now = (o.now ?? Date.now)();
  const settleMs = o.settleMs ?? SETTLE_MS;
  if (!seenLogin(d, account, now, settleMs)) return;
  const audit =
    o.audit ??
    ((detail: string) => recordAction(null, { verb: "agents", detail }));
  const allowed = (pair: string): boolean =>
    (o.pairs ?? allowedAccountPairs)().includes(pair) &&
    !(o.declined ?? declinedAccountPairs)().includes(pair);
  const old = (r: AgentRecord) => onOldLogin(r, account, allowed);
  for (const rec of listRecords(d.stateDir())) {
    const key = `${d.stateDir()}/${rec.id}`;
    if (!old(rec) || inFlight.has(key)) continue;
    if (accountRestarting(d, rec.id)) continue;
    if (!(await idleNow(d, rec).catch(() => false))) continue;
    const move = async (): Promise<void> => {
      const seen = readRecord(d.stateDir(), rec.id);
      if (!seen || loginAccount(d.env) !== account || !old(seen)) return;
      if (!(await idleNow(d, seen))) return;
      const cur = readRecord(d.stateDir(), rec.id);
      if (!cur || !old(cur)) return;
      await restartOnto(d, cur, account, audit);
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
