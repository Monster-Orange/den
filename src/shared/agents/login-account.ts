import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import type { AgentRecord } from "./records.js";

export function loginAccount(env: NodeJS.ProcessEnv): string | null {
  const dir = env.CLAUDE_CONFIG_DIR || env.HOME;
  if (!dir) return null;
  try {
    const { oauthAccount } = JSON.parse(
      fs.readFileSync(path.join(dir, ".claude.json"), "utf-8"),
    ) as { oauthAccount?: Record<string, unknown> };
    const { accountUuid, organizationUuid } = oauthAccount ?? {};
    if (typeof accountUuid !== "string" || !accountUuid) return null;
    return createHash("sha256")
      .update(`${accountUuid}\n${String(organizationUuid ?? "")}`)
      .digest("hex")
      .slice(0, 16);
  } catch {
    return null;
  }
}

export function stampLogin(
  rec: AgentRecord,
  signIn: AgentRecord["signIn"],
  env: NodeJS.ProcessEnv,
): void {
  if (signIn) rec.signIn = { ...signIn };
  else delete rec.signIn;
  delete rec.accountHeld;
  const account = signIn ? null : loginAccount(env);
  if (account) rec.account = account;
  else delete rec.account;
}

export const usesLoginAccount = (
  rec: Pick<AgentRecord, "runtime" | "signIn">,
): boolean => /claude/.test(rec.runtime) && !rec.signIn;

export function onOtherAccount(
  rec: Pick<AgentRecord, "runtime" | "signIn" | "account" | "accountHeld">,
  current: string | null,
): boolean {
  if (!current || !usesLoginAccount(rec)) return false;
  return Boolean(rec.accountHeld || (rec.account && rec.account !== current));
}
