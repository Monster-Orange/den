import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { edgeDomains } from "../../edge/render.js";
import type { EdgeConfig } from "../../edge/types.js";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { getStateDir } from "../../shared/paths.js";
import { hostsIn } from "./edge-names.js";

export const TAKE_OVER_ENV = "DEN_TAKE_OVER_SECRETS";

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

export interface SecretsMove {
  from: string;
  to: string;
}

export function secretsMove(
  edge: Pick<EdgeConfig, "stateDir">,
  den: SharedDen,
  project: string,
): SecretsMove {
  return {
    from: path.join(edge.stateDir, "stacks", project, "generated.env"),
    to: path.join(
      edge.stateDir,
      "stacks",
      sharedStackDirName(den, project),
      "generated.env",
    ),
  };
}

export function secretsAtRisk(
  edge: Pick<EdgeConfig, "stateDir">,
  den: SharedDen,
  project: string,
  generate: readonly string[],
): SecretsMove | null {
  const m = secretsMove(edge, den, project);
  return generate.length && fs.existsSync(m.from) && !fs.existsSync(m.to)
    ? m
    : null;
}

export function assertSecretsTakeable(
  edge: Pick<EdgeConfig, "stateDir">,
  den: SharedDen,
  o: { stack: string; project: string; containers: boolean | null },
): SecretsMove {
  const m = secretsMove(edge, den, o.project);
  if (!fs.existsSync(m.from))
    throw new Error(
      `stack ${o.stack}: nothing to take over: the Den that runs this edge has no generated secrets at ${m.from}.`,
    );
  if (fs.existsSync(m.to))
    throw new Error(
      `stack ${o.stack}: this Den already has generated secrets at ${m.to}; they are never overwritten. Nothing was taken over.`,
    );
  const routes = path.join(edge.stateDir, "dynamic", `stack-${o.project}.yml`);
  if (o.containers !== false || fs.existsSync(routes))
    throw new Error(
      `stack ${o.stack}: ${o.project} ${o.containers === null ? "could not be checked for running containers" : "is still running or routed"} in the Den that owns it. Run \`stack down\` there first, then take over.`,
    );
  return m;
}

export function copySecrets(m: SecretsMove): void {
  fs.mkdirSync(path.dirname(m.to), { recursive: true, mode: 0o700 });
  fs.chmodSync(path.dirname(m.to), 0o700);
  writeFileAtomic(m.to, fs.readFileSync(m.from), {
    mode: 0o600,
    exclusive: true,
  });
}

export function secretsRefusal(stack: string, m: SecretsMove): string {
  return (
    `stack ${stack}: the Den that runs this edge keeps this stack's generated secrets at ${m.from}, and this Den has none. ` +
    `Starting here would make new ones, which would not open the data the old ones protect. ` +
    `Stop the stack in the owning Den (\`stack down\`) first, then run \`stack up ${stack} --take-over-secrets\` here ` +
    `(an agent tool: take_over: true) to carry them over.`
  );
}
