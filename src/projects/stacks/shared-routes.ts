import { edgeDomains, routeHost } from "../../edge/render.js";
import type { StackServer } from "../../edge/server-routes.js";
import { product } from "../../shared/product.js";
import type { EdgeConfig } from "../../edge/types.js";
import { thisDen } from "./claims.js";
import { projectName } from "./render.js";
import { StackTakeoverError } from "./takeover.js";
import type { StackConfig } from "./types.js";

export async function assertSharedRoutesFree(
  ctx: {
    edge: EdgeConfig;
    workspace: string;
    stacks: Record<string, StackConfig>;
    server?: StackServer;
  },
  names: string[],
): Promise<void> {
  if (!ctx.server) return;
  const routed = names
    .map((n) => ctx.stacks[n])
    .filter((s) => Object.keys(s.routes).length);
  if (!routed.length) return;
  let held: Awaited<ReturnType<StackServer["holders"]>>;
  try {
    held = await ctx.server.holders();
  } catch (e) {
    throw new StackTakeoverError(
      "stack_takeover.route_unknown",
      routed[0].name,
      `the shared edge can't say who holds its routes: ${(e as Error).message}`,
    );
  }
  const self = thisDen().id;
  for (const s of routed) {
    const project = projectName(s.name, ctx.workspace);
    const hosts = new Set(
      Object.keys(s.routes).flatMap((route) =>
        edgeDomains(ctx.edge).map((domain) =>
          routeHost(`${route}.${s.name}`, domain).toLowerCase(),
        ),
      ),
    );
    const other = held.find(
      (r) => hosts.has(r.host) && (r.owner !== self || r.set !== project),
    );
    if (!other) continue;
    const old =
      other.owner === self && other.set?.startsWith(`${s.name}-`)
        ? other.set.slice(s.name.length + 1)
        : undefined;
    throw new StackTakeoverError(
      "stack_takeover.route_held",
      s.name,
      old
        ? `${other.host} is held by project ${old}. Stop it first: \`${product().cli} stack down ${s.name} -w ${old}\``
        : `${other.host} is held by another Den on the shared edge`,
      { host: other.host, ...(old ? { namespace: old } : {}) },
    );
  }
}
