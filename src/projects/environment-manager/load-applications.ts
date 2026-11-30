import { readDenConfig } from "../../shared/den-config.js";
import { resolveApplications, type Application } from "../../shared/applications.js";
import { readManifest } from "../../shared/manifest/read-manifest.js";
import { contributesTo, repoKind } from "../../shared/repo-kind.js";
import type { RepoKind } from "../../shared/types/index.js";
import { deriveGraph } from "./derivation/derive-graph.js";
import type { DerivedGraph } from "./derivation/types.js";
import { getWorkspaceServices } from "./service-runner.js";
import { readOrg, type Org } from "../../shared/org.js";
import {
  rollupPlacement,
  servicePlacement,
  type Placement,
  type RollupPlacement,
} from "../../shared/manifest/placement.js";

export function loadApplications(workspace?: string): Application[] {
  const services = getWorkspaceServices(workspace);
  const repos = [...new Set(services.map((s) => s.repoName))];
  const manifestApplications: Record<string, string> = {};
  const kinds: Record<string, RepoKind> = {};
  const contributes: Record<string, string[]> = {};
  let graph: DerivedGraph | undefined;
  for (const s of services) {
    const a = readManifest(s.repoPath)?.application;
    if (a) manifestApplications[s.repoName] = a;
    const kind = repoKind(s.repoPath);
    if (kind !== "service") {
      graph ??= deriveGraph({
        scope: "all",
        ...(workspace ? { workspace } : {}),
      });
      kinds[s.repoName] = kind;
      contributes[s.repoName] = contributesTo(s.repoName, s.repoPath, graph);
    }
  }
  return resolveApplications({
    repos,
    config: readDenConfig().applications,
    manifestApplications,
    kinds,
    contributesTo: contributes,
  });
}

export interface ApplicationView extends Application {
  services: Record<string, string[]>;
  addresses: string[];
  absent: string[];
  placements: Record<string, Placement>;
  placement: RollupPlacement;
  summary: string;
}

export function loadApplicationTree(workspace?: string): {
  org?: Org;
  applications: ApplicationView[];
} {
  const byRepo = new Map<string, string[]>();
  const placed = new Map<
    string,
    Placement & { repo: string; service: string }
  >();
  for (const s of getWorkspaceServices(workspace)) {
    if (!byRepo.has(s.repoName)) byRepo.set(s.repoName, []);
    byRepo.get(s.repoName)!.push(s.address);
    placed.set(s.address, {
      repo: s.repoName,
      service: s.subsystem,
      ...servicePlacement(readManifest(s.repoPath), s.subsystem, "local"),
    });
  }
  const config = readDenConfig().applications ?? {};
  const org = readOrg();
  return {
    ...(org ? { org } : {}),
    applications: loadApplications(workspace).map((a) => {
      const services = Object.fromEntries(
        a.repos.map((r) => [r, byRepo.get(r) ?? []]),
      );
      const addresses = Object.values(services).flat();
      const rows = addresses.flatMap((addr) => placed.get(addr) ?? []);
      return {
        ...a,
        services,
        addresses,
        absent: (config[a.name]?.repos ?? []).filter((r) => !byRepo.has(r)),
        placements: Object.fromEntries(
          addresses.flatMap((addr) => {
            const p = placed.get(addr);
            return p ? [[addr, { runs: p.runs, target: p.target }]] : [];
          }),
        ),
        ...rollupPlacement(rows),
      };
    }),
  };
}
