import { edgeDomains, routeHost } from "../../edge/render.js";
import type { Route } from "../../edge/server-client.js";
import type { EdgeConfig } from "../../edge/types.js";
import { containerName, NAME_RE, parseTarget, projectName } from "./render.js";
import type { ResolvedProject, StackConfig } from "./types.js";

function serviceNetwork(resolved: ResolvedProject, service: string): string {
  const def = resolved.services[service];
  if (!def)
    throw new Error(`stack: route target service "${service}" not in compose`);
  const first = Object.keys(def.networks ?? { default: null })[0];
  return resolved.networks?.[first]?.name ?? `${resolved.name}_${first}`;
}

export function stackApiRoutes(
  edge: EdgeConfig,
  stack: StackConfig,
  resolved: ResolvedProject,
): Route[] {
  const routes: Route[] = [];
  for (const [route, target] of Object.entries(stack.routes).sort()) {
    if (!NAME_RE.test(route))
      throw new Error(
        `route "${route}" must be lowercase letters, digits and dashes`,
      );
    const { service, port } = parseTarget(target);
    const to = {
      container: containerName(resolved.name, service),
      port,
      network: serviceNetwork(resolved, service),
    };
    for (const domain of edgeDomains(edge))
      routes.push({
        host: routeHost(`${route}.${stack.name}`, domain).toLowerCase(),
        to,
      });
  }
  return routes;
}

export const stackRouteSet = (stack: string, workspace: string): string =>
  projectName(stack, workspace);
