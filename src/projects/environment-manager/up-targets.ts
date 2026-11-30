import { readManifest } from "../../shared/manifest/read-manifest.js";
import { depService } from "../../shared/manifest/deps.js";
import type { DerivedGraph } from "./derivation/types.js";
import {
  getWorkspaceServices,
  previewServiceCommand,
  resolveService,
} from "./service-runner.js";

export interface UpTargets {
  order: string[];
  skippedNoUp: string[];
  expanded: Map<string, string[]>;
  depsAs(deps: string[]): string[];
}

export const repoOfAddress = (address: string): string => address.split("/")[0];

export function resolveUpTargets(
  order: string[],
  workspace: string,
  opts: { targets: ReadonlySet<string>; graph?: DerivedGraph },
): UpTargets {
  const services = getWorkspaceServices(workspace);
  const expanded = new Map<string, string[]>();
  const skippedNoUp: string[] = [];
  const out: string[] = [];
  const runs = (address: string): boolean =>
    previewServiceCommand(address, "up", workspace).kind === "run";
  for (const repo of order) {
    const own = previewServiceCommand(repo, "up", workspace).kind;
    if (
      own === "run" ||
      own === "via-repo" ||
      !resolveService(repo, workspace)
    ) {
      out.push(repo);
      continue;
    }
    const withUp = services
      .filter((s) => s.repoName === repo && s.address !== repo)
      .map((s) => s.address)
      .filter(runs);
    if (withUp.length === 0) {
      skippedNoUp.push(repo);
      continue;
    }
    const wanted = opts.targets.has(repo)
      ? null
      : namedByDependents(repo, order, workspace, opts.graph);
    const start = wanted ? withUp.filter((a) => wanted.has(a)) : withUp;
    const pick = start.length ? start : withUp;
    expanded.set(repo, pick);
    out.push(...pick);
  }
  const skipped = new Set(skippedNoUp);
  return {
    order: out,
    skippedNoUp,
    expanded,
    depsAs: (deps) =>
      deps.flatMap((d) => (skipped.has(d) ? [] : (expanded.get(d) ?? [d]))),
  };
}

function namedByDependents(
  repo: string,
  order: string[],
  workspace: string,
  graph?: DerivedGraph,
): Set<string> | null {
  const named = new Set<string>();
  const dependents = new Set(
    (graph?.edges ?? [])
      .filter((e) => e.to === repo && e.from !== repo)
      .map((e) => e.from),
  );
  for (const dependent of order) {
    if (dependent === repo) continue;
    const resolved = resolveService(dependent, workspace);
    const manifest = resolved ? readManifest(resolved.repoPath) : null;
    let mine = 0;
    for (const s of Object.values(manifest?.services ?? {}))
      for (const dep of s?.depends_on ?? []) {
        const d = depService(dep);
        if (d === repo) return null;
        if (repoOfAddress(d) === repo) {
          named.add(d);
          mine++;
        }
      }
    if (dependents.has(dependent) && mine === 0) return null;
  }
  return named.size ? named : null;
}
