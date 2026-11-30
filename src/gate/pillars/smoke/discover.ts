
import * as fs from "fs";
import * as path from "path";
import { readManifest } from "../../../shared/manifest/read-manifest.js";
import { cloneDirFor } from "../../../shared/smoke/repo-cloner.js";
import { isLocalEnabled } from "../../../shared/den-config.js";
import {
  getActiveWorkspace,
  listWorkspaceServices,
} from "../../../shared/environment-manager/workspaces.js";
import { readCatalog } from "../../../shared/environment-manager/catalog.js";
import { getDistRoot } from "../../../shared/paths.js";
import type {
  DiscoveredRepo,
  Environment,
  PerformanceServiceConfig,
  SmokeServiceConfig,
} from "../../../shared/types/index.js";

import { product } from "../../../shared/product.js";
const ROOT = getDistRoot();
const REGISTERED_FILE = path.resolve(
  ROOT,
  "config",
  "local",
  "registered-repos.json",
);
const LINKED_REPOS_DIR = path.resolve(ROOT, `.${product().name}`);


export function discoverRepos(): DiscoveredRepo[] {
  if (isLocalEnabled()) {
    return discoverFromWorkspace();
  }
  return discoverFromRegistry();
}

function discoverFromWorkspace(): DiscoveredRepo[] {
  const active = getActiveWorkspace();
  if (!active) return discoverFromRegistry();

  const catalog = readCatalog();
  const services = listWorkspaceServices(active.config, catalog, active.name);

  const results: DiscoveredRepo[] = [];
  const seen = new Set<string>();

  for (const svc of services) {
    if (!svc.repoPath || seen.has(svc.repoName)) continue;
    seen.add(svc.repoName);
    addRepo(results, seen, svc.repoPath, svc.repoName);
  }

  return results;
}

function discoverFromRegistry(): DiscoveredRepo[] {
  const results: DiscoveredRepo[] = [];
  const seen = new Set<string>();

  if (fs.existsSync(REGISTERED_FILE)) {
    try {
      const paths = JSON.parse(
        fs.readFileSync(REGISTERED_FILE, "utf-8"),
      ) as string[];
      for (const p of paths) addRepo(results, seen, p, path.basename(p));
    } catch (err) {
      console.warn(`  ⚠  Failed to read ${REGISTERED_FILE}: ${err}`);
    }
  }

  if (fs.existsSync(LINKED_REPOS_DIR)) {
    for (const entry of fs.readdirSync(LINKED_REPOS_DIR)) {
      const repoPath = path.join(LINKED_REPOS_DIR, entry);
      try {
        fs.lstatSync(repoPath);
      } catch {
        continue;
      }
      addRepo(results, seen, repoPath, entry);
    }
  }

  return results;
}

function addRepo(
  results: DiscoveredRepo[],
  seen: Set<string>,
  repoPath: string,
  fallbackName: string,
): void {
  const manifest = readManifest(repoPath);
  if (!manifest) return;
  try {
    const resolved = fs.realpathSync(repoPath);
    if (seen.has(resolved)) return;
    seen.add(resolved);
    results.push({
      repoName: manifest.name ?? fallbackName,
      repoPath: resolved,
      manifest,
    });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      console.warn(
        `  ⚠  ${fallbackName}: no checkout at ${repoPath}, skipped. ` +
          `Use your own (${product().cli} use-local ${fallbackName}) or let ${product().cli} clone it (${product().cli} up ${fallbackName}).`,
      );
      return;
    }
    console.warn(`  ⚠  Failed to register repo at ${repoPath}: ${err}`);
  }
}

export function resolveRegisteredRepoPath(discovered: DiscoveredRepo): string {
  return discovered.repoPath;
}

export function resolveRepoPath(
  discovered: DiscoveredRepo,
  environment: Environment,
  useLocalCheckout = false,
): string {
  if (environment === "local" || useLocalCheckout) {
    return resolveRegisteredRepoPath(discovered);
  }

  const cloneDir = cloneDirFor(discovered.repoName, environment);
  if (!fs.existsSync(cloneDir)) {
    throw new Error(
      `Smoke clone for "${discovered.repoName}@${environment}" not found at ${cloneDir}.\n` +
        `  Run first: npx tsx src/gate/pillars/smoke/setup-env.ts --env ${environment} --repo ${discovered.repoName}\n` +
        `  Or via make: make smoke-clone env=${environment} repo=${discovered.repoName}`,
    );
  }
  return cloneDir;
}

export function findManifest(repoName: string): DiscoveredRepo | null {
  const all = discoverRepos();
  return (
    all.find(
      (r) => r.repoName === repoName || path.basename(r.repoPath) === repoName,
    ) ?? null
  );
}


export interface ResolvedSmokeService extends SmokeServiceConfig {
  testDir: string;
}

export interface ResolvedPerformanceService extends PerformanceServiceConfig {
  testDir: string;
}

export function resolveService(
  discovered: DiscoveredRepo,
  serviceName: string,
): ResolvedSmokeService | null {
  const svc = discovered.manifest.smoke?.[serviceName];
  if (!svc) return null;
  return {
    ...svc,
    testDir: path.resolve(discovered.repoPath, svc.testDir),
  };
}

export function resolvePerformanceService(
  discovered: DiscoveredRepo,
  moduleName: string,
): ResolvedPerformanceService | null {
  const perf = discovered.manifest.performance?.[moduleName];
  if (!perf) return null;
  return {
    ...perf,
    testDir: path.resolve(discovered.repoPath, perf.testDir),
  };
}
