import * as fs from "fs";
import * as path from "path";
import { pairKey } from "../shared/agents/account-dialog.js";
import { usesLoginAccount } from "../shared/agents/login-account.js";
import type { AgentRecord } from "../shared/agents/records.js";

export const LOGIN_SEEN_FILE = "claude-login.json";
const TRIES_MAX = 3;

export interface SeenLogin {
  account: string;
  since: number;
  settled?: true;
}

export function readSeenLogin(stateDir: string): SeenLogin | null {
  try {
    const file = path.join(stateDir, LOGIN_SEEN_FILE);
    return JSON.parse(fs.readFileSync(file, "utf-8")) as SeenLogin;
  } catch {
    return null;
  }
}

export function onOldLogin(
  rec: AgentRecord,
  account: string,
  wanted: (pair: string) => boolean,
): boolean {
  if (rec.stoppedAt || rec.endedAt || rec.accountHeld) return false;
  if (!usesLoginAccount(rec) || rec.loginMoved === account) return false;
  if (rec.accountRestart?.to === account) return false;
  if (rec.loginTries?.to === account && rec.loginTries.n >= TRIES_MAX)
    return false;
  if (!rec.account || rec.account === account) return false;
  return wanted(pairKey(rec.account, account));
}
