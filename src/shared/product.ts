
import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import { getDistRoot } from "./paths.js";
import {
  loadProfile,
  profileFrom,
  readProfileFile,
  type ProductProfile,
} from "./profile.js";

export interface Product extends ProductProfile {
  title: string;
  manifestYml: string;
  manifestJson: string;
}

export const TITLE_SAFE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,39}$/u;

export function nameTitle(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function brandNameAt(root: string | null, configFile: string) {
  if (!root) return undefined;
  try {
    const raw = parseYaml(
      fs.readFileSync(path.join(root, configFile), "utf-8"),
    ) as { brand?: { name?: unknown } } | null;
    const n = raw?.brand?.name;
    return typeof n === "string" && n.trim() ? n.trim() : undefined;
  } catch {
    return undefined;
  }
}

export function titleOf(name: string, brandName?: string): string {
  return brandName && TITLE_SAFE.test(brandName) ? brandName : nameTitle(name);
}

function withDerived(p: ProductProfile, root: string | null = null): Product {
  const yml = p.manifestFiles[0];
  return {
    ...p,
    title: titleOf(p.name, brandNameAt(root, p.configFile)),
    manifestYml: yml,
    manifestJson: p.manifestFiles[1] ?? yml.replace(/\.ya?ml$/, "") + ".json",
  };
}

let derived: { profile: ProductProfile; product: Product } | null = null;

export function product(): Product {
  try {
    const root = getDistRoot();
    const profile = loadProfile(root);
    if (derived?.profile !== profile)
      derived = { profile, product: withDerived(profile, root) };
    return derived.product;
  } catch {
    const pinned = process.env.DEN_PROFILE?.trim();
    try {
      return withDerived(pinned ? readProfileFile(pinned) : profileFrom());
    } catch {
      return withDerived(profileFrom());
    }
  }
}

export function envKey(key: string): string {
  return `${product().envPrefix}_${key}`;
}

export function installLocationEnv(
  env: NodeJS.ProcessEnv,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of new Set(["DEN_ROOT", envKey("ROOT"), envKey("HOME")])) {
    const v = env[k];
    if (v) out[k] = v;
  }
  return out;
}

export function envValue(
  key: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  return env[envKey(key)];
}

export function productTokens(p: Product = product()): Record<string, string> {
  return {
    __DEN_CLI__: p.cli,
    __DEN_NAME__: p.name,
    __DEN_TITLE__: p.title,
    __DEN_ENV_PREFIX__: p.envPrefix,
    __DEN_CONFIG_FILE__: p.configFile,
    __DEN_MANIFEST_YML__: p.manifestYml,
    __DEN_MANIFEST_JSON__: p.manifestJson,
    __DEN_SERVICES_DIR__: p.servicesDir,
    __DEN_WORKSPACES_DIR__: p.workspacesDir,
  };
}

export function fillProductTokens(
  text: string,
  p: Product = product(),
): string {
  let out = text;
  for (const [token, value] of Object.entries(productTokens(p)))
    out = out.split(token).join(value);
  return out;
}
