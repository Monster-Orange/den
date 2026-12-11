import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { edgeDomains } from "../../edge/render.js";
import type { EdgeConfig } from "../../edge/types.js";
import { getStateDir } from "../../shared/paths.js";
import { hostsIn } from "./edge-names.js";

export interface SharedDen {
  id: string;
  name: string;
}

export function sharedDen(name: string): SharedDen {
  const id = createHash("sha256").update(getStateDir()).digest("hex");
  return { id: id.slice(0, 8), name };
}

export function sharedRoutesFile(
  edge: Pick<EdgeConfig, "stateDir">,
  den: SharedDen,
  project: string,
): string {
  return path.join(edge.stateDir, "dynamic", `stack-${den.id}.${project}.yml`);
}

export function sharedStackDirName(den: SharedDen, project: string): string {
  return `${den.id}.${project}`;
}

export function ownerHeader(den: SharedDen): string {
  return `# Owner: ${den.name} (${den.id})\n`;
}

const OWNER = /^# Owner: (.+) \(([0-9a-f]+)\)\s*$/m;

export function routesFileOwner(text: string): SharedDen | null {
  const m = OWNER.exec(text);
  return m ? { name: m[1], id: m[2] } : null;
}
const STACK_ROUTES = /^stack-.*\.ya?ml$/;

export function assertRoutesFree(o: {
  edge: EdgeConfig;
  stack: string;
  routes: string[];
  self: SharedDen | null;
}): void {
  if (!o.routes.length) return;
  const zones = edgeDomains(o.edge).map((d) => `${o.stack}.${d}`.toLowerCase());
  const dir = path.join(o.edge.stateDir, "dynamic");
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter((f) => STACK_ROUTES.test(f));
  } catch {
    return;
  }
  const mine = o.self ? `stack-${o.self.id}.` : null;
  for (const file of files.sort()) {
    if (mine && file.startsWith(mine)) continue;
    let text: string;
    try {
      text = fs.readFileSync(path.join(dir, file), "utf-8");
    } catch {
      continue;
    }
    const owner = OWNER.exec(text);
    if (!owner && o.self === null) continue;
    const taken = hostsIn(text).find((h) =>
      zones.some((z) => h.endsWith(`.${z}`)),
    );
    if (!taken) continue;
    const who = owner
      ? `the Den "${owner[1]}" (id ${owner[2]}, ${file})`
      : `the Den that runs this edge (${file})`;
    throw new Error(
      `stack ${o.stack}: ${taken} is already routed by ${who}, and a stack name ` +
        `belongs to one Den on a shared edge. Not taking it: stop that stack ` +
        `there first, or give this one another name.`,
    );
  }
}
