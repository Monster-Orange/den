import * as fs from "fs";
import { keyringFailure } from "../../secrets/keyring-unavailable.js";
import { writeFileAtomic } from "../atomic-write.js";
import * as path from "path";
import {
  getSecretsProvider,
  namedSecretRef,
  notConfiguredMessage,
  readSecretsConfig,
  secretsStatus,
  SecretsNotConfiguredError,
  type SecretRef,
  type SecretsConfig,
  type SecretsProvider,
  type SecretsProviderName,
} from "../../secrets/stores/index.js";
import {
  readDenConfig,
  readUserConfig,
  writeUserConfig,
  type UserConfig,
} from "../den-config.js";
import { envKey, product } from "../product.js";
import { builtinEntry, type CatalogEntry } from "./catalog.js";

const CLAUDE_SIGN_IN = builtinEntry("den-claude")!.signIn!;

export const AGENT_TOKEN_REF_NAME = "agent_signin_token";

export function agentTokenRefName(runtimeId: string): string {
  return runtimeId === "den-claude"
    ? AGENT_TOKEN_REF_NAME
    : `${AGENT_TOKEN_REF_NAME}_${runtimeId.replace(/-/g, "_")}`;
}

export const SIGNIN_ENV = "DEN_AGENT_SIGNIN";

export const HOST_JOB_FILE = "sessions-host-job.json";

export const TOKEN_META_FILE = "agent-signin-token.json";

export const TOKEN_CLEARED_FILE = "agent-signin-token-cleared.json";

export const DEFAULT_TOKEN_WARN_DAYS = (CLAUDE_SIGN_IN.lastsDays ?? 365) - 35;

export const TOKEN_MAKE_HINT = CLAUDE_SIGN_IN.command ?? "claude setup-token";

export const TOKEN_RUNTIME = builtinEntry("den-claude")!.name;
export const TOKEN_DOCS = CLAUDE_SIGN_IN.docs;

export type SignInMode = "token" | "desktop";

export function agentSignInMode(
  env: NodeJS.ProcessEnv,
  stateDir: string,
): SignInMode {
  const v = env[SIGNIN_ENV];
  if (v === "token") return "token";
  if (v === "desktop") return "desktop";
  try {
    const j = JSON.parse(
      fs.readFileSync(path.join(stateDir, HOST_JOB_FILE), "utf-8"),
    ) as { mode?: unknown };
    return j.mode === "always" ? "token" : "desktop";
  } catch {
    return "desktop";
  }
}

export function agentTokenRef(
  cfg: () => SecretsConfig = readSecretsConfig,
  team: () => SecretsConfig["refs"] = () => readDenConfig().secrets?.refs,
  name: string = AGENT_TOKEN_REF_NAME,
): SecretRef | null {
  try {
    const c = cfg();
    let t: SecretsConfig["refs"];
    try {
      t = team();
    } catch {
      t = undefined;
    }
    const fromTeam = t?.[name]
      ? namedSecretRef(name, {
          ...c,
          refs: { [name]: t[name] },
        })
      : null;
    return fromTeam ?? namedSecretRef(name, c);
  } catch {
    return null;
  }
}

export function newAgentTokenRef(
  backend: SecretsProviderName,
): Partial<SecretRef> | null {
  switch (backend) {
    case "1password":
      return {
        item: `${product().title} agent sign-in`,
        field: "password",
      };
    case "doppler":
      return { key: envKey("AGENT_SIGNIN_TOKEN") };
    default:
      return null;
  }
}

export function tokenShapeError(raw: string): string | null {
  const t = raw.trim();
  if (!t) return "no token given";
  if (/\s/.test(t)) return "a token is one word: it has blanks or line breaks";
  if (t.length < 16) return "too short to be a token";
  if (t.length > 4096) return "too long to be a token";
  return null;
}

export function withoutSecret(text: string, secret: string): string {
  const s = String(text)
    .split("\n")
    .filter((l) => !/^Command failed:/.test(l))
    .join(" ");
  return (secret ? s.split(secret).join("***") : s).trim();
}

export interface TokenMeta {
  setAt: string;
  store?: string;
}

export function readTokenMeta(stateDir: string): TokenMeta | null {
  try {
    const j = JSON.parse(
      fs.readFileSync(path.join(stateDir, TOKEN_META_FILE), "utf-8"),
    ) as Partial<TokenMeta>;
    return typeof j.setAt === "string" && !isNaN(Date.parse(j.setAt))
      ? { setAt: j.setAt, ...(j.store ? { store: String(j.store) } : {}) }
      : null;
  } catch {
    return null;
  }
}

function writeTokenMeta(stateDir: string, meta: TokenMeta): void {
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  writeFileAtomic(
    path.join(stateDir, TOKEN_META_FILE),
    JSON.stringify(meta) + "\n",
    { mode: 0o600 },
  );
}

export function tokenWarnDays(read: () => UserConfig = readUserConfig): number {
  try {
    const v = Number(
      (read().agents as Record<string, unknown> | undefined)
        ?.signin_token_warn_days,
    );
    return Number.isFinite(v) && v > 0 ? v : DEFAULT_TOKEN_WARN_DAYS;
  } catch {
    return DEFAULT_TOKEN_WARN_DAYS;
  }
}

export interface TokenStoreDeps {
  provider?: () => SecretsProvider;
  ref?: () => SecretRef | null;
  status?: () => ReturnType<typeof secretsStatus>;
  saveRef?: (ref: Partial<SecretRef>) => void;
  stateDir: string;
  now?: () => Date;
  inDen?: boolean;
  refName?: string;
  fresh?: (backend: SecretsProviderName) => Partial<SecretRef> | null;
  recordSet?: (meta: TokenMeta) => void;
  env?: NodeJS.ProcessEnv;
}

export const ENV_SET_OUTSIDE_DEN =
  "with secrets.provider env the token lives only in Den's running process; set it in Settings, or use 1password or doppler";

export class EnvOutsideDenError extends Error {
  readonly code = "env_outside_den";
  constructor() {
    super(ENV_SET_OUTSIDE_DEN);
    this.name = "EnvOutsideDenError";
  }
}

export function dropStaleEnvTokenRecord(d: {
  stateDir: string;
  env?: NodeJS.ProcessEnv;
  ref?: () => SecretRef | null;
  status?: () => ReturnType<typeof secretsStatus>;
}): boolean {
  const env = d.env ?? process.env;
  const st = (
    d.status ?? (() => secretsStatus(undefined, env, { detect: false }))
  )();
  if (st.backend !== "env") return false;
  const file = path.join(d.stateDir, TOKEN_META_FILE);
  if (!fs.existsSync(file)) return false;
  const key = (d.ref ?? (() => agentTokenRef()))()?.key;
  if (key && env[key] !== undefined && env[key] !== "") return false;
  fs.rmSync(file, { force: true });
  return true;
}

export async function saveAgentToken(
  token: string,
  d: TokenStoreDeps,
): Promise<{ ref: "configured" | "created"; store: string }> {
  const bad = tokenShapeError(token);
  if (bad) throw new Error(bad);
  const value = token.trim();
  const st = (d.status ?? (() => secretsStatus()))();
  if (st.backend === "none") throw new NoSecretsStoreError();
  const provider = (d.provider ?? getSecretsProvider)();
  const name = d.refName ?? AGENT_TOKEN_REF_NAME;
  let ref = (d.ref ?? (() => agentTokenRef(undefined, undefined, name)))();
  let created: Partial<SecretRef> | null = null;
  if (!ref) {
    const fresh =
      !st.implicit && st.detect.available
        ? (d.fresh ?? newAgentTokenRef)(st.backend)
        : null;
    ref = fresh
      ? namedSecretRef(name, { refs: { [name]: fresh } }, st.backend)
      : null;
    if (!fresh || !ref)
      throw new SecretsNotConfiguredError(
        st.backend === "env"
          ? `the env secrets backend keeps nothing a daemon can read: choose 1password or doppler (secrets.provider), or set secrets.refs.${name} in ${product().configFile}`
          : notConfiguredMessage(name),
      );
    created = fresh;
  }
  if (st.backend === "env" && !d.inDen) throw new EnvOutsideDenError();
  try {
    await provider.set(ref, value);
  } catch (err) {
    const why =
      withoutSecret(String((err as Error)?.message ?? err), value) ||
      "the secrets store refused it";
    const always =
      agentSignInMode(d.env ?? process.env, d.stateDir) === "token";
    throw (always && keyringFailure(st.backend, why)) || new Error(why);
  }
  if (created) {
    const save =
      d.saveRef ??
      ((r: Partial<SecretRef>) => {
        const user = readUserConfig();
        const secrets = user.secrets ?? {};
        writeUserConfig({
          ...user,
          secrets: {
            ...secrets,
            refs: { ...secrets.refs, [name]: r },
          },
        });
      });
    save(created);
  }
  const meta = {
    setAt: (d.now ?? (() => new Date()))().toISOString(),
    store: st.label,
  };
  if (d.recordSet) d.recordSet(meta);
  else {
    writeTokenMeta(d.stateDir, meta);
    fs.rmSync(path.join(d.stateDir, TOKEN_CLEARED_FILE), { force: true });
  }
  return { ref: created ? "created" : "configured", store: st.label };
}

export interface TokenClearDeps extends Omit<
  TokenStoreDeps,
  "saveRef" | "now"
> {
  env?: NodeJS.ProcessEnv;
  userRef?: () => Partial<SecretRef> | undefined;
  dropRef?: () => void;
  refName?: string;
  fresh?: (backend: SecretsProviderName) => Partial<SecretRef> | null;
  record?: {
    has: () => boolean;
    forget: () => void;
    markCleared: () => void;
  };
}

export type TokenClearResult =
  | { cleared: false }
  | {
      cleared: true;
      store: string;
      how: "item" | "deleted" | "process";
      refDropped: boolean;
      inProcess?: boolean;
    };

export async function clearAgentToken(
  d: TokenClearDeps,
): Promise<TokenClearResult> {
  const st = (d.status ?? (() => secretsStatus()))();
  if (st.backend === "none") throw new NoSecretsStoreError();
  const name = d.refName ?? AGENT_TOKEN_REF_NAME;
  const ref = (d.ref ?? (() => agentTokenRef(undefined, undefined, name)))();
  const forget =
    d.record?.forget ??
    (() => {
      fs.rmSync(path.join(d.stateDir, TOKEN_META_FILE), { force: true });
    });
  if (st.backend === "env") {
    const env = d.env ?? process.env;
    const key = ref?.key;
    const hadRecord = d.record
      ? d.record.has()
      : fs.existsSync(path.join(d.stateDir, TOKEN_META_FILE));
    const inProcess = !!key && env[key] !== undefined;
    forget();
    if (inProcess) delete env[key!];
    if (!hadRecord && !inProcess) return { cleared: false };
    return {
      cleared: true,
      store: st.label,
      how: "process",
      inProcess,
      refDropped: false,
    };
  }
  if (!ref) {
    forget();
    return { cleared: false };
  }
  const provider = (d.provider ?? getSecretsProvider)();
  if (!provider.delete)
    throw new Error(`${st.label} can't remove a secret from here`);
  const userRef = (
    d.userRef ?? (() => readUserConfig().secrets?.refs?.[name])
  )();
  const fresh = (d.fresh ?? newAgentTokenRef)(st.backend);
  const madeByDen =
    !!userRef &&
    !!fresh &&
    Object.entries(fresh).every(
      ([k, v]) => (userRef as Record<string, unknown>)[k] === v,
    ) &&
    Object.entries(fresh).every(
      ([k, v]) => (ref as unknown as Record<string, unknown>)[k] === v,
    );
  try {
    await provider.delete(ref, {
      wholeItem: madeByDen && st.backend === "1password",
    });
  } catch (err) {
    throw new Error(
      String((err as Error)?.message ?? err).trim() ||
        "the secrets store refused it",
    );
  }
  forget();
  if (madeByDen) {
    (
      d.dropRef ??
      (() => {
        const user = readUserConfig();
        const refs = { ...(user.secrets?.refs ?? {}) };
        delete refs[name];
        writeUserConfig({ ...user, secrets: { ...user.secrets, refs } });
      })
    )();
  } else if (d.record) {
    d.record.markCleared();
  } else {
    fs.mkdirSync(d.stateDir, { recursive: true, mode: 0o700 });
    writeFileAtomic(
      path.join(d.stateDir, TOKEN_CLEARED_FILE),
      JSON.stringify({ clearedAt: new Date().toISOString() }) + "\n",
      { mode: 0o600 },
    );
  }
  return {
    cleared: true,
    store: st.label,
    how: madeByDen && st.backend === "1password" ? "item" : "deleted",
    refDropped: madeByDen,
  };
}

export async function readAgentToken(
  d: Omit<TokenStoreDeps, "stateDir" | "saveRef" | "now">,
): Promise<{ token: string | null; reason?: string }> {
  const ref = (d.ref ?? (() => agentTokenRef()))();
  if (!ref) return { token: null, reason: "not set" };
  const provider = (d.provider ?? getSecretsProvider)();
  try {
    if (provider.tryGetWithReason) {
      const r = await provider.tryGetWithReason(ref);
      return r.value
        ? { token: r.value }
        : { token: null, reason: r.reason ?? "not in the store" };
    }
    const v = await provider.tryGet(ref);
    return v ? { token: v } : { token: null, reason: "not in the store" };
  } catch {
    return { token: null, reason: "the store could not be read" };
  }
}

export const NO_SECRETS_STORE = "no_secrets_store";

export const NO_STORE_MESSAGE =
  "this install has no secrets store, so the sign-in token can't be kept: set secrets.provider to 1password or doppler";

export class NoSecretsStoreError extends Error {
  readonly code = NO_SECRETS_STORE;
  constructor() {
    super(NO_STORE_MESSAGE);
    this.name = "NoSecretsStoreError";
  }
}

export const NO_TOKEN_NOT_NEEDED =
  "no sign-in token set; needed only under Keep agents running after logout";

export const NO_TOKEN_NO_STORE =
  "no sign-in token set, and this install has no secrets store: set secrets.provider to 1password or doppler first; the token is needed only under Keep agents running after logout";

export const PROCESS_LOCAL_NOTE = "process-local: kept only until Den restarts";

export interface TokenStatus {
  mode: SignInMode;
  configured: boolean;
  setAt: string | null;
  ageDays: number | null;
  old: boolean;
  warnDays: number;
  store: string;
  stored?: boolean;
  reason?: string;
  noStore?: boolean;
  processLocal?: boolean;
  credInKeychain?: boolean;
}

export const CRED_KEYCHAIN_WARNING =
  "the store's credential is in the login keychain, which the always-on service may not reach; use file: or env: (see docs/always-on-gate.md)";

export async function agentTokenStatus(
  d: TokenStatusDeps,
): Promise<TokenStatus> {
  const out = agentTokenStatusNow(d);
  if (out.processLocal) return out;
  const ref = out.configured ? (d.ref ?? (() => agentTokenRef()))() : null;
  if (d.probe && ref) {
    const r = await readAgentToken({ ref: () => ref, provider: d.provider });
    out.stored = !!r.token;
    if (!r.token && r.reason) out.reason = r.reason;
  } else if (d.probe) {
    out.stored = false;
    out.reason = "not set";
  }
  return out;
}

export interface TokenStatusDeps {
  env: NodeJS.ProcessEnv;
  stateDir: string;
  probe?: boolean;
  ref?: () => SecretRef | null;
  provider?: () => SecretsProvider;
  status?: () => ReturnType<typeof secretsStatus>;
  warnDays?: () => number;
  now?: () => Date;
  credSource?: () => string | undefined;
}

export function agentTokenStatusNow(d: TokenStatusDeps): TokenStatus {
  const ref = (d.ref ?? (() => agentTokenRef()))();
  const meta = readTokenMeta(d.stateDir);
  const warnDays = (d.warnDays ?? (() => tokenWarnDays()))();
  const now = (d.now ?? (() => new Date()))().getTime();
  const ageDays = meta
    ? Math.max(0, Math.floor((now - Date.parse(meta.setAt)) / 86_400_000))
    : null;
  let store = "";
  let backend = "";
  try {
    const st = (
      d.status ?? (() => secretsStatus(undefined, d.env, { detect: false }))
    )();
    store = st.label;
    backend = st.backend;
  } catch {
    store = "";
  }
  let cred: string | undefined;
  try {
    cred = (
      d.credSource ??
      (() => readSecretsConfig().onepassword?.token ?? undefined)
    )();
  } catch {
    cred = undefined;
  }
  const credInKeychain =
    backend === "1password" &&
    typeof cred === "string" &&
    cred.trim().startsWith("keychain:");
  const out: TokenStatus = {
    mode: agentSignInMode(d.env, d.stateDir),
    configured:
      !!ref && !fs.existsSync(path.join(d.stateDir, TOKEN_CLEARED_FILE)),
    setAt: meta?.setAt ?? null,
    ageDays,
    old: ageDays !== null && ageDays >= warnDays,
    warnDays,
    store,
    noStore: backend === "none",
    ...(backend === "env" ? { processLocal: true, stored: meta !== null } : {}),
    credInKeychain,
  };
  return out;
}

export function tokenStatusLine(
  st: TokenStatus,
  cli: string,
  localDate: (iso: string) => string = (iso) => iso.slice(0, 10),
  how?: { make: string; set: string },
): { status: "ok" | "warn"; text: string; code: TokenCode } {
  const l = tokenLine(st, cli, localDate, how);
  return st.credInKeychain
    ? {
        status: "warn",
        text: `${l.text}. Also, ${CRED_KEYCHAIN_WARNING}`,
        code: l.code,
      }
    : l;
}

export type TokenCode =
  | "token_not_needed"
  | "token_missing"
  | "token_old"
  | "token_ok";

function tokenLine(
  st: TokenStatus,
  cli: string,
  localDate: (iso: string) => string,
  how?: { make: string; set: string },
): { status: "ok" | "warn"; text: string; code: TokenCode } {
  const fix = `make one with ${how?.make ?? TOKEN_MAKE_HINT}, then ${how?.set ?? `${cli} agents token set`}`;
  if ((!st.configured || st.stored === false) && st.mode !== "token")
    return {
      status: "ok",
      text: st.noStore ? NO_TOKEN_NO_STORE : NO_TOKEN_NOT_NEEDED,
      code: "token_not_needed",
    };
  if (!st.configured || st.stored === false)
    return {
      status: "warn",
      code: "token_missing",
      text:
        `Keep agents running after logout is on, but no sign-in token is configured: ` +
        `agents will not be able to sign in after logout. ` +
        (st.noStore
          ? `This install has no secrets store: set secrets.provider to 1password or doppler first, then ${fix}`
          : `${fix[0]!.toUpperCase()}${fix.slice(1)}`) +
        (st.reason && st.reason !== "not set" ? ` (${st.reason})` : ""),
    };
  if (st.old)
    return {
      status: "warn",
      code: "token_old",
      text: `the agents' sign-in token was set ${st.ageDays} days ago${st.store ? ` (in ${st.store})` : ""}; it lasts about a year: ${fix}`,
    };
  return {
    status: "ok",
    code: "token_ok",
    text: st.setAt
      ? `agents sign in with the token set ${localDate(st.setAt)}${st.store ? ` (in ${st.store})` : ""}${st.processLocal ? ` (${PROCESS_LOCAL_NOTE})` : ""}`
      : `agents sign in with the token in ${st.store || "the secrets store"} (when it was set is not known)`,
  };
}

export interface NoSignIn {
  name: string;
  agents: string[];
}

export function agentsWithoutSignIn(
  records: readonly { id: string; runtime?: string }[],
  entries: readonly Pick<CatalogEntry, "id" | "name" | "signIn">[],
): NoSignIn[] {
  const out: NoSignIn[] = [];
  for (const e of entries) {
    if (e.signIn) continue;
    const agents = records
      .filter((r) => (r.runtime ?? "den-claude") === e.id)
      .map((r) => r.id);
    if (agents.length) out.push({ name: e.name, agents });
  }
  return out;
}

export function noSignInText(list: readonly NoSignIn[]): string {
  return list
    .map(
      (x) =>
        `${x.name} (agent${x.agents.length === 1 ? "" : "s"} ${x.agents.join(", ")}): this agent cannot sign in after logout; it will stop. Its runtime has no sign-in data (agents.runtime_catalog, signIn)`,
    )
    .join(". ");
}
