import { deriveGraph } from "../../shared/environment-manager/derivation/derive-graph.js";
import { orderForDown } from "../../shared/environment-manager/derivation/derived-up.js";
import { cachedReadStale } from "../../shared/read-cache.js";

const GRAPH_ORDER_MAX_AGE_MS = 30_000;

export function graphOrder(workspace: string | undefined): string[] {
  return cachedReadStale(
    `graph-order:${workspace ?? ""}`,
    GRAPH_ORDER_MAX_AGE_MS,
    () => orderForDown(deriveGraph({ scope: "all", workspace })),
  );
}
