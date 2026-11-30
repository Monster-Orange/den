
import * as path from "path";
import { readCatalog } from "../catalog.js";
import { getReposRoot, readDenConfig } from "../../../shared/den-config.js";
import type { GraphConfig } from "../../../shared/den-config.js";
import type {
  ResolvedService,
  ServiceCatalog,
  WorkspaceConfig,
} from "../../../shared/types/index.js";
import {
  getActiveWorkspace,
  getWorkspaceByName,
  resolveServiceSource,
} from "../workspaces.js";
import { buildAliasResolver, type AliasResolver } from "./alias.js";
import {
  emptyCache,
  readGraphCache,
  repoFingerprint,
  writeGraphCache,
} from "./cache.js";
import { deriveComposeEdges } from "./rules-compose.js";
import { deriveEventEdges } from "./rules-events.js";
import { deriveHttpEdges } from "./rules-http.js";
import { deriveInfraEdges } from "./rules-infra.js";
import { deriveReadinessEdges } from "./rules-readiness.js";
import { hasRepoMarker, scanRepo } from "./scan.js";
import type { DerivedEdge, DerivedGraph } from "./types.js";

import { product } from "../../../shared/product.js";
export interface DeriveOptions {
  scope: "all" | "closure";
  seed?: string;
  refresh?: boolean;
  workspace?: string;
}

type EdgeOverride = Record<string, "hard" | "soft" | "ignore">;

interface DeriveContext {
  alias: AliasResolver;
  edgesOverride: EdgeOverride;
  catalog: ServiceCatalog;
  workspace: WorkspaceConfig | null;
  workspaceName: string;
  reposRoot: string;
}

export function buildContext(workspaceName?: string): DeriveContext {
  const config = readDenConfig();
  const graph: GraphConfig | undefined = config.graph;
  const active =
    (workspaceName ? getWorkspaceByName(workspaceName) : null) ??
    getActiveWorkspace();
  const catalog = readCatalog();
  return {
    alias: buildAliasResolver(graph, Object.keys(catalog)),
    edgesOverride: graph?.edges ?? {},
    catalog,
    workspace: active?.config ?? null,
    workspaceName: active?.name ?? "default",
    reposRoot: getReposRoot(),
  };
}

export interface RepoSource {
  managed: boolean;
  path: string;
  exists: boolean;
}

function configuredService(
  repoName: string,
  ctx: DeriveContext,
): ResolvedService | null {
  if (!ctx.workspace || !ctx.catalog[repoName]) return null;
  const direct = resolveServiceSource(
    repoName,
    ctx.workspaceName,
    ctx.workspace,
    ctx.catalog,
  );
  if (direct) return direct;
  const subAddr = Object.keys(ctx.workspace.services).find((a) =>
    a.startsWith(`${repoName}/`),
  );
  return subAddr
    ? resolveServiceSource(
        subAddr,
        ctx.workspaceName,
        ctx.workspace,
        ctx.catalog,
      )
    : null;
}

export function repoSource(
  repoName: string,
  ctx: DeriveContext = buildContext(),
): RepoSource | null {
  const svc = configuredService(repoName, ctx);
  if (svc?.repoPath) {
    return {
      managed: svc.mode === "managed",
      path: svc.repoPath,
      exists: hasRepoMarker(svc.repoPath),
    };
  }
  const sibling = path.join(ctx.reposRoot, repoName);
  return hasRepoMarker(sibling)
    ? { managed: false, path: sibling, exists: true }
    : null;
}

export function resolveRepoPath(
  repoName: string,
  ctx: DeriveContext = buildContext(),
): string | null {
  const svc = configuredService(repoName, ctx);
  if (svc?.repoPath && hasRepoMarker(svc.repoPath)) return svc.repoPath;
  const sibling = path.join(ctx.reposRoot, repoName);
  return hasRepoMarker(sibling) ? sibling : null;
}

function deriveRepoEdges(
  repoName: string,
  repoPath: string,
  ctx: DeriveContext,
  cache: ReturnType<typeof readGraphCache>,
  refresh: boolean,
): DerivedEdge[] {
  const fingerprint = repoFingerprint(repoPath);
  const key = `${repoName}@${repoPath}`;
  const cached = cache.repos[key];
  if (!refresh && cached && cached.fingerprint === fingerprint) {
    return cached.edges;
  }
  const repo = scanRepo(repoName, repoPath);
  const edges = [
    ...deriveInfraEdges(repo, ctx.alias),
    ...deriveHttpEdges(repo, ctx.alias),
    ...deriveReadinessEdges(repo, ctx.alias),
    ...deriveEventEdges(repo, ctx.alias),
    ...deriveComposeEdges(repo, ctx.alias),
  ];
  cache.repos[key] = { fingerprint, edges };
  return edges;
}

const KIND_ORDER: Record<DerivedEdge["kind"], number> = {
  infra: 0,
  http: 1,
  jwks: 2,
  event: 3,
};
const CONF_RANK: Record<DerivedEdge["confidence"], number> = {
  high: 3,
  medium: 2,
  low: 1,
};
const BLOCKING_RANK: Record<DerivedEdge["blocking"], number> = {
  hard: 2,
  soft: 1,
};

function dedupe(edges: DerivedEdge[]): DerivedEdge[] {
  const best = new Map<string, DerivedEdge>();
  for (const e of edges) {
    const key = `${e.from}->${e.to}:${e.kind}`;
    const prev = best.get(key);
    if (
      !prev ||
      BLOCKING_RANK[e.blocking] > BLOCKING_RANK[prev.blocking] ||
      (e.blocking === prev.blocking &&
        CONF_RANK[e.confidence] > CONF_RANK[prev.confidence])
    ) {
      best.set(key, e);
    }
  }
  const jwksPairs = new Set<string>();
  for (const e of best.values())
    if (e.kind === "jwks") jwksPairs.add(`${e.from}->${e.to}`);
  return [...best.values()]
    .filter((e) => !(e.kind === "http" && jwksPairs.has(`${e.from}->${e.to}`)))
    .sort(
      (a, b) =>
        a.from.localeCompare(b.from) ||
        a.to.localeCompare(b.to) ||
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind],
    );
}

function applyOverrideTo(
  edge: DerivedEdge,
  override: EdgeOverride,
): DerivedEdge {
  const o = override[`${edge.from}->${edge.to}`];
  if (!o) return edge;
  if (o === "ignore") return { ...edge, ordering: false };
  if (edge.kind === "event") return edge;
  return { ...edge, blocking: o };
}

export interface AssembleOptions {
  scope: "all" | "closure";
  seed?: string;
  knownRepos: Set<string>;
  edgesOverride: EdgeOverride;
  deriveEdges: (repoName: string) => DerivedEdge[];
  repoExists: (repoName: string) => boolean;
  isConfigured?: (repoName: string) => boolean;
  eventSinks?: Set<string>;
}

function reclassifyEventSink(
  edge: DerivedEdge,
  eventSinks: Set<string>,
): DerivedEdge {
  if (edge.kind === "event" || !eventSinks.has(edge.to)) return edge;
  return {
    ...edge,
    kind: "event",
    blocking: "soft",
    signal: "event:sdk-publish",
  };
}

function overrideEdgesFor(
  repoName: string,
  existing: DerivedEdge[],
  override: EdgeOverride,
  knownRepos: Set<string>,
): DerivedEdge[] {
  const out: DerivedEdge[] = [];
  const prefix = `${repoName}->`;
  for (const [key, blocking] of Object.entries(override)) {
    if (blocking === "ignore") continue;
    if (!key.startsWith(prefix)) continue;
    const to = key.slice(prefix.length);
    if (to === repoName || !knownRepos.has(to)) continue;
    const already = existing.some(
      (e) => e.from === repoName && e.to === to && e.kind !== "event",
    );
    if (already) continue;
    out.push({
      from: repoName,
      to,
      kind: "http",
      blocking,
      signal: "override:config",
      evidence: `${product().configFile} graph.edges`,
      confidence: "high",
    });
  }
  return out;
}

export function assembleGraph(opts: AssembleOptions): DerivedGraph {
  const derived = new Map<string, DerivedEdge[]>();
  const derive = (repoName: string): DerivedEdge[] => {
    let edges = derived.get(repoName);
    if (edges) return edges;
    const base = opts.repoExists(repoName) ? opts.deriveEdges(repoName) : [];
    edges = [
      ...base,
      ...overrideEdgesFor(repoName, base, opts.edgesOverride, opts.knownRepos),
    ];
    derived.set(repoName, edges);
    return edges;
  };

  let nodes: Set<string>;
  if (opts.scope === "closure") {
    if (!opts.seed)
      throw new Error("assembleGraph: scope 'closure' requires a seed");
    nodes = new Set([opts.seed]);
    const queue = [opts.seed];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const e of derive(current)) {
        if (e.from !== current || e.kind === "event") continue;
        if (!nodes.has(e.to)) {
          nodes.add(e.to);
          queue.push(e.to);
        }
      }
    }
  } else {
    nodes = new Set(
      [...opts.knownRepos].filter(
        (repo) => opts.repoExists(repo) || (opts.isConfigured?.(repo) ?? false),
      ),
    );
    for (const repo of nodes) derive(repo);
  }

  const eventSinks = opts.eventSinks ?? new Set<string>();
  const all: DerivedEdge[] = [];
  for (const edges of derived.values()) {
    for (const e of edges) {
      if (nodes.has(e.from) && nodes.has(e.to)) {
        const o = opts.edgesOverride[`${e.from}->${e.to}`];
        const withOverride = applyOverrideTo(e, opts.edgesOverride);
        all.push(
          o === "hard" || o === "soft"
            ? withOverride
            : reclassifyEventSink(withOverride, eventSinks),
        );
      }
    }
  }
  return { nodes: [...nodes].sort(), edges: dedupe(all) };
}

export function deriveGraph(opts: DeriveOptions): DerivedGraph {
  const ctx = buildContext(opts.workspace);
  const cache = opts.refresh ? emptyCache() : readGraphCache();
  const refresh = opts.refresh ?? false;

  const graph = assembleGraph({
    scope: opts.scope,
    seed: opts.seed,
    knownRepos: ctx.alias.knownRepos,
    edgesOverride: ctx.edgesOverride,
    eventSinks: ctx.alias.eventSinks,
    repoExists: (repo) => resolveRepoPath(repo, ctx) !== null,
    isConfigured: (repo) => configuredService(repo, ctx) !== null,
    deriveEdges: (repo) => {
      const repoPath = resolveRepoPath(repo, ctx);
      return repoPath
        ? deriveRepoEdges(repo, repoPath, ctx, cache, refresh)
        : [];
    },
  });

  writeGraphCache(cache);
  return graph;
}
