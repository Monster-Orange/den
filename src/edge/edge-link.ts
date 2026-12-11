import type { EdgeOrigin } from "../projects/open-url.js";
import { readStackEdge } from "./config.js";
import { edgeHttps } from "./render.js";

export function stackEdgeLink(): {
  edgeDomain: string | null;
  edgeOrigin?: EdgeOrigin;
} {
  try {
    const edge = readStackEdge();
    return {
      edgeDomain: edge.domain,
      edgeOrigin: edgeHttps(edge)
        ? { https: true, port: edge.ports?.https ?? 443 }
        : { https: false, port: edge.ports?.http ?? 80 },
    };
  } catch {
    return { edgeDomain: null };
  }
}
