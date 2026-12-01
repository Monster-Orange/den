
import * as fs from "fs";
import * as path from "path";
import { readOriginUrl, type GitLookup } from "../../github/git/origin-url.js";
import { cachedRead } from "../../shared/read-cache.js";
import { getDistRoot } from "../../shared/paths.js";
import { parse as parseYaml } from "yaml";
import type { RawManifest } from "../../shared/types/index.js";

import { product } from "../../shared/product.js";
import { mergeOverride } from "./merge-override.js";
const MANIFEST_NAMES = [
  `${product().manifestYml}`,
  `${product().manifestJson}`,
] as const;

function present(p: string, entry = false): boolean {
  if (!entry) return fs.existsSync(p);
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

export function repoManifestPath(
  repoPath: string,
  look: HeldLookup = {},
): string | null {
  for (const name of MANIFEST_NAMES) {
    const p = path.join(repoPath, name);
    if (present(p, !!look.gitRoots)) return p;
  }
  return null;
}


const originCache = new Map<string, string | null>();

export interface HeldLookup {
  gitRoots?: readonly string[];
}

export function originRepoName(
  repoPath: string,
  look: HeldLookup = {},
): string | null {
  const contained: GitLookup | undefined = look.gitRoots
    ? { roots: look.gitRoots }
    : undefined;
  if (!contained && originCache.has(repoPath))
    return originCache.get(repoPath)!;
  const url = readOriginUrl(repoPath, contained);
  const name = url
    ? url
        .replace(/\.git$/, "")
        .split(/[/:]/)
        .pop() || null
    : null;
  if (!contained) originCache.set(repoPath, name);
  return name;
}

export function heldManifestsDir(): string {
  return process.env.DEN_MANIFESTS_DIR ?? path.join(getDistRoot(), "manifests");
}

function managedCloneRepo(repoPath: string): string | null {
  const parent = path.dirname(repoPath);
  return path.basename(path.dirname(parent)) === `${product().servicesDir}`
    ? path.basename(parent)
    : null;
}

function repoKeys(repoPath: string, look: HeldLookup = {}): string[] {
  return [
    originRepoName(repoPath, look),
    managedCloneRepo(repoPath),
    path.basename(repoPath),
  ].filter((k): k is string => !!k);
}

function heldFile(
  repoPath: string,
  suffix: string,
  look: HeldLookup = {},
): string | null {
  for (const key of repoKeys(repoPath, look)) {
    const p = path.join(heldManifestsDir(), `${key}${suffix}`);
    if (present(p, !!look.gitRoots)) return p;
  }
  return null;
}

export function heldManifestPath(
  repoPath: string,
  look: HeldLookup = {},
): string | null {
  return heldFile(repoPath, `${product().manifestYml}`, look);
}

export function overrideSuffix(): string {
  return `.override${path.extname(product().manifestYml) || ".yml"}`;
}

export function overrideManifestPath(
  repoPath: string,
  look: HeldLookup = {},
): string | null {
  return heldFile(repoPath, overrideSuffix(), look);
}

export function resolveManifestPath(repoPath: string): string | null {
  return repoManifestPath(repoPath) ?? heldManifestPath(repoPath);
}

export function manifestSource(repoPath: string): "repo" | "held" | null {
  if (repoManifestPath(repoPath)) return "repo";
  return heldManifestPath(repoPath) ? "held" : null;
}


export type ManifestLayer = "repo" | "held" | "override";

export interface ManifestLoad {
  manifest: RawManifest | null;
  layers: ManifestLayer[];
  baseFile: string | null;
  baseLayer: "repo" | "held" | null;
  overrideFile: string | null;
  error?: string;
}

export function parseManifestText(
  filePath: string,
  raw: string,
): Record<string, unknown> | null {
  const parsed: unknown = filePath.endsWith(".json")
    ? JSON.parse(raw)
    : parseYaml(raw);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
    return null;
  const m = parsed as Record<string, unknown>;
  if (Array.isArray(m.services) && m.services.length === 0) m.services = {};
  return m;
}

const parsedCache = new Map<
  string,
  { raw: string; parsed: Record<string, unknown> | null }
>();

function parseCached(
  file: string,
  raw: string,
): Record<string, unknown> | null {
  const hit = parsedCache.get(file);
  if (hit && hit.raw === raw) return hit.parsed && structuredClone(hit.parsed);
  const parsed = parseManifestText(file, raw);
  parsedCache.set(file, { raw, parsed });
  return parsed && structuredClone(parsed);
}

export function orphanOverrideMessage(): string {
  return `an override with no base manifest is not a manifest: add a ${product().manifestYml} to the repo, or to manifests/`;
}

export interface Located {
  baseFile: string | null;
  baseLayer: "repo" | "held" | null;
  overrideFile: string | null;
}

export function locateManifest(
  repoPath: string,
  look: HeldLookup = {},
): Located {
  return locate(repoPath, look);
}

function locate(repoPath: string, look: HeldLookup = {}): Located {
  const own = repoManifestPath(repoPath, look);
  const held = own ? null : heldManifestPath(repoPath, look);
  return {
    baseFile: own ?? held,
    baseLayer: own ? "repo" : held ? "held" : null,
    overrideFile: overrideManifestPath(repoPath, look),
  };
}

function combine(
  at: Located,
  baseRaw: string | null,
  overrideRaw: string | null,
): ManifestLoad {
  const out: ManifestLoad = { manifest: null, layers: [], ...at };
  const parse = (file: string, raw: string): Record<string, unknown> => {
    const parsed = parseCached(file, raw);
    if (!parsed) throw new Error(`${file}: not a map`);
    return parsed;
  };
  if (!at.baseFile || !at.baseLayer || baseRaw === null) {
    if (at.overrideFile)
      out.error = `${at.overrideFile}: ${orphanOverrideMessage()}`;
    return out;
  }
  try {
    let manifest = parse(at.baseFile, baseRaw);
    const layers: ManifestLayer[] = [at.baseLayer];
    if (at.overrideFile && overrideRaw !== null) {
      manifest = mergeOverride(manifest, parse(at.overrideFile, overrideRaw));
      layers.push("override");
    }
    out.manifest = manifest as unknown as RawManifest;
    out.layers = layers;
  } catch (e) {
    out.error = (e as Error).message;
  }
  return out;
}

export function loadManifest(repoPath: string): ManifestLoad {
  return cachedRead(`manifest:${repoPath}`, () => loadManifestFresh(repoPath));
}

function loadManifestFresh(repoPath: string): ManifestLoad {
  const at = locate(repoPath);
  try {
    return combine(
      at,
      at.baseFile && fs.readFileSync(at.baseFile, "utf-8"),
      at.overrideFile && fs.readFileSync(at.overrideFile, "utf-8"),
    );
  } catch (e) {
    return { manifest: null, layers: [], ...at, error: (e as Error).message };
  }
}

export function manifestLayers(repoPath: string): ManifestLayer[] {
  return loadManifest(repoPath).layers;
}

export function manifestLayersLabel(layers: readonly ManifestLayer[]): string {
  return layers.length > 0 ? layers.join(" + ") : "none";
}

export function readManifest(repoPath: string): RawManifest | null {
  return loadManifest(repoPath).manifest;
}

export async function readManifestAsync(
  repoPath: string,
): Promise<RawManifest | null> {
  const at = locate(repoPath);
  try {
    const { readFile } = await import("fs/promises");
    return combine(
      at,
      at.baseFile && (await readFile(at.baseFile, "utf-8")),
      at.overrideFile && (await readFile(at.overrideFile, "utf-8")),
    ).manifest;
  } catch {
    return null;
  }
}

export const MANIFEST_DISPLAY_NAME = `${product().manifestYml}`;
