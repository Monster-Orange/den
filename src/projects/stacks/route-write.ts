import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { syncEdgeRoutes } from "../../edge/live-sync.js";
import {
  beginRouteWatch,
  settleWatches,
  type RouteWatch,
} from "../../edge/provider-check.js";
import {
  clearRejected,
  setAsideBeforeWrite,
} from "../../edge/rejected-routes.js";
import { edgeNames } from "../../edge/render.js";
import type { EdgeConfig } from "../../edge/types.js";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { routeHeader } from "./claims.js";
import {
  assertStackRoutes,
  projectName,
  renderStackRoutes,
  routedNetworks,
} from "./render.js";
import { stackCertificate } from "./stack-cert.js";
import type { ResolvedProject, StackConfig } from "./types.js";

interface RouteContext {
  edge: EdgeConfig;
  workspace: string;
}

export function stackRoutesFile(edge: EdgeConfig, project: string): string {
  return path.join(edge.stateDir, "dynamic", `stack-${project}.yml`);
}

export function assertRoutesFree(
  ctx: RouteContext,
  s: StackConfig,
  resolved: ResolvedProject,
  takeover: { olds: { files: string[] }[] },
): void {
  if (!Object.keys(s.routes).length) return;
  const file = stackRoutesFile(ctx.edge, projectName(s.name, ctx.workspace));
  assertStackRoutes(s.name, renderStackRoutes(ctx.edge, s, resolved), {
    dir: path.dirname(file),
    file: path.basename(file),
    skip: new Set(
      takeover.olds.flatMap((o) => o.files.map((f) => path.basename(f))),
    ),
  });
}

export function writeStackRoutes(
  ctx: RouteContext,
  s: StackConfig,
  resolved: ResolvedProject,
  batch?: RouteWatch[],
): void {
  const file = stackRoutesFile(ctx.edge, projectName(s.name, ctx.workspace));
  if (!Object.keys(s.routes).length) {
    fs.rmSync(file, { force: true });
    clearRejected(ctx.edge.stateDir, path.basename(file));
    if (!batch) syncEdgeRoutes(ctx.edge);
    return;
  }
  const project = projectName(s.name, ctx.workspace);
  setAsideBeforeWrite(ctx.edge.stateDir, s.name, path.basename(file));
  const rendered = renderStackRoutes(ctx.edge, s, resolved);
  assertStackRoutes(s.name, rendered, {
    dir: path.dirname(file),
    file: path.basename(file),
  });
  const cert = stackCertificate(ctx.edge, s.name, project);
  const container = edgeNames(ctx.edge.org).container;
  const watch = beginRouteWatch(
    ctx.edge,
    container,
    path.basename(file),
    `${Object.keys(s.routes).sort()[0]}.${s.name}`,
  );
  writeFileAtomic(
    file,
    (ctx.edge.managed === false
      ? routeHeader(s.name, routedNetworks(s, resolved))
      : "") +
      rendered +
      (cert ? yaml.stringify({ tls: { certificates: [cert] } }) : ""),
  );
  if (batch) batch.push(watch);
  else {
    syncEdgeRoutes(ctx.edge);
    const [rejected] = settleWatches([watch]);
    if (rejected) throw rejected;
  }
}
