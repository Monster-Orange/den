import { readDenConfig, readUserConfig } from "../../shared/den-config.js";
import type { DetectResult } from "../../shared/strategies/registry.js";
import { ConfigError } from "../../shared/config-error.js";
import {
  describeOpTokenSource,
  opTokenSourceError,
  parseOpTokenSource,
} from "./op-token.js";
import { notConfiguredMessage, SecretsNotConfiguredError } from "./none.js";
import { secretsStrategy, type SecretsStrategy } from "./strategies.js";
import type {
  PreflightResult,
  SecretRef,
  SecretsProvider,
  SecretsProviderName,
} from "./types.js";

import { envKey, product } from "../../shared/product.js";
export * from "./types.js";
export { flatKeyFor, toEnvName, refPath } from "./keys.js";
export { DopplerProvider } from "./doppler.js";
export { EnvProvider } from "./env.js";
export { NoneProvider } from "./none.js";
export { OnePasswordProvider } from "./onepassword.js";
export { notConfiguredMessage, SecretsNotConfiguredError } from "./none.js";
export { secretsStrategy, secretsStrategyIds } from "./strategies.js";
export type { SecretsStrategy, SecretsSetupContext } from "./strategies.js";
export * from "./secret-env.js";
export * from "./op-token.js";

export interface SecretsConfig {
  provider?: SecretsProviderName;
  required?: boolean;
  doppler?: { project?: string; config?: string };
  onepassword?: {
    account?: string;
    token?: string;
  };
  keys?: Record<string, string>;
  refs?: Record<string, Partial<SecretRef>>;
  developer_keys?: DeveloperKeysConfig;
}

export interface DeveloperKeyDef {
  field: string;
  description?: string;
  url?: string;
  required?: boolean;
}

export interface DeveloperKeysConfig {
  vault?: string;
  item?: string;
  env_file?: string;
  fields?: DeveloperKeyDef[];
}

export const SECRETS_PROVIDERS: readonly SecretsProviderName[] = [
  "none",
  "doppler",
  "1password",
  "env",
];

export const IMPLICIT_SECRETS_PROVIDER: SecretsProviderName = "doppler";

function isProviderName(v: unknown): v is SecretsProviderName {
  return (
    typeof v === "string" &&
    (SECRETS_PROVIDERS as string[]).includes(v) &&
    secretsStrategy(v) !== undefined
  );
}

export function readSecretsConfig(): SecretsConfig {
  let team: SecretsConfig = {};
  let user: SecretsConfig = {};
  try {
    team = readDenConfig().secrets ?? {};
  } catch {
    /* empty */
  }
  try {
    user = readUserConfig().secrets ?? {};
  } catch {
    /* empty */
  }
  const tokenErr =
    user.onepassword?.token === undefined || user.onepassword.token === null
      ? null
      : opTokenSourceError(user.onepassword.token);
  if (tokenErr) {
    const key = "secrets.onepassword.token";
    throw new ConfigError([
      {
        file: "config/local/user.yml",
        key,
        message: tokenErr,
        text: `${key} ${tokenErr}`,
      },
    ]);
  }
  return {
    ...team,
    ...user,
    doppler: { ...team.doppler, ...user.doppler },
    onepassword: {
      ...team.onepassword,
      ...user.onepassword,
      token: user.onepassword?.token ?? undefined,
    },
    keys: { ...team.keys, ...user.keys },
    refs: { ...team.refs, ...user.refs },
  };
}

export function refIsComplete(
  name: SecretsProviderName,
  ref: Partial<SecretRef> | undefined,
): boolean {
  if (!ref || typeof ref !== "object") return false;
  return secretsStrategy(name)?.capabilities.refComplete(ref) ?? false;
}

export function namedSecretRef(
  name: string,
  cfg: SecretsConfig = readSecretsConfig(),
  provider: SecretsProviderName = resolveProviderName(cfg),
): SecretRef | null {
  const raw = cfg.refs?.[name];
  if (!refIsComplete(provider, raw)) return null;
  const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
  const ref: SecretRef = {
    vault: str(raw!.vault),
    item: str(raw!.item),
    field: str(raw!.field) || str(raw!.key),
  };
  if (str(raw!.key)) ref.key = str(raw!.key);
  return ref;
}

export interface ResolvedProvider {
  name: SecretsProviderName;
  implicit: boolean;
}

export function resolveProvider(
  cfg: SecretsConfig,
  env: NodeJS.ProcessEnv = process.env,
): ResolvedProvider {
  const fromEnv = env.DEN_SECRETS_PROVIDER;
  if (fromEnv) {
    if (!isProviderName(fromEnv)) {
      throw new Error(
        `${envKey("SECRETS_PROVIDER")}="${fromEnv}" is not one of ${SECRETS_PROVIDERS.join(", ")}`,
      );
    }
    return { name: fromEnv, implicit: false };
  }
  if (cfg.provider !== undefined && !isProviderName(cfg.provider)) {
    throw new Error(
      `secrets.provider "${String(cfg.provider)}" is not one of ${SECRETS_PROVIDERS.join(", ")}`,
    );
  }
  return cfg.provider
    ? { name: cfg.provider, implicit: false }
    : { name: IMPLICIT_SECRETS_PROVIDER, implicit: true };
}

export function resolveProviderName(
  cfg: SecretsConfig,
  env: NodeJS.ProcessEnv = process.env,
): SecretsProviderName {
  return resolveProvider(cfg, env).name;
}

export function strategyFor(name: SecretsProviderName): SecretsStrategy {
  const s = secretsStrategy(name);
  if (!s) throw new Error(`secrets strategy "${name}" is not registered`);
  return s;
}

export function createSecretsProvider(
  name: SecretsProviderName,
  cfg: SecretsConfig = {},
): SecretsProvider {
  return strategyFor(name).capabilities.create(cfg);
}

class DetectedProvider implements SecretsProvider {
  constructor(
    private readonly inner: SecretsProvider,
    private readonly strategy: SecretsStrategy,
    private readonly implicit = false,
  ) {}
  get name(): SecretsProviderName {
    return this.inner.name;
  }
  private unavailable(): string | null {
    if (this.implicit) warnImplicitOnce();
    const d = this.strategy.detect();
    return d.available ? null : `not available: ${d.reason ?? "unavailable"}`;
  }
  async isReady(): Promise<boolean> {
    return this.unavailable() ? false : this.inner.isReady();
  }
  async get(ref: SecretRef): Promise<string> {
    const why = this.unavailable();
    if (why) throw new Error(`${this.name} secrets backend ${why}`);
    return this.inner.get(ref);
  }
  async tryGet(ref: SecretRef): Promise<string | null> {
    return this.unavailable() ? null : this.inner.tryGet(ref);
  }
  async tryGetWithReason(
    ref: SecretRef,
  ): Promise<{ value: string | null; reason?: string }> {
    const why = this.unavailable();
    if (why) return { value: null, reason: why };
    if (this.inner.tryGetWithReason) return this.inner.tryGetWithReason(ref);
    return { value: await this.inner.tryGet(ref) };
  }
  async set(ref: SecretRef, value: string): Promise<void> {
    const why = this.unavailable();
    if (why) throw new Error(`${this.name} secrets backend ${why}`);
    return this.inner.set(ref, value);
  }
  async delete(ref: SecretRef, opts?: { wholeItem?: boolean }): Promise<void> {
    const why = this.unavailable();
    if (why) throw new Error(`${this.name} secrets backend ${why}`);
    if (!this.inner.delete)
      throw new Error(`${this.name} can't remove a secret from here`);
    return this.inner.delete(ref, opts);
  }
  async preflight(): Promise<PreflightResult> {
    if (this.implicit) return { ok: true };
    const why = this.unavailable();
    if (why)
      return {
        ok: false,
        message:
          `${this.strategy.capabilities.label} ${why}.\n` +
          `Install it, or set secrets.provider in ${product().configFile} (none | doppler | 1password | env).`,
      };
    return this.inner.preflight();
  }
  runPrefix(): string[] {
    if (this.implicit) return [];
    return this.unavailable() ? [] : this.inner.runPrefix();
  }
}

let warnedImplicit = false;
function warnImplicitOnce(): void {
  if (warnedImplicit) return;
  warnedImplicit = true;
  console.warn(`⚠️  ${IMPLICIT_PROVIDER_WARNING}`);
}

let cached: SecretsProvider | null = null;
let cachedKey = "";

export function getSecretsProvider(): SecretsProvider {
  const cfg = readSecretsConfig();
  const { name, implicit } = resolveProvider(cfg);
  const key = `${name}|${implicit}|${JSON.stringify(cfg)}`;
  if (!cached || key !== cachedKey) {
    cached = new DetectedProvider(
      createSecretsProvider(name, cfg),
      strategyFor(name),
      implicit,
    );
    cachedKey = key;
  }
  return cached;
}

export interface SecretsStatus {
  backend: SecretsProviderName;
  label: string;
  implicit: boolean;
  detect: DetectResult;
}

export function secretsStatus(
  cfg: SecretsConfig = readSecretsConfig(),
  env: NodeJS.ProcessEnv = process.env,
  opts: { detect?: boolean } = {},
): SecretsStatus {
  let r: ResolvedProvider;
  try {
    r = resolveProvider(cfg, env);
  } catch (err) {
    return {
      backend: "none",
      label: "none",
      implicit: false,
      detect: { available: false, reason: (err as Error).message },
    };
  }
  const s = strategyFor(r.name);
  return {
    backend: r.name,
    label: s.capabilities.label,
    implicit: r.implicit,
    detect:
      opts.detect === false
        ? { available: false, reason: "not checked: nothing needs it" }
        : s.detect(env),
  };
}

export function secretsProcessEnv(
  cfg: SecretsConfig = readSecretsConfig(),
  env: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  let name: SecretsProviderName;
  try {
    name = resolveProviderName(cfg, env);
  } catch {
    return {};
  }
  return strategyFor(name).capabilities.env?.(cfg, env) ?? {};
}

export function opTokenSourceSetting(
  cfg: SecretsConfig | (() => SecretsConfig) = readSecretsConfig,
): string {
  try {
    const raw = (typeof cfg === "function" ? cfg() : cfg).onepassword?.token;
    return raw === undefined || raw === null
      ? "not set"
      : describeOpTokenSource(parseOpTokenSource(raw));
  } catch {
    return "invalid: see secrets.onepassword.token";
  }
}

export const ENGINE_SECRET_REFS = ["sudo", "journeys_agent_key"] as const;

export const IMPLICIT_PROVIDER_WARNING =
  "secrets.provider is not set; the implicit doppler default is deprecated and will be removed in a later minor. " +
  "Set it explicitly: doppler, 1password, env or none.";

export function secretsConfigWarnings(
  cfg?: SecretsConfig,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  try {
    cfg ??= readSecretsConfig();
  } catch (err) {
    return [(err as Error).message];
  }
  let r: ResolvedProvider;
  try {
    r = resolveProvider(cfg, env);
  } catch (err) {
    return [(err as Error).message];
  }
  const out: string[] = [];
  if (
    r.name === "1password" &&
    !ENGINE_SECRET_REFS.some((n) => refIsComplete(r.name, cfg.refs?.[n]))
  ) {
    out.push(
      "secrets.provider is 1password but secrets.refs is empty: Den no longer assumes a default vault, item or field. " +
        `Add the refs to ${product().configFile}, e.g.\n` +
        "  secrets:\n" +
        "    refs:\n" +
        "      sudo: { vault: <vault>, item: <item>, field: <field> }\n" +
        "      journeys_agent_key: { vault: <vault>, item: <item>, field: CURSOR_API_KEY }\n" +
        "The vault-backed features (saved sudo password, journeys agent key) stay off until then.",
    );
  }
  return out;
}

export function requireNamedSecretRef(
  name: string,
  cfg: SecretsConfig = readSecretsConfig(),
): SecretRef {
  const ref = namedSecretRef(name, cfg);
  if (!ref) throw new SecretsNotConfiguredError(notConfiguredMessage(name));
  return ref;
}

export function resetSecretsProviderCache(): void {
  cached = null;
  cachedKey = "";
  warnedImplicit = false;
}
