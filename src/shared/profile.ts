
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";

export const PROFILE_FILE = "den.yml";

export interface ProductProfile {
  name: string;
  cli: string;
  envPrefix: string;
  configFile: string;
  manifestFiles: string[];
  stateDir: string;
  servicesDir: string;
  workspacesDir: string;
}

interface RawProduct {
  name?: unknown;
  cli?: unknown;
  env_prefix?: unknown;
  config?: unknown;
  manifest?: unknown;
  state_dir?: unknown;
  services_dir?: unknown;
  workspaces_dir?: unknown;
}

const SLUG = /^[a-z][a-z0-9-]*$/;
const SAFE_PATH = /^[A-Za-z0-9._/-]+$/;
const PREFIX = /^[A-Z][A-Z0-9_]*$/;

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

const expandHome = (p: string): string =>
  p === "~"
    ? os.homedir()
    : p.startsWith("~/")
      ? path.join(os.homedir(), p.slice(2))
      : p;

export function profileFrom(
  raw: RawProduct = {},
  baseDir: string = process.cwd(),
): ProductProfile {
  const name = str(raw.name) ?? "den";
  if (!SLUG.test(name))
    throw new Error(
      `den.yml: product.name "${name}" must be lower-case letters, digits and "-", starting with a letter`,
    );
  const envPrefix =
    str(raw.env_prefix) ?? name.toUpperCase().replace(/-/g, "_");
  if (!PREFIX.test(envPrefix))
    throw new Error(
      `den.yml: product.env_prefix "${envPrefix}" must be upper-case letters, digits and "_"`,
    );
  const cli = str(raw.cli) ?? name;
  if (!SLUG.test(cli))
    throw new Error(
      `den.yml: product.cli "${cli}" must be lower-case letters, digits and "-", starting with a letter`,
    );
  for (const key of [
    "config",
    "manifest",
    "services_dir",
    "workspaces_dir",
  ] as const) {
    const v = str(raw[key]);
    if (v !== undefined && !SAFE_PATH.test(v))
      throw new Error(
        `den.yml: product.${key} "${v}" may use only letters, digits, ".", "_", "-" and "/"`,
      );
  }
  const manifest = str(raw.manifest) ?? `.${name}.yml`;
  const json = manifest.replace(/\.ya?ml$/, ".json");
  return {
    name,
    cli,
    envPrefix,
    configFile: str(raw.config) ?? `config/${name}.yml`,
    manifestFiles: json === manifest ? [manifest] : [manifest, json],
    stateDir: path.resolve(
      baseDir,
      expandHome(str(raw.state_dir) ?? `~/.${name}`),
    ),
    servicesDir: str(raw.services_dir) ?? `.${name}-services`,
    workspacesDir: str(raw.workspaces_dir) ?? `${name}-workspaces`,
  };
}

export function readProfileFile(file: string): ProductProfile {
  let raw: { product?: RawProduct } | null;
  try {
    raw = parseYaml(fs.readFileSync(file, "utf-8")) as typeof raw;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return profileFrom();
    throw new Error(`${file}: ${(e as Error).message}`);
  }
  return profileFrom(raw?.product ?? {}, path.dirname(path.resolve(file)));
}

let cached: { key: string; profile: ProductProfile } | null = null;

export function loadProfile(root: string): ProductProfile {
  const file = process.env.DEN_PROFILE?.trim() || path.join(root, PROFILE_FILE);
  if (cached?.key !== file)
    cached = { key: file, profile: readProfileFile(file) };
  return cached.profile;
}

const resetHooks: (() => void)[] = [];

export function onProfileCacheReset(hook: () => void): void {
  resetHooks.push(hook);
}

export function resetProfileCache(): void {
  cached = null;
  for (const hook of resetHooks) hook();
}

export function envName(profile: ProductProfile, key: string): string {
  return `${profile.envPrefix}_${key}`;
}

export function readEnv(
  profile: ProductProfile,
  key: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  return env[envName(profile, key)];
}
