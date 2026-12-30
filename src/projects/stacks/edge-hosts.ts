import { edgeDomains, routeHost } from "../../edge/render.js";
import { routedHosts } from "./edge-names.js";
import type { EdgeConfig } from "../../edge/types.js";
import type { StackConfig } from "./types.js";

interface HostContext {
  edge: EdgeConfig;
  stacks: Record<string, StackConfig>;
}

export function edgeHostNames(contexts: HostContext[]): string[] {
  const edge = contexts[0].edge;
  const hosts = new Set(routedHosts(edge.stateDir));
  for (const ctx of contexts) {
    if (ctx.edge.stateDir !== edge.stateDir) continue;
    for (const s of Object.values(ctx.stacks))
      for (const route of Object.keys(s.routes))
        for (const d of edgeDomains(ctx.edge))
          hosts.add(routeHost(`${route}.${s.name}`, d).toLowerCase());
  }
  return [...hosts].sort();
}
