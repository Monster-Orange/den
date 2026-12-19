import type { AgentsResolved } from "./deps-cli.js";
import { agentScreenCheck } from "./input-cli.js";
import { agentBusy, restartAgent } from "./lifecycle-cli.js";
import { restartStateOf } from "./restart-many.js";
import { recordAction } from "../logs-audit/audit.js";
import { sharedOutbox } from "../outbox/shared.js";
import { readUserConfig } from "../shared/den-config.js";
import { pairKey } from "../shared/agents/account-dialog.js";
import { usesLoginAccount } from "../shared/agents/login-account.js";
import {
  readRecord,
  writeRecord,
  type AgentRecord,
} from "../shared/agents/records.js";

export const ACCOUNT_CARRY_ON =
  "Den restarted you because the Claude login moved to another account. This is the same conversation; check your last step and carry on.";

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
        "agents.account_pairs: a list of account pairs as the audit log writes them",
    };
  const user = u as { agents?: Record<string, unknown> };
  const agents = { ...user.agents };
  if (value === null) delete agents.account_pairs;
  else agents.account_pairs = value;
  user.agents = agents;
  return { ok: true };
}

export function allowedAccountPairs(): readonly string[] {
  try {
    const a = readUserConfig().agents as
      | { account_pairs?: unknown }
      | undefined;
    return Array.isArray(a?.account_pairs) ? (a.account_pairs as string[]) : [];
  } catch {
    return [];
  }
}

export interface AccountRestartControl {
  pairs?: () => readonly string[];
  audit?: (detail: string) => void;
}

const inFlight = new Map<string, Promise<void>>();
const keyOf = (d: AgentsResolved, id: string) => `${d.stateDir()}/${id}`;

export const accountRestarting = (d: AgentsResolved, id: string): boolean =>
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
  if (!(o.pairs ?? allowedAccountPairs)().includes(pair)) return;
  if (!(await safeToRestart(d, rec, screen).catch(() => false))) return;
  const cur = readRecord(d.stateDir(), rec.id);
  if (!cur) return;
  writeRecord(d.stateDir(), { ...cur, accountRestart: { to: account } });
  const audit =
    o.audit ??
    ((detail: string) => recordAction(null, { verb: "agents", detail }));
  audit(`account restart ${rec.id} ${pair}`);
  const run = restartAgent(d, rec.id, rec.workspace, "after-turn")
    .then(async () => {
      const outbox = sharedOutbox(d);
      outbox.send(rec.id, ACCOUNT_CARRY_ON, { kind: "den" });
      await outbox.tick(rec.id);
    })
    .catch((e: unknown) =>
      audit(
        `account restart failed ${rec.id} ${pair}: ${(e as Error).message}`,
      ),
    )
    .finally(() => inFlight.delete(key));
  inFlight.set(key, run);
}
