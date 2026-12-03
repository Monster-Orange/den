import * as fs from "fs";
import * as path from "path";
import {
  getGitHubCoords,
  getGitRemoteOrigin,
} from "../../gate/smoke/git-remote.js";
import type {
  ResolvedService,
  ServiceCatalog,
  WorkspaceConfig,
  WorkspaceServiceEntry,
} from "../../shared/types/index.js";

function isRepoCheckout(
  dir: string,
  repoName: string,
  catalog: ServiceCatalog,
): boolean {
  if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return false;
  const entry = catalog[repoName];
  if (entry?.gh) {
    const c = getGitHubCoords(dir);
    return (
      !!c && `${c.owner}/${c.repo}`.toLowerCase() === entry.gh.toLowerCase()
    );
  }
  if (entry?.remote) return getGitRemoteOrigin(dir) === entry.remote;
  return false;
}

export function localCheckout(
  repoName: string,
  entry: WorkspaceServiceEntry | undefined,
  catalog: ServiceCatalog,
  reposRoot: string,
): string | undefined {
  if (entry?.mode !== "managed") return undefined;
  const dir = path.join(reposRoot, repoName);
  return isRepoCheckout(dir, repoName, catalog) ? dir : undefined;
}

export function managedLocalCheckouts(
  cfg: WorkspaceConfig,
  catalog: ServiceCatalog,
  reposRoot: string,
): string[] {
  const out = new Set<string>();
  for (const [address, entry] of Object.entries(cfg.services ?? {})) {
    const dir = localCheckout(address.split("/")[0], entry, catalog, reposRoot);
    if (dir) out.add(dir);
  }
  return [...out];
}

export function agentServiceFolders(
  services: ResolvedService[],
  cfg: WorkspaceConfig,
  catalog: ServiceCatalog,
  reposRoot: string,
): { address: string; path: string }[] {
  return services.map((s) => {
    const entry = cfg.services[s.address] ?? cfg.services[s.repoName];
    const local = localCheckout(s.repoName, entry, catalog, reposRoot);
    return { address: s.address, path: local ?? s.repoPath };
  });
}
