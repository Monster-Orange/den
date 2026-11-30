import * as fs from "fs";
import * as path from "path";
import type {
  SecretRef,
  SecretsProviderName,
} from "../../secrets/stores/index.js";
import { envKey, product } from "../product.js";
import { getRuntime } from "./runtimes.js";
import { accountNameOf } from "./catalog.js";
import {
  AGENT_TOKEN_REF_NAME,
  agentTokenRef,
  agentTokenRefName,
  clearAgentToken,
  newAgentTokenRef,
  readTokenMeta,
  saveAgentToken,
  TOKEN_CLEARED_FILE,
  type TokenClearDeps,
  type TokenClearResult,
  type TokenMeta,
  type TokenStoreDeps,
} from "./signin-token.js";
import { writeFileAtomic } from "../atomic-write.js";
import { readStateJson } from "../state-backup.js";

export const ACCOUNTS_FILE = "agent-signin-accounts.json";

export const ACCOUNT_NAME_MAX = 40;

export interface SignInAccount {
  id: string;
  name?: string;
  setAt?: string;
  store?: string;
  cleared?: boolean;
}

interface RuntimeAccounts {
  accounts: SignInAccount[];
  next: number;
}

interface AccountsFile {
  runtimes: Record<string, RuntimeAccounts>;
}

export class AccountsError extends Error {
  readonly code = "accounts";
  constructor(message: string) {
    super(message);
    this.name = "AccountsError";
  }
}

export function signInRuntime(runtimeId: string): {
  id: string;
  name: string;
  account: string;
  env: string;
} {
  const rt = getRuntime(runtimeId);
  if (!rt) throw new AccountsError(`no runtime "${runtimeId}"`);
  if (!rt.signInTokenEnv)
    throw new AccountsError(
      `${rt.catalog?.name ?? runtimeId} has no sign-in data (agents.runtime_catalog, signIn), so Den keeps no ${vendorName(runtimeId)} accounts`,
    );
  return {
    id: runtimeId,
    name: rt.catalog?.name ?? runtimeId,
    account: vendorName(runtimeId),
    env: rt.signInTokenEnv,
  };
}

function file(stateDir: string): string {
  return path.join(stateDir, ACCOUNTS_FILE);
}

function readFile(stateDir: string): AccountsFile {
  try {
    const r = readStateJson(stateDir, file(stateDir));
    if (!r.ok) return { runtimes: {} };
    const j = (r.value ?? {}) as {
      runtimes?: unknown;
    };
    const out: AccountsFile = { runtimes: {} };
    if (j && typeof j.runtimes === "object" && j.runtimes)
      for (const [id, v] of Object.entries(
        j.runtimes as Record<string, unknown>,
      )) {
        const r = v as { accounts?: unknown; next?: unknown };
        if (!Array.isArray(r?.accounts)) continue;
        const accounts = (r.accounts as unknown[])
          .map(cleanAccount)
          .filter((a): a is SignInAccount => !!a);
        if (!accounts.length) continue;
        const top = Math.max(...accounts.map((a) => Number(a.id)));
        const next = Number(r.next);
        out.runtimes[id] = {
          accounts,
          next: Number.isInteger(next) && next > top ? next : top + 1,
        };
      }
    return out;
  } catch {
    return { runtimes: {} };
  }
}

function cleanAccount(v: unknown): SignInAccount | null {
  const a = v as Record<string, unknown> | null;
  if (!a || typeof a.id !== "string" || !/^[1-9][0-9]{0,5}$/.test(a.id))
    return null;
  const out: SignInAccount = { id: a.id };
  if (typeof a.name === "string" && !nameError(a.name)) out.name = a.name;
  if (typeof a.setAt === "string" && !isNaN(Date.parse(a.setAt)))
    out.setAt = a.setAt;
  if (typeof a.store === "string") out.store = a.store;
  if (a.cleared === true) out.cleared = true;
  return out;
}

function writeFile(stateDir: string, f: AccountsFile): void {
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const dest = file(stateDir);
  writeFileAtomic(dest, JSON.stringify(f, null, 2) + "\n", { mode: 0o600 });
}

export function listAccounts(
  stateDir: string,
  runtimeId: string,
): SignInAccount[] {
  return (
    readFile(stateDir).runtimes[runtimeId]?.accounts ?? [{ id: "1" }]
  ).map((a) => ({ ...a }));
}

function current(f: AccountsFile, runtimeId: string): RuntimeAccounts {
  return (f.runtimes[runtimeId] ??= { accounts: [{ id: "1" }], next: 2 });
}

export function nameError(name: string): string | null {
  const n = name.trim();
  if (!n) return "a name is not blank";
  if (n.length > ACCOUNT_NAME_MAX)
    return `a name is at most ${ACCOUNT_NAME_MAX} characters`;
  if (n.includes("@")) return "a name is not an email: no @";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(n)) return "a name is one line of text";
  return null;
}

export function defaultLetter(id: string): string {
  const n = Number(id);
  return n >= 1 && n <= 26 ? String.fromCharCode(64 + n) : id;
}

export function vendorName(runtimeId: string): string {
  const c = getRuntime(runtimeId)?.catalog;
  return c ? accountNameOf(c) : runtimeId;
}

export function accountLabel(
  a: Pick<SignInAccount, "id" | "name">,
  vendor: string,
): string {
  return a.name && !a.name.includes("@")
    ? a.name
    : `${vendor} account ${defaultLetter(a.id)}`;
}

export function accountRefName(runtimeId: string, accountId: string): string {
  const base = agentTokenRefName(runtimeId);
  return accountId === "1" ? base : `${base}__${accountId}`;
}

export function newAccountRef(
  runtimeId: string,
  accountId: string,
  backend: SecretsProviderName,
): Partial<SecretRef> | null {
  if (runtimeId === "den-claude" && accountId === "1")
    return newAgentTokenRef(backend);
  const which = accountId === "1" ? runtimeId : `${runtimeId}, ${accountId}`;
  switch (backend) {
    case "1password":
      return {
        item: `${product().title} agent sign-in (${which})`,
        field: "password",
      };
    case "doppler":
      return {
        key: envKey(
          `AGENT_SIGNIN_TOKEN_${runtimeId}${accountId === "1" ? "" : `_${accountId}`}`
            .replace(/[^A-Za-z0-9]/g, "_")
            .toUpperCase(),
        ),
      };
    default:
      return null;
  }
}

export function findAccount(
  stateDir: string,
  runtimeId: string,
  which: string,
): SignInAccount {
  const list = listAccounts(stateDir, runtimeId);
  const vendor = vendorName(runtimeId);
  const w = which.trim();
  const hit =
    list.find((a) => a.id === w) ??
    list.find((a) => a.name !== undefined && a.name === w) ??
    list.find(
      (a) =>
        a.name === undefined &&
        (defaultLetter(a.id).toLowerCase() === w.toLowerCase() ||
          accountLabel(a, vendor).toLowerCase() === w.toLowerCase()),
    );
  if (!hit)
    throw new AccountsError(
      `no ${vendor} account "${w}" (${list.map((a) => `${a.id} ${accountLabel(a, vendor)}`).join(", ")})`,
    );
  return hit;
}

export function addAccount(
  stateDir: string,
  runtimeId: string,
  name?: string,
): SignInAccount {
  signInRuntime(runtimeId);
  if (name !== undefined) {
    const bad = nameError(name);
    if (bad) throw new AccountsError(bad);
  }
  const f = readFile(stateDir);
  const r = current(f, runtimeId);
  const a: SignInAccount = { id: String(r.next) };
  if (name !== undefined) a.name = name.trim();
  r.accounts.push(a);
  r.next += 1;
  writeFile(stateDir, f);
  return { ...a };
}

export function setAccountOrder(
  stateDir: string,
  runtimeId: string,
  ids: readonly string[],
): SignInAccount[] {
  const f = readFile(stateDir);
  const r = current(f, runtimeId);
  const have = r.accounts.map((a) => a.id);
  if (
    ids.length !== have.length ||
    new Set(ids).size !== ids.length ||
    !ids.every((id) => have.includes(id))
  )
    throw new AccountsError(
      `the order names every ${vendorName(runtimeId)} account once: ${have.join(" ")}`,
    );
  r.accounts = ids.map((id) => r.accounts.find((a) => a.id === id)!);
  writeFile(stateDir, f);
  return listAccounts(stateDir, runtimeId);
}

export function firstAccountRefName(
  stateDir: string,
  runtimeId: string,
): string {
  return accountRefName(runtimeId, listAccounts(stateDir, runtimeId)[0]!.id);
}

export function firstAccount(
  stateDir: string,
  runtimeId: string,
): SignInAccount {
  return listAccounts(stateDir, runtimeId)[0]!;
}

function legacy(runtimeId: string, accountId: string): boolean {
  return (
    accountId === "1" &&
    accountRefName(runtimeId, accountId) === AGENT_TOKEN_REF_NAME
  );
}

function patchAccount(
  stateDir: string,
  runtimeId: string,
  accountId: string,
  patch: (a: SignInAccount) => void,
): void {
  const f = readFile(stateDir);
  const a = current(f, runtimeId).accounts.find((x) => x.id === accountId);
  if (!a) return;
  patch(a);
  writeFile(stateDir, f);
}

export interface AccountTokenDeps extends Omit<
  TokenStoreDeps,
  "refName" | "fresh" | "recordSet" | "saveRef"
> {
  runtimeId: string;
  accountId: string;
  saveRefAs?: (name: string, ref: Partial<SecretRef>) => void;
}

export async function saveAccountToken(
  token: string,
  d: AccountTokenDeps,
): Promise<{ ref: "configured" | "created"; store: string }> {
  signInRuntime(d.runtimeId);
  const acct = findAccount(d.stateDir, d.runtimeId, d.accountId);
  const name = accountRefName(d.runtimeId, acct.id);
  const isLegacy = legacy(d.runtimeId, acct.id);
  const saveRefAs = d.saveRefAs;
  return saveAgentToken(token, {
    ...d,
    refName: name,
    fresh: (b) => newAccountRef(d.runtimeId, acct.id, b),
    ...(saveRefAs ? { saveRef: (r) => saveRefAs(name, r) } : {}),
    ...(isLegacy
      ? {}
      : {
          recordSet: (m: TokenMeta) =>
            patchAccount(d.stateDir, d.runtimeId, acct.id, (a) => {
              a.setAt = m.setAt;
              if (m.store) a.store = m.store;
              delete a.cleared;
            }),
        }),
  });
}

export interface AccountRemoveDeps extends Omit<
  TokenClearDeps,
  "refName" | "fresh" | "record"
> {
  runtimeId: string;
  accountId: string;
}

export async function removeAccount(
  d: AccountRemoveDeps,
): Promise<{ removed: SignInAccount; cleared: TokenClearResult }> {
  signInRuntime(d.runtimeId);
  const acct = findAccount(d.stateDir, d.runtimeId, d.accountId);
  const name = accountRefName(d.runtimeId, acct.id);
  const cleared = await clearAgentToken({
    ...d,
    refName: name,
    fresh: (b) => newAccountRef(d.runtimeId, acct.id, b),
    ...(legacy(d.runtimeId, acct.id)
      ? {}
      : {
          record: {
            has: () => !!acct.setAt,
            forget: () => {},
            markCleared: () => {},
          },
        }),
  });
  const f = readFile(d.stateDir);
  const r = current(f, d.runtimeId);
  r.accounts = r.accounts.filter((a) => a.id !== acct.id);
  if (!r.accounts.length) delete f.runtimes[d.runtimeId];
  writeFile(d.stateDir, f);
  return { removed: acct, cleared };
}

export interface AccountView {
  id: string;
  name: string | null;
  letter: string;
  label: string;
  configured: boolean;
  setAt: string | null;
  store: string | null;
  first: boolean;
}

export function accountsView(
  stateDir: string,
  runtimeId: string,
  ref: (name: string) => SecretRef | null = (name) =>
    agentTokenRef(undefined, undefined, name),
): AccountView[] {
  return listAccounts(stateDir, runtimeId).map((a, i) => {
    const name = accountRefName(runtimeId, a.id);
    const isLegacy = legacy(runtimeId, a.id);
    const meta = isLegacy ? readTokenMeta(stateDir) : null;
    const cleared = isLegacy
      ? fs.existsSync(path.join(stateDir, TOKEN_CLEARED_FILE))
      : a.cleared === true;
    let has = false;
    try {
      has = !!ref(name);
    } catch {
      has = false;
    }
    return {
      id: a.id,
      name: a.name ?? null,
      letter: defaultLetter(a.id),
      label: accountLabel(a, vendorName(runtimeId)),
      configured: has && !cleared,
      setAt: (isLegacy ? meta?.setAt : a.setAt) ?? null,
      store: (isLegacy ? meta?.store : a.store) ?? null,
      first: i === 0,
    };
  });
}

export interface AccountSource {
  forFolder(runtimeId: string, folder: string): string | null;
  active(runtimeId: string): string | null;
}

export type PickFrom = "folder" | "active" | "order";

export interface PickedAccount {
  account: SignInAccount;
  label: string;
  token: string;
  from: PickFrom;
}

export interface PickMiss {
  id: string;
  label: string;
  reason: string;
}

export interface PickDeps {
  stateDir: string;
  runtimeId: string;
  folder?: string;
  read: (refName: string) => Promise<{ token: string | null; reason?: string }>;
  source?: AccountSource | null;
  capped?: (runtimeId: string, accountId: string) => boolean;
}

export async function pickAccount(
  d: PickDeps,
): Promise<{ picked: PickedAccount | null; misses: PickMiss[] }> {
  const list = listAccounts(d.stateDir, d.runtimeId);
  const why = new Map<string, string>();
  const ask = (fn: () => string | null): string | null => {
    try {
      const id = fn();
      return typeof id === "string" ? id : null;
    } catch {
      return null;
    }
  };
  const tryOne = async (
    id: string | null,
    from: PickFrom,
  ): Promise<PickedAccount | null> => {
    const a = id === null ? undefined : list.find((x) => x.id === id);
    if (!a || why.has(a.id)) return null;
    if (d.capped?.(d.runtimeId, a.id)) {
      why.set(a.id, "capped");
      return null;
    }
    const r = await d.read(accountRefName(d.runtimeId, a.id));
    if (r.token)
      return {
        account: { ...a },
        label: accountLabel(a, vendorName(d.runtimeId)),
        token: r.token,
        from,
      };
    why.set(a.id, r.reason ?? "not in the store");
    return null;
  };
  const src = d.source;
  let picked: PickedAccount | null = null;
  if (src && d.folder !== undefined) {
    const folder = d.folder;
    picked = await tryOne(
      ask(() => src.forFolder(d.runtimeId, folder)),
      "folder",
    );
  }
  if (!picked && src)
    picked = await tryOne(
      ask(() => src.active(d.runtimeId)),
      "active",
    );
  for (const a of list) {
    if (picked) break;
    picked = await tryOne(a.id, "order");
  }
  const misses = list
    .filter((a) => why.has(a.id))
    .map((a) => ({
      id: a.id,
      label: accountLabel(a, vendorName(d.runtimeId)),
      reason: why.get(a.id)!,
    }));
  return { picked, misses };
}

export interface SignInPick {
  runtime: string;
  vendor: string;
  count: number;
  picked: { id: string; label: string } | null;
  misses: PickMiss[];
}

export async function signInPicks(
  d: Omit<PickDeps, "runtimeId" | "folder"> & { runtimeIds: string[] },
): Promise<SignInPick[]> {
  const out: SignInPick[] = [];
  for (const runtime of d.runtimeIds) {
    if (!getRuntime(runtime)?.signInTokenEnv) continue;
    const { picked, misses } = await pickAccount({ ...d, runtimeId: runtime });
    out.push({
      runtime,
      vendor: vendorName(runtime),
      count: listAccounts(d.stateDir, runtime).length,
      picked: picked ? { id: picked.account.id, label: picked.label } : null,
      misses,
    });
  }
  return out;
}
