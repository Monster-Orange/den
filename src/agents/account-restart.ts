import type { AgentsResolved } from "./deps-cli.js";
import { agentScreenCheck } from "./input-cli.js";
import { agentBusy, restartAgent } from "./lifecycle-cli.js";
import { restartStateOf } from "./restart-many.js";
import { loginNumbers, seeLogins } from "./account-pairs.js";
import { recordAction } from "../logs-audit/audit.js";
import { sharedOutbox } from "../outbox/shared.js";
import { sessionOf } from "./start-cli.js";
import { readUserConfig } from "../shared/den-config.js";
import {
  accountDialogOnScreen,
  pairKey,
} from "../shared/agents/account-dialog.js";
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

export const ACCOUNT_CARRY_ON =
  "Den restarted you because the Claude login moved. This is the same conversation; check your last step and carry on.";
export const ACCOUNT_CARRY_ON_FRESH =
  "Den restarted you because the Claude login moved. This is a new conversation from your handoff; carry on from it.";

export const carryOnFor = (s: { fresh: boolean }): string =>
  s.fresh ? ACCOUNT_CARRY_ON_FRESH : ACCOUNT_CARRY_ON;

const PAIR_RE = /^[0-9a-f]{16}>[0-9a-f]{16}$/;

export const ACCOUNT_FIELD_KEYS = [
  { key: "agents.account_pairs", patch: patchAccountPairs },
];

function patchAccountPairs(
  u: object,
  value: unknown,
): { ok: true } | { ok: false; error: string } {
  if (
    value !== null &&
    !(
      Array.isArray(value) &&
      value.every((v) => typeof v === "string" && PAIR_RE.test(v))
    )
  )
    return {
      ok: false,
      error:
        "agents.account_pairs: a list of login pairs as the audit log writes them",
    };
  const user = u as { agents?: Record<string, unknown> };
  const agents = { ...user.agents };
  if (value === null) delete agents.account_pairs;
  else agents.account_pairs = value;
  user.agents = agents;
  return { ok: true };
}

function configured(key: string): readonly string[] {
  try {
    const list = (readUserConfig().agents as Record<string, unknown>)?.[key];
    return Array.isArray(list) ? (list as string[]) : [];
  } catch {
    return [];
  }
}

export const allowedAccountPairs = (): readonly string[] =>
  configured("account_pairs");

export const declinedAccountPairs = (): readonly string[] =>
  configured("account_pairs_declined");

export interface AccountRestartControl {
  pairs?: () => readonly string[];
  declined?: () => readonly string[];
  audit?: (detail: string) => void;
  queue?: Pick<RestartQueue, "add">;
}

const inFlight = new Map<string, Promise<void>>();
const running = new Set<string>();
const keyOf = (d: AgentsResolved, id: string) => `${d.stateDir()}/${id}`;

export const accountRestarting = (d: AgentsResolved, id: string): boolean =>
  running.has(keyOf(d, id));

export const accountRestartPending = (d: AgentsResolved, id: string): boolean =>
  inFlight.has(keyOf(d, id));

export async function accountRestartsSettled(): Promise<void> {
  await Promise.all(inFlight.values());
}

async function safeToRestart(
  d: AgentsResolved,
  rec: AgentRecord,
  screen: string,
): Promise<boolean> {
  if (agentScreenCheck(rec.runtime, screen) === "dialog") return false;
  const plan = await restartStateOf(d, rec.id, rec.workspace, {
    waitHelpers: true,
  });
  return plan.state === "now" && (await agentBusy(d, rec)) === false;
}

async function noticeScreen(
  d: AgentsResolved,
  rec: AgentRecord,
): Promise<string | null> {
  const c = await d.connectExisting();
  if (!c) return null;
  try {
    const s = sessionOf(await c.list(), rec);
    if (!s || s.exited) return null;
    const screen = (await c.scrollback(s.ref.id, 16 * 1024)).toString("utf-8");
    return accountDialogOnScreen(screen) ? screen : null;
  } finally {
    c.close();
  }
}

const logins = (d: AgentsResolved, pair: string): string => {
  const n = loginNumbers(d.stateDir(), pair);
  return n ? `${n.from}>${n.to}` : "?";
};

async function carryOn(d: AgentsResolved, id: string, s: { fresh: boolean }) {
  const outbox = sharedOutbox(d);
  outbox.send(id, carryOnFor(s), { kind: "den" });
  await outbox.tick(id);
}

function sayUnallowed(
  d: AgentsResolved,
  rec: AgentRecord,
  pair: string,
  audit: (detail: string) => void,
): void {
  if (rec.accountPairNoted === pair) return;
  const said = listRecords(d.stateDir()).some(
    (r) => r.accountPairNoted === pair,
  );
  const cur = readRecord(d.stateDir(), rec.id);
  if (!cur) return;
  writeRecord(d.stateDir(), { ...cur, accountPairNoted: pair });
  if (!said) audit(`login pair not allowed ${logins(d, pair)} ${rec.id}`);
}

export async function restartIfAllowed(
  d: AgentsResolved,
  rec: AgentRecord,
  screen: string,
  account: string | null,
  o: AccountRestartControl,
): Promise<void> {
  if (!account || !rec.account || rec.account === account) return;
  if (!usesLoginAccount(rec) || rec.accountRestart?.to === account) return;
  const key = keyOf(d, rec.id);
  if (inFlight.has(key)) return;
  const pair = pairKey(rec.account, account);
  seeLogins(d.stateDir(), rec.account, account);
  const audit =
    o.audit ??
    ((detail: string) => recordAction(null, { verb: "agents", detail }));
  const allowed = () =>
    (o.pairs ?? allowedAccountPairs)().includes(pair) &&
    !(o.declined ?? declinedAccountPairs)().includes(pair);
  if (!allowed()) return sayUnallowed(d, rec, pair, audit);
  if (!(await safeToRestart(d, rec, screen).catch(() => false))) return;
  let ran = false;
  const sessionNow = () => readRecord(d.stateDir(), rec.id)?.session.id;
  const before = sessionNow();
  const restart = async (): Promise<boolean> => {
    ran = true;
    const cur = readRecord(d.stateDir(), rec.id);
    if (!cur || cur.stoppedAt || loginAccount(d.env) !== account) return false;
    const seen = await noticeScreen(d, cur);
    if (!seen || !allowed() || !(await safeToRestart(d, cur, seen)))
      return false;
    running.add(key);
    if (!mark()) return false;
    const s = await restartAgent(d, rec.id, rec.workspace, "after-turn");
    await carryOn(d, rec.id, s);
    return true;
  };
  const mark = (): boolean => {
    const cur = readRecord(d.stateDir(), rec.id);
    if (!cur || cur.stoppedAt) return false;
    writeRecord(d.stateDir(), { ...cur, accountRestart: { to: account } });
    audit(`login restart ${rec.id} ${logins(d, pair)}`);
    return true;
  };
  const queue =
    o.queue ??
    (await import("../ui/server/restart-queue-service.js")).restartQueue();
  const run = queue
    .add({ id: rec.id, why: "resume", run: restart })
    .then(async () => {
      if (ran || sessionNow() === before) return;
      if (mark()) await carryOn(d, rec.id, { fresh: false });
    })
    .catch((e: unknown) =>
      audit(
        `login restart failed ${rec.id} ${logins(d, pair)}: ${(e as Error).message}`,
      ),
    )
    .finally(() => {
      inFlight.delete(key);
      running.delete(key);
    });
  inFlight.set(key, run);
}
