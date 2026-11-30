import * as fs from "node:fs";
import * as path from "node:path";
import {
  loadProfile,
  onProfileCacheReset,
  PROFILE_FILE,
  readEnv,
  type ProductProfile,
} from "./profile.js";
import { ownStateDirOf } from "../secrets/state-folder.js";

export const ENGINE_PACKAGE = "@monster-orange/den";

function isDistRootAt(dir: string): boolean {
  return fs.existsSync(path.join(dir, PROFILE_FILE));
}

function isEngineRootAt(dir: string): boolean {
  try {
    const raw = fs.readFileSync(path.join(dir, "package.json"), "utf-8");
    return (JSON.parse(raw) as { name?: unknown }).name === ENGINE_PACKAGE;
  } catch {
    return false;
  }
}

function walkUp(start: string, test: (dir: string) => boolean): string | null {
  let dir = path.resolve(start);
  for (;;) {
    if (test(dir)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

const entryDir = (): string | null =>
  process.argv[1] ? path.dirname(path.resolve(process.argv[1])) : null;

function rootFromEnv(): string | null {
  const den = process.env.DEN_ROOT?.trim();
  if (den) {
    const resolved = path.resolve(den);
    if (!isDistRootAt(resolved))
      throw new Error(
        `DEN_ROOT is set to "${den}" but that directory has no ${PROFILE_FILE}. ` +
          `Point it at your distribution's checkout, or unset it.`,
      );
    return resolved;
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (!/^[A-Z][A-Z0-9_]*_ROOT$/.test(key) || !value?.trim()) continue;
    const resolved = path.resolve(value.trim());
    if (
      isDistRootAt(resolved) &&
      `${loadProfile(resolved).envPrefix}_ROOT` === key
    )
      return resolved;
  }
  return null;
}

export function getDistRoot(): string {
  const key = distRootKey();
  if (distRootMemo?.key === key) return distRootMemo.root;
  const root = resolveDistRoot();
  distRootMemo = { key, root };
  return root;
}

let distRootMemo: { key: string; root: string } | null = null;

function distRootKey(): string {
  let key = `${process.argv[1] ?? ""}\0${process.env.DEN_PROFILE ?? ""}`;
  for (const name in process.env)
    if (name.endsWith("_ROOT")) key += `\0${name}=${process.env[name]}`;
  return key;
}

export function resetDistRootCache(): void {
  distRootMemo = null;
}
onProfileCacheReset(resetDistRootCache);

function resolveDistRoot(): string {
  const fromEnv = rootFromEnv();
  if (fromEnv) return fromEnv;
  const start = entryDir();
  const root = start ? walkUp(start, isDistRootAt) : null;
  if (root !== null) {
    const key = `${loadProfile(root).envPrefix}_ROOT`;
    const set = process.env[key]?.trim();
    if (set)
      throw new Error(
        `${key} is set to "${set}" but that directory has no ${PROFILE_FILE} ` +
          `for this product. Point ${key} at your checkout, or unset it.`,
      );
    return root;
  }
  for (const [key, value] of Object.entries(process.env))
    if (/^[A-Z][A-Z0-9_]*_ROOT$/.test(key) && value?.trim()) {
      const resolved = path.resolve(value.trim());
      if (
        fs.existsSync(resolved) &&
        !isDistRootAt(resolved) &&
        isProductRootVar(resolved, key)
      )
        throw new Error(
          `${key} is set to "${value}" but that directory has no ${PROFILE_FILE}. ` +
            `Point ${key} at your checkout, or unset it.`,
        );
    }
  throw new Error(
    `cannot locate the distribution root: walked up from ` +
      `"${start ?? "(no entry script)"}" without finding ${PROFILE_FILE}. ` +
      `Set DEN_ROOT (or <PRODUCT>_ROOT) to your checkout directory ` +
      `(the current directory, "${process.cwd()}", is never used as an anchor).`,
  );
}

function isProductRootVar(dir: string, key: string): boolean {
  const pinned = process.env.DEN_PROFILE?.trim();
  if (!pinned) return false;
  return `${loadProfile(dir).envPrefix}_ROOT` === key;
}

export function getEngineRoot(): string {
  const key = `${process.env.DEN_ENGINE_ROOT ?? ""}\0${process.argv[1] ?? ""}\0${process.cwd()}`;
  if (engineRootMemo?.key === key) return engineRootMemo.root;
  const root = resolveEngineRoot();
  engineRootMemo = { key, root };
  return root;
}

let engineRootMemo: { key: string; root: string } | null = null;
onProfileCacheReset(() => {
  engineRootMemo = null;
});

function resolveEngineRoot(): string {
  const env = process.env.DEN_ENGINE_ROOT?.trim();
  if (env) return path.resolve(env);
  for (const start of [entryDir(), process.cwd()]) {
    if (!start) continue;
    const viaWalk = walkUp(start, isEngineRootAt);
    if (viaWalk) return viaWalk;
    const nested = path.join(
      start,
      "node_modules",
      ...ENGINE_PACKAGE.split("/"),
    );
    if (isEngineRootAt(nested)) return nested;
  }
  throw new Error(
    `cannot locate Den's own files: no package.json named ${ENGINE_PACKAGE} ` +
      `above the entry script or the current directory. Set DEN_ENGINE_ROOT.`,
  );
}

export function engineVersion(): string | undefined {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(getEngineRoot(), "package.json"), "utf-8"),
    ) as { version?: unknown };
    return typeof pkg.version === "string" ? pkg.version : undefined;
  } catch {
    return undefined;
  }
}

export function getProfile(): ProductProfile {
  return loadProfile(getDistRoot());
}

export function getInvokeCwd(): string {
  const handed = process.env.DEN_INVOKE_CWD?.trim();
  if (handed) return handed;
  try {
    return readEnv(getProfile(), "INVOKE_CWD") ?? process.cwd();
  } catch {
    return process.cwd();
  }
}

export function getStateDir(): string {
  const profile = getProfile();
  const home = readEnv(profile, "HOME")?.trim();
  if (home) return path.resolve(home);
  return ownStateDir() ?? profile.stateDir;
}

let ownMemo: { root: string; dir: string | null } | null = null;
onProfileCacheReset(() => {
  ownMemo = null;
});

function ownStateDir(): string | null {
  let root: string;
  try {
    root = getDistRoot();
  } catch {
    return null;
  }
  if (ownMemo?.root !== root) ownMemo = { root, dir: ownStateDirOf(root) };
  return ownMemo.dir;
}
