
import { readManifest } from "../../shared/manifest/read-manifest.js";
import { depService, normalizeDep } from "../../shared/manifest/deps.js";
import type { ServiceCatalog, WorkspaceConfig } from "../../shared/types/index.js";
import {
  parseAddress,
  resolveServiceSource,
  resolveDepAddress,
} from "./workspaces.js";

function readDepsForAddress(
  address: string,
  catalog: ServiceCatalog,
  workspace: WorkspaceConfig,
  workspaceName: string,
): string[] {
  const resolved = resolveServiceSource(
    address,
    workspaceName,
    workspace,
    catalog,
  );
  if (!resolved) return [];
  const { subsystem } = parseAddress(address, catalog);
  const manifest = readManifest(resolved.repoPath);
  const rawDeps = manifest?.services?.[subsystem]?.depends_on ?? [];
  return rawDeps.map((dep) =>
    resolveDepAddress(depService(dep), catalog, workspace, workspaceName),
  );
}

export function getWaitDeps(
  address: string,
  catalog: ServiceCatalog,
  workspace: WorkspaceConfig,
  workspaceName: string,
): string[] {
  const resolved = resolveServiceSource(
    address,
    workspaceName,
    workspace,
    catalog,
  );
  if (!resolved) return [];
  const { subsystem } = parseAddress(address, catalog);
  const manifest = readManifest(resolved.repoPath);
  const rawDeps = manifest?.services?.[subsystem]?.depends_on ?? [];
  return rawDeps
    .map(normalizeDep)
    .filter((d) => d.wait)
    .map((d) =>
      resolveDepAddress(d.service, catalog, workspace, workspaceName),
    );
}

export async function expandSameRepoWaitDeps(
  ordered: string[],
  deps: {
    repoOf: (addr: string) => string;
    waitDepsOf: (addr: string) => string[];
    isFailing: (addr: string) => Promise<boolean>;
    identityOf?: (addr: string) => string;
  },
): Promise<{ ordered: string[]; added: string[] }> {
  const idOf = deps.identityOf ?? ((addr: string) => addr);
  const expanded: string[] = [];
  const queued = new Set<string>();
  const explicitAddr = new Map<string, string>();
  for (const addr of ordered) {
    const id = idOf(addr);
    if (!explicitAddr.has(id)) explicitAddr.set(id, addr);
  }

  const addWithDeps = async (
    addr: string,
    stack: Set<string>,
  ): Promise<void> => {
    const id = idOf(addr);
    if (queued.has(id) || stack.has(id)) return;
    stack.add(id);
    const repoName = deps.repoOf(addr);

    const candidates = deps
      .waitDepsOf(addr)
      .filter(
        (d) =>
          !queued.has(idOf(d)) &&
          !stack.has(idOf(d)) &&
          deps.repoOf(d) === repoName,
      );

    const unlisted = candidates.filter((d) => !explicitAddr.has(idOf(d)));
    const failing = new Set(
      (
        await Promise.all(
          unlisted.map(async (d) => ((await deps.isFailing(d)) ? d : null)),
        )
      ).filter((d): d is string => d !== null),
    );
    for (const depAddr of candidates) {
      if (explicitAddr.has(idOf(depAddr)) || failing.has(depAddr)) {
        await addWithDeps(depAddr, stack);
      }
    }

    stack.delete(id);
    queued.add(id);
    expanded.push(explicitAddr.get(id) ?? addr);
  };

  for (const addr of ordered) await addWithDeps(addr, new Set());
  return {
    ordered: expanded,
    added: expanded.filter((a) => !explicitAddr.has(idOf(a))),
  };
}

export function buildDependencyGraph(
  seedAddresses: string[],
  catalog: ServiceCatalog,
  workspace: WorkspaceConfig,
  workspaceName: string,
): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  const queue = [...seedAddresses];

  while (queue.length > 0) {
    const addr = queue.pop()!;
    if (graph.has(addr)) continue;

    const deps = readDepsForAddress(
      addr,
      catalog,
      workspace,
      workspaceName,
    ).filter((d) => {
      const { repoName } = parseAddress(d, catalog);
      if (!catalog[repoName]) return false;
      return !!(workspace.services[d] ?? workspace.services[repoName]);
    });

    graph.set(addr, deps);

    for (const dep of deps) {
      if (!graph.has(dep)) queue.push(dep);
    }
  }

  return graph;
}

export function topoSort(graph: Map<string, string[]>): string[] {
  const reversedInDegree = new Map<string, number>();
  const reversedEdges = new Map<string, string[]>();
  for (const addr of graph.keys()) {
    reversedInDegree.set(addr, 0);
    reversedEdges.set(addr, []);
  }
  for (const [addr, deps] of graph.entries()) {
    reversedInDegree.set(addr, deps.length);
    for (const dep of deps) {
      reversedEdges.get(dep)!.push(addr);
    }
  }

  const ready: string[] = [];
  for (const [addr, deg] of reversedInDegree.entries()) {
    if (deg === 0) ready.push(addr);
  }

  const order: string[] = [];
  while (ready.length > 0) {
    const node = ready.shift()!;
    order.push(node);
    for (const dependent of reversedEdges.get(node) ?? []) {
      const newDeg = (reversedInDegree.get(dependent) ?? 1) - 1;
      reversedInDegree.set(dependent, newDeg);
      if (newDeg === 0) ready.push(dependent);
    }
  }

  if (order.length !== graph.size) {
    const cycle = [...graph.keys()].filter((a) => !order.includes(a));
    throw new Error(`Dependency cycle detected among: ${cycle.join(", ")}`);
  }

  return order;
}

export function resolveStartupOrder(
  addresses: string[],
  catalog: ServiceCatalog,
  workspace: WorkspaceConfig,
  workspaceName: string,
): string[] {
  const graph = buildDependencyGraph(
    addresses,
    catalog,
    workspace,
    workspaceName,
  );
  return topoSort(graph);
}
