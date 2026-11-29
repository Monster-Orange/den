
import type { DerivedEdge, DerivedGraph } from "./types.js";

function isHardOrderingEdge(e: DerivedEdge): boolean {
  return e.kind !== "event" && e.blocking === "hard";
}

export function hardDepsOf(graph: DerivedGraph, repo: string): string[] {
  return graph.edges
    .filter((e) => e.from === repo && isHardOrderingEdge(e))
    .map((e) => e.to);
}

export interface OrderOptions {
  seed?: string;
  include?: boolean;
}

function outDegrees(graph: DerivedGraph): Map<string, number> {
  const deg = new Map<string, number>(graph.nodes.map((n) => [n, 0]));
  const seen = new Set<string>();
  for (const e of graph.edges) {
    if (e.from === e.to) continue;
    const k = `${e.from}->${e.to}`;
    if (seen.has(k)) continue;
    seen.add(k);
    deg.set(e.from, (deg.get(e.from) ?? 0) + 1);
  }
  return deg;
}

interface Constraint {
  before: string;
  after: string;
  hard: boolean;
  srcDeg: number;
}

export function orderForUp(
  graph: DerivedGraph,
  opts: OrderOptions = {},
): string[] {
  const nodes = graph.nodes;
  const deg = outDegrees(graph);

  const eventOut = new Map<string, string[]>();
  for (const e of graph.edges)
    if (e.kind === "event")
      (eventOut.get(e.from) ?? eventOut.set(e.from, []).get(e.from)!).push(
        e.to,
      );
  const eventReaches = (a: string, b: string): boolean => {
    const stack = [...(eventOut.get(a) ?? [])];
    const visited = new Set(stack);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur === b) return true;
      for (const n of eventOut.get(cur) ?? [])
        if (!visited.has(n)) {
          visited.add(n);
          stack.push(n);
        }
    }
    return false;
  };

  const seen = new Set<string>();
  const constraints: Constraint[] = [];
  for (const e of graph.edges) {
    if (e.from === e.to) continue;
    if (e.kind === "jwks" || e.ordering === false) continue;
    if (e.kind !== "event" && eventReaches(e.to, e.from)) continue;
    const key = `${e.to}<${e.from}`;
    if (seen.has(key)) continue;
    seen.add(key);
    constraints.push({
      before: e.to,
      after: e.from,
      hard: isHardOrderingEdge(e),
      srcDeg: deg.get(e.from) ?? 0,
    });
  }

  constraints.sort(
    (a, b) =>
      Number(b.hard) - Number(a.hard) ||
      b.srcDeg - a.srcDeg ||
      a.after.localeCompare(b.after) ||
      a.before.localeCompare(b.before),
  );

  const adj = new Map<string, Set<string>>(nodes.map((n) => [n, new Set()]));
  const reaches = (src: string, dst: string): boolean => {
    const stack = [src];
    const visited = new Set([src]);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur === dst) return true;
      for (const n of adj.get(cur) ?? [])
        if (!visited.has(n)) {
          visited.add(n);
          stack.push(n);
        }
    }
    return false;
  };
  for (const c of constraints) {
    if (c.before === c.after || !adj.has(c.before) || !adj.has(c.after))
      continue;
    if (reaches(c.after, c.before)) continue;
    adj.get(c.before)!.add(c.after);
  }

  const indeg = new Map<string, number>(nodes.map((n) => [n, 0]));
  for (const [, outs] of adj)
    for (const t of outs) indeg.set(t, (indeg.get(t) ?? 0) + 1);

  const layer = new Map<string, number>(nodes.map((n) => [n, 0]));
  {
    let changed = true;
    let guard = 0;
    while (changed && guard++ <= nodes.length + 1) {
      changed = false;
      for (const [dep, outs] of adj) {
        for (const t of outs) {
          const need = (layer.get(dep) ?? 0) + 1;
          if ((layer.get(t) ?? 0) < need) {
            layer.set(t, need);
            changed = true;
          }
        }
      }
    }
  }
  const byLayerThenName = (a: string, b: string): number =>
    (layer.get(a) ?? 0) - (layer.get(b) ?? 0) || a.localeCompare(b);

  const ready = nodes
    .filter((n) => (indeg.get(n) ?? 0) === 0)
    .sort(byLayerThenName);
  const order: string[] = [];
  while (ready.length > 0) {
    const n = ready.shift()!;
    order.push(n);
    for (const m of [...(adj.get(n) ?? [])].sort()) {
      indeg.set(m, (indeg.get(m) ?? 0) - 1);
      if (indeg.get(m) === 0) {
        ready.push(m);
        ready.sort(byLayerThenName);
      }
    }
  }
  for (const n of nodes) if (!order.includes(n)) order.push(n);

  return opts.seed && !opts.include
    ? order.filter((n) => n !== opts.seed)
    : order;
}

export function orderForDown(graph: DerivedGraph): string[] {
  return orderForUp(graph, { include: true }).reverse();
}

export function startClosure(graph: DerivedGraph, seed: string): Set<string> {
  const rank = new Map(orderForUp(graph).map((repo, i) => [repo, i]));
  const seedRank = rank.get(seed);
  const seen = new Set([seed]);
  if (seedRank === undefined) return seen;

  const outgoing = new Map<string, DerivedEdge[]>();
  for (const e of graph.edges) {
    (outgoing.get(e.from) ?? outgoing.set(e.from, []).get(e.from)!).push(e);
  }

  const queue = [seed];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const e of outgoing.get(cur) ?? []) {
      if (e.kind === "jwks" || e.ordering === false) continue;
      const toRank = rank.get(e.to);
      if (toRank === undefined || toRank >= seedRank) continue;
      if (!seen.has(e.to)) {
        seen.add(e.to);
        queue.push(e.to);
      }
    }
  }
  return seen;
}

export function deriveStartTargets(
  full: DerivedGraph,
  seed: string,
  include = true,
): { graph: DerivedGraph; order: string[] } {
  const graph = restrictGraph(full, startClosure(full, seed));
  return { graph, order: orderForUp(graph, { seed, include }) };
}

export function filterClosureForStart(
  order: string[],
  seed: string,
  noAutostart: ReadonlySet<string>,
): { start: string[]; skippedOff: string[] } {
  const start: string[] = [];
  const skippedOff: string[] = [];
  for (const repo of order) {
    if (repo === seed || !noAutostart.has(repo)) start.push(repo);
    else skippedOff.push(repo);
  }
  return { start, skippedOff };
}

export function restrictGraph(
  graph: DerivedGraph,
  keep: Set<string>,
): DerivedGraph {
  return {
    nodes: graph.nodes.filter((n) => keep.has(n)),
    edges: graph.edges.filter((e) => keep.has(e.from) && keep.has(e.to)),
  };
}
