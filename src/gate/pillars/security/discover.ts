
import { discoverRepos } from "../smoke/discover.js";
import { effectiveLocalCommands } from "../../../projects/stacks/manifest-commands.js";
import type { WorkspaceService } from "../../../projects/manifest/workspace-manifests.js";
import {
  servicePlacement,
  type Placement,
} from "../../../projects/manifest/placement.js";
import type {
  DiscoveredRepo,
  SecurityServiceConfig,
} from "../../../shared/types/index.js";

export interface DiscoveredSecurityTarget {
  repoName: string;
  repoPath: string;
  serviceName: string;
  config: SecurityServiceConfig;
  auto?: true;
  placement?: Placement;
}

export function securityTargetId(
  target: Pick<DiscoveredSecurityTarget, "repoName" | "serviceName">,
): string {
  return `${target.repoName}/${target.serviceName}`;
}

export function discoverSecurityTargets(
  repos: DiscoveredRepo[] = discoverRepos(),
): DiscoveredSecurityTarget[] {
  const results: DiscoveredSecurityTarget[] = [];

  const sortedRepos = [...repos].sort((a, b) =>
    a.repoName.localeCompare(b.repoName),
  );

  for (const repo of sortedRepos) {
    const entries = Object.entries(repo.manifest.security ?? {}).sort(
      ([a], [b]) => a.localeCompare(b),
    );
    for (const [serviceName, config] of entries) {
      results.push({
        repoName: repo.repoName,
        repoPath: repo.repoPath,
        serviceName,
        config,
        placement: servicePlacement(repo.manifest, serviceName, "local"),
      });
    }
  }

  return results;
}

export function autoSecurityTargets(
  services: WorkspaceService[],
  declared: DiscoveredSecurityTarget[],
): DiscoveredSecurityTarget[] {
  const taken = new Set(declared.map(securityTargetId));
  const out: DiscoveredSecurityTarget[] = [];
  for (const s of services) {
    const id = securityTargetId({ repoName: s.repo, serviceName: s.service });
    if (taken.has(id) || s.config?.security?.skip) continue;
    if (servicePlacement(s.manifest, s.service, "local").runs !== "local")
      continue;
    const runsLocally =
      Object.keys(effectiveLocalCommands(s.manifest, s.service, s.repo, "auto"))
        .length > 0;
    if (!runsLocally) continue;
    const hosts: SecurityServiceConfig["hosts"] = {};
    for (const [env, h] of Object.entries(s.config?.health ?? {})) {
      if (!h || !("url" in h) || !/^https?:\/\//.test(h.url)) continue;
      hosts[env as keyof typeof hosts] = [new URL(h.url).origin + "/"];
    }
    if (Object.keys(hosts).length === 0) continue;
    taken.add(id);
    out.push({
      repoName: s.repo,
      repoPath: s.repoPath,
      serviceName: s.service,
      config: { hosts },
      auto: true,
    });
  }
  return out;
}
