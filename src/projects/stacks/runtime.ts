import {
  assertStackFree,
  assertStackStoppable,
  claimStack,
  releaseClaim,
  routeFiles,
  thisDen,
} from "./claims.js";
import { checkBranchDatabase } from "./branch-database.js";
import { parseEdgeAliases, routedHosts, hasHosts } from "./edge-names.js";
import { assertStackCa, removeStackCertificate } from "./stack-cert.js";
import { StackEdgeError } from "../../edge/stack-edge.js";
import { stackRoutesFile, writeStackRoutes } from "./route-write.js";
import { syncEdgeRoutes } from "../../edge/live-sync.js";
import { settleWatches, type RouteWatch } from "../../edge/provider-check.js";
import { clearRejected } from "../../edge/rejected-routes.js";
import { createHash, randomBytes } from "crypto";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { getReposRoot } from "../../shared/den-config.js";
import { getStateDir } from "../../shared/paths.js";
import { product } from "../../shared/product.js";
import { withoutAddedOp } from "../../secrets/command-op.js";
import { edgeDomains, edgeNames, routeHost } from "../../edge/render.js";
import type { EdgeConfig } from "../../edge/types.js";
import {
  containerName,
  DEN_OWNER_LABEL,
  expandEnv,
  linkNetwork,
  projectName,
  providerServices,
  renderOverride,
  routedNetworks,
} from "./render.js";
import {
  resolveSecretEnv,
  secretEnvKeys,
  type SecretEnvResolution,
} from "../../secrets/stores/secret-env.js";
import type { SecretsProvider } from "../../secrets/stores/types.js";
import {
  planTakeover,
  removeOldContainers,
  removeOldRoutes,
  type Takeover,
  type TakeoverTarget,
} from "./takeover.js";
import { assertRoutesFree } from "./route-write.js";
import { upServiceNames } from "./targets.js";
import type { ResolvedProject, StackConfig } from "./types.js";

function run(
  cmd: string,
  args: string[],
  opts: { cwd?: string; env?: NodeJS.ProcessEnv; inherit?: boolean } = {},
) {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd,
    encoding: "utf-8",
    env: withoutAddedOp({ ...process.env, ...opts.env }),
    stdio: opts.inherit ? "inherit" : "pipe",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) throw new Error(`${cmd}: ${r.error.message}`);
  return {
    code: r.status ?? 1,
    out: (r.stdout ?? "").trim(),
    err: (r.stderr ?? "").trim(),
  };
}

function must(
  cmd: string,
  args: string[],
  opts: Parameters<typeof run>[2] = {},
): string {
  const r = run(cmd, args, opts);
  if (r.code !== 0)
    throw new Error(
      `${cmd} ${args.slice(0, 6).join(" ")}… failed:\n${r.err || r.out}`,
    );
  return r.out;
}

export interface StackContext {
  edge: EdgeConfig;
  stacks: Record<string, StackConfig>;
  workspace: string;
  denWorkspace?: string;
  namespaceSource?: "workspace" | "blueprint" | "default" | "env";
}

export function stackDir(ctx: StackContext, s: StackConfig): string {
  return path.join(
    ctx.edge.stateDir,
    "stacks",
    projectName(s.name, ctx.workspace),
  );
}

export { DEN_OWNER_LABEL };

export function stackOwner(ctx: StackContext, s: StackConfig): string {
  return createHash("sha256")
    .update(
      [getStateDir(), projectName(s.name, ctx.workspace), s.name].join("\0"),
    )
    .digest("hex")
    .slice(0, 16);
}

export interface ProjectOwnership {
  project: string;
  foreign: string[];
  ours: number;
  known: boolean;
}

export function projectOwnership(
  ctx: StackContext,
  s: StackConfig,
): ProjectOwnership {
  const project = projectName(s.name, ctx.workspace);
  let r: ReturnType<typeof run>;
  try {
    r = run("docker", [
      "ps",
      "-a",
      "--filter",
      `label=com.docker.compose.project=${project}`,
      "--format",
      `{{.Names}}\t{{.Label "${DEN_OWNER_LABEL}"}}\t{{.Label "com.docker.compose.project.config_files"}}`,
    ]);
  } catch {
    return { project, foreign: [], ours: 0, known: false };
  }
  if (r.code !== 0) return { project, foreign: [], ours: 0, known: false };
  const mine = stackOwner(ctx, s);
  const override = path.join(stackDir(ctx, s), "override.yml");
  const base = path.resolve(
    s.repoPath ?? path.join(getReposRoot(), s.repo),
    s.dir ?? "",
    s.files[0] ?? "docker-compose.yml",
  );
  const foreign: string[] = [];
  let ours = 0;
  for (const line of r.out.split("\n").filter(Boolean)) {
    const [name = "", label = "", files = ""] = line.split("\t");
    const list = files.split(",").map((f) => f.trim());
    const isOurs = label
      ? label === mine || list.includes(override)
      : list.includes(override) && list.includes(base);
    if (isOurs) ours++;
    else foreign.push(name);
  }
  return { project, foreign, ours, known: true };
}

export function assertStackOwned(
  ctx: StackContext,
  s: StackConfig,
  verb: "up" | "down" | "restart",
): void {
  const o = projectOwnership(ctx, s);
  if (!o.foreign.length) return;
  const shown = o.foreign.slice(0, 5).join(", ");
  const more = o.foreign.length > 5 ? ` and ${o.foreign.length - 5} more` : "";
  throw new Error(
    `stack ${s.name}: Compose project "${o.project}" has containers ${product().cli} ` +
      `didn't start for this stack (${shown}${more}). \`stack ${verb}\` is refused: it ` +
      `would act on them. Give the stack a project of its own (compose.name in ` +
      `the repo's .den.yml), or stop that project yourself.`,
  );
}

export function repoDir(s: StackConfig): string {
  const dir = path.join(
    s.repoPath ?? path.join(getReposRoot(), s.repo),
    s.dir ?? "",
  );
  if (!fs.existsSync(dir))
    throw new Error(
      `stack ${s.name}: ${dir} does not exist (clone ${s.repo} first)`,
    );
  return dir;
}

function generatedEnv(
  ctx: StackContext,
  s: StackConfig,
): Record<string, string> {
  const file = path.join(stackDir(ctx, s), "generated.env");
  const have: Record<string, string> = {};
  if (fs.existsSync(file))
    for (const line of fs.readFileSync(file, "utf-8").split("\n")) {
      const i = line.indexOf("=");
      if (i > 0) have[line.slice(0, i)] = line.slice(i + 1);
    }
  let changed = false;
  for (const k of s.generate)
    if (!have[k]) {
      have[k] = randomBytes(32).toString("base64url");
      changed = true;
    }
  if (changed) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileAtomic(
      file,
      Object.entries(have)
        .map(([k, v]) => `${k}=${v}`)
        .join("\n") + "\n",
      { mode: 0o600 },
    );
  }
  return have;
}

function composeEnv(ctx: StackContext, s: StackConfig): NodeJS.ProcessEnv {
  return {
    ...generatedEnv(ctx, s),
    ...expandEnv(s.env, ctx.workspace, ctx.stacks),
    COMPOSE_PROJECT_NAME: projectName(s.name, ctx.workspace),
    ...(s.profiles.length ? { COMPOSE_PROFILES: s.profiles.join(",") } : {}),
  };
}

export function resolveStackSecretEnv(
  s: StackConfig,
  provider: SecretsProvider,
): Promise<SecretEnvResolution> {
  return resolveSecretEnv(s.secretEnv, provider, `stack ${s.name}`);
}

function secretComposeEnv(
  s: StackConfig,
  secretEnv: Record<string, string> | undefined,
): Record<string, string> {
  const missing = secretEnvKeys(s.secretEnv).filter((k) => !secretEnv?.[k]);
  if (missing.length)
    throw new Error(
      `stack ${s.name}: secret_env ${missing.join(", ")} not resolved; not starting it`,
    );
  return secretEnv ?? {};
}

function placeholderSecretEnv(s: StackConfig): Record<string, string> {
  return Object.fromEntries(
    secretEnvKeys(s.secretEnv).map((k) => [k, "unresolved"]),
  );
}

function interpolationEnv(
  ctx: StackContext,
  s: StackConfig,
): NodeJS.ProcessEnv {
  return { ...composeEnv(ctx, s), ...placeholderSecretEnv(s) };
}

function baseArgs(ctx: StackContext, s: StackConfig): string[] {
  return [
    "compose",
    "-p",
    projectName(s.name, ctx.workspace),
    ...s.files.flatMap((f) => ["-f", f]),
  ];
}

function resolve(
  ctx: StackContext,
  s: StackConfig,
  env: NodeJS.ProcessEnv = interpolationEnv(ctx, s),
): ResolvedProject {
  const out = must(
    "docker",
    [...baseArgs(ctx, s), "config", "--format", "json"],
    {
      cwd: repoDir(s),
      env,
    },
  );
  return JSON.parse(out) as ResolvedProject;
}

function overrideArgs(ctx: StackContext, s: StackConfig): string[] {
  return [
    ...baseArgs(ctx, s),
    "-f",
    path.join(stackDir(ctx, s), "override.yml"),
  ];
}

function ensureNetwork(name: string): void {
  if (run("docker", ["network", "inspect", name]).code !== 0)
    must("docker", ["network", "create", name]);
}

function connect(
  network: string,
  container: string,
  aliases: readonly string[] = [],
): void {
  const r = run("docker", [
    "network",
    "connect",
    ...aliases.flatMap((a) => ["--alias", a]),
    network,
    container,
  ]);
  if (r.code !== 0 && !/already exists|already connected/i.test(r.err))
    throw new Error(`docker network connect ${network} ${container}: ${r.err}`);
}

const BUILTIN_NETWORKS = new Set(["bridge", "host", "none"]);

function ownEdgeNetworks(edge: EdgeConfig): Set<string> {
  return new Set([
    edgeNames(edge.org).network,
    ...(edge.networks ?? []),
    ...(edge.dockerLabels ? [edge.dockerLabels.network] : []),
  ]);
}

function runningNetworks(
  project: string,
  links: ReadonlySet<string>,
): string[] {
  const r = run("docker", [
    "ps",
    "--filter",
    `label=com.docker.compose.project=${project}`,
    "--format",
    "{{.Networks}}",
  ]);
  if (r.code !== 0) return [];
  return [...new Set(r.out.split(/[,\s]+/))].filter(
    (n) => n && !BUILTIN_NETWORKS.has(n) && !links.has(n),
  );
}

function linkNetworks(contexts: StackContext[]): Set<string> {
  return new Set(
    contexts.flatMap((c) =>
      Object.values(c.stacks).flatMap((s) =>
        s.uses.map((p) => linkNetwork(s.name, p, c.workspace)),
      ),
    ),
  );
}

function edgeAliases(edge: EdgeConfig): Map<string, string[]> {
  return parseEdgeAliases(
    run("docker", [
      "inspect",
      "-f",
      "{{json .NetworkSettings.Networks}}",
      edgeNames(edge.org).container,
    ]).out,
  );
}

function edgeHostNames(contexts: StackContext[]): string[] {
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

function joinEdge(
  edge: EdgeConfig,
  nets: string[],
  hosts: string[],
  on: Map<string, string[]>,
): string[] {
  const container = edgeNames(edge.org).container;
  const joined: string[] = [];
  for (const n of nets) {
    if (n === edgeNames(edge.org).network) continue;
    const have = on.get(n);
    if (have) {
      if (hasHosts(have, hosts)) continue;
      run("docker", ["network", "disconnect", n, container]);
    }
    try {
      connect(n, container, hosts);
    } catch (err) {
      if (have) connect(n, container);
      throw err;
    }
    on.set(n, hosts);
    joined.push(n);
  }
  return joined;
}

function otherDensNetworks(
  edge: EdgeConfig,
): { project: string; nets: string[] }[] {
  const me = thisDen().id;
  return routeFiles(edge.stateDir).flatMap(({ file, header }) => {
    const project = /^stack-(.+)\.ya?ml$/.exec(path.basename(file))?.[1];
    if (!project || header?.id === me) return [];
    if (!header && edge.managed !== false) return [];
    const nets = header
      ? header.networks.filter(
          (n) => run("docker", ["network", "inspect", n]).code === 0,
        )
      : runningNetworks(project, new Set()).filter((n) => !n.includes("--"));
    return nets.length ? [{ project, nets }] : [];
  });
}

function takenElsewhere(ctx: StackContext, s: StackConfig): boolean {
  try {
    assertStackFree(ctx.edge, s.name, Object.keys(s.routes));
    return false;
  } catch {
    return true;
  }
}

export function assertStackStartable(ctx: StackContext, s: StackConfig): void {
  assertStackFree(ctx.edge, s.name, Object.keys(s.routes));
  if (ctx.edge.managed !== false) return;
  const edge = edgeNames(ctx.edge.org).container;
  if (!running(edge))
    throw new StackEdgeError(
      "stack_edge.not_running",
      `the shared edge (${edge}) is not running; start it from the Den that runs it`,
    );
  assertStackCa(ctx.edge);
}

export function rejoinEdgeNetworks(
  contexts: StackContext[],
  onLine: (line: string) => void = console.log,
): string[] {
  if (!contexts.length) return [];
  const edge = contexts[0].edge;
  const links = linkNetworks(contexts);
  const seen = new Set<string>();
  const live: { project: string; nets: string[] }[] = [];
  const failed = (project: string, err: unknown) =>
    onLine(
      `  ${project}: not rejoined (${(err as Error).message.split("\n")[0]})`,
    );
  const watches: RouteWatch[] = [];
  for (const ctx of contexts) {
    if (ctx.edge.stateDir !== edge.stateDir) continue;
    for (const s of Object.values(ctx.stacks)) {
      const project = projectName(s.name, ctx.workspace);
      if (seen.has(project)) continue;
      seen.add(project);
      const nets = runningNetworks(project, links);
      if (!nets.length) continue;
      if (fs.existsSync(stackRoutesFile(edge, project)))
        try {
          const resolved = resolve(ctx, s);
          nets.push(...routedNetworks(s, resolved));
          if (
            !projectOwnership(ctx, s).foreign.length &&
            !takenElsewhere(ctx, s)
          )
            writeStackRoutes(ctx, s, resolved, watches);
        } catch (err) {
          failed(project, err);
        }
      live.push({ project, nets: [...new Set(nets)].sort() });
    }
  }
  syncEdgeRoutes(edge);
  for (const rejected of settleWatches(watches))
    failed(rejected.file.replace(/^stack-|\.ya?ml$/g, ""), rejected);
  live.push(...otherDensNetworks(edge));
  if (!live.length) return [];
  const hosts = edgeHostNames(contexts);
  const on = edgeAliases(edge);
  const joined: string[] = [];
  for (const { project, nets } of live)
    try {
      for (const n of joinEdge(edge, nets, hosts, on)) {
        joined.push(n);
        onLine(`  rejoined ${n} (${project})`);
      }
    } catch (err) {
      failed(project, err);
    }
  return joined;
}

function running(container: string): boolean {
  return (
    run("docker", ["inspect", "-f", "{{.State.Running}}", container]).out ===
    "true"
  );
}

function composeArgs(ctx: StackContext, s: StackConfig): string[] {
  const override = path.join(stackDir(ctx, s), "override.yml");
  return fs.existsSync(override) ? overrideArgs(ctx, s) : baseArgs(ctx, s);
}

function checkDatabase(
  ctx: StackContext,
  s: StackConfig,
  resolved: ReturnType<typeof resolve>,
  secrets: Record<string, string>,
  opts: { build?: boolean; onLine?: (line: string) => void },
): void {
  checkBranchDatabase({
    stack: s,
    resolved,
    container: (svc) => containerName(projectName(s.name, ctx.workspace), svc),
    compose: composeArgs(ctx, s),
    cwd: repoDir(s),
    env: { ...composeEnv(ctx, s), ...secrets },
    build: opts.build,
    say: opts.onLine ?? ((line) => console.log(line)),
  });
}

export function takeoverTarget(
  ctx: StackContext,
  s: StackConfig,
  choice?: string,
): TakeoverTarget {
  return {
    edge: ctx.edge,
    stack: s.name,
    routes: Object.keys(s.routes),
    workspace: ctx.workspace,
    stacks: Object.keys(ctx.stacks),
    ownerOf: (workspace) => stackOwner({ ...ctx, workspace }, s),
    choice,
  };
}

export function stackUp(
  ctx: StackContext,
  s: StackConfig,
  opts: {
    build?: boolean;
    secretEnv?: Record<string, string>;
    service?: string;
    onLine?: (line: string) => void;
    checked?: boolean;
    useVolumesOf?: string;
  } = {},
) {
  assertStackStartable(ctx, s);
  assertStackOwned(ctx, s, "up");
  const claimed = claimStack(ctx.edge, s.name, Object.keys(s.routes));
  let secrets: Record<string, string>;
  let resolved: ReturnType<typeof resolve>;
  let takeover: Takeover;
  const target = takeoverTarget(ctx, s, opts.useVolumesOf);
  try {
    secrets = secretComposeEnv(s, opts.secretEnv);
    resolved = resolve(ctx, s, { ...composeEnv(ctx, s), ...secrets });
    takeover = planTakeover(target, resolved);
    assertRoutesFree(ctx, s, resolved, takeover);
    const needs = providerServices(s);
    for (const p of s.uses) {
      const net = linkNetwork(s.name, p, ctx.workspace);
      ensureNetwork(net);
      for (const svc of needs[p] ?? []) {
        const c = containerName(projectName(p, ctx.workspace), svc);
        if (!running(c))
          throw new Error(
            `stack ${s.name} needs ${p}'s ${svc} (${c}), which is not running`,
          );
        connect(net, c);
      }
    }
    const dir = stackDir(ctx, s);
    fs.mkdirSync(dir, { recursive: true });
    writeFileAtomic(
      path.join(dir, "override.yml"),
      renderOverride(
        s,
        resolved,
        ctx.workspace,
        stackOwner(ctx, s),
        takeover.volumes,
      ),
    );
    if (
      !opts.checked &&
      (!opts.service || opts.service !== s.database?.service)
    )
      checkDatabase(ctx, s, resolved, secrets, opts);
  } catch (e) {
    if (claimed) releaseClaim(ctx.edge, s.name);
    throw e;
  }
  removeOldContainers(target, takeover, opts.onLine);
  must(
    "docker",
    [
      ...overrideArgs(ctx, s),
      "up",
      "-d",
      ...(opts.build ? ["--build"] : []),
      ...(opts.service === undefined ? ["--remove-orphans"] : [opts.service]),
    ],
    {
      cwd: repoDir(s),
      env: { ...composeEnv(ctx, s), ...secrets },
      inherit: true,
    },
  );
  for (const c of Object.values(ctx.stacks)) {
    if (!c.uses.includes(s.name)) continue;
    const net = linkNetwork(c.name, s.name, ctx.workspace);
    if (run("docker", ["network", "inspect", net]).code !== 0) continue;
    for (const svc of providerServices(c)[s.name] ?? [])
      connect(net, containerName(projectName(s.name, ctx.workspace), svc));
  }
  const nets = routedNetworks(s, resolved);
  removeOldRoutes(target, takeover, opts.onLine);
  writeStackRoutes(ctx, s, resolved);
  const own = runningNetworks(resolved.name, linkNetworks([ctx]));
  const on = edgeAliases(ctx.edge);
  const unjoined = [...new Set([...nets, ...own])].filter((n) => !on.has(n));
  joinEdge(ctx.edge, unjoined.sort(), edgeHostNames([ctx]), on);
  return { project: resolved.name, networks: nets };
}

function usedByOthers(
  edge: EdgeConfig,
  network: string,
  project: string,
): boolean {
  const mine = new Set(["", project, edgeNames(edge.org).project]);
  return run("docker", [
    "ps",
    "--filter",
    `network=${network}`,
    "--format",
    '{{.Label "com.docker.compose.project"}}',
  ])
    .out.split("\n")
    .some((p) => !mine.has(p.trim()));
}

function stackNetworks(ctx: StackContext, s: StackConfig): string[] {
  const project = projectName(s.name, ctx.workspace);
  const nets = new Set(runningNetworks(project, linkNetworks([ctx])));
  try {
    const resolved = resolve(ctx, s);
    for (const [key, def] of Object.entries(resolved.networks ?? {})) {
      const name = def.name ?? `${resolved.name}_${key}`;
      if (def.external) nets.delete(name);
      else nets.add(name);
    }
    for (const n of routedNetworks(s, resolved)) nets.add(n);
  } catch {
    /* empty */
  }
  const own = ownEdgeNetworks(ctx.edge);
  return [...nets].filter((n) => !own.has(n)).sort();
}

export function stackDown(ctx: StackContext, s: StackConfig): void {
  assertStackStoppable(ctx.edge, s.name, Object.keys(s.routes));
  assertStackOwned(ctx, s, "down");
  const routes = stackRoutesFile(ctx.edge, projectName(s.name, ctx.workspace));
  fs.rmSync(routes, { force: true });
  clearRejected(ctx.edge.stateDir, path.basename(routes));
  syncEdgeRoutes(ctx.edge);
  const edge = edgeNames(ctx.edge.org).container;
  const dir = repoDir(s);
  const override = path.join(stackDir(ctx, s), "override.yml");
  const args = fs.existsSync(override)
    ? overrideArgs(ctx, s)
    : baseArgs(ctx, s);
  const project = projectName(s.name, ctx.workspace);
  for (const n of stackNetworks(ctx, s))
    if (!usedByOthers(ctx.edge, n, project))
      run("docker", ["network", "disconnect", n, edge]);
  must("docker", [...args, "down"], {
    cwd: dir,
    env: interpolationEnv(ctx, s),
    inherit: true,
  });
  const needs = providerServices(s);
  for (const p of s.uses) {
    const net = linkNetwork(s.name, p, ctx.workspace);
    for (const svc of needs[p] ?? [])
      run("docker", [
        "network",
        "disconnect",
        net,
        containerName(projectName(p, ctx.workspace), svc),
      ]);
    run("docker", ["network", "rm", net]);
  }
  removeStackCertificate(ctx.edge, project);
  releaseClaim(ctx.edge, s.name);
}

export function stackDownForRestart(ctx: StackContext, s: StackConfig): void {
  assertStackStartable(ctx, s);
  stackDown(ctx, s);
}

export function stackRestart(
  ctx: StackContext,
  s: StackConfig,
  how: { build?: boolean; secretEnv?: Record<string, string> },
): void {
  assertStackStartable(ctx, s);
  checkStackBeforeRestart(ctx, s, how);
  stackDownForRestart(ctx, s);
  stackUp(ctx, s, { ...how, checked: true });
}

export function checkStackBeforeRestart(
  ctx: StackContext,
  s: StackConfig,
  opts: { secretEnv?: Record<string, string>; build?: boolean } = {},
): void {
  const secrets = secretComposeEnv(s, opts.secretEnv);
  const env = { ...composeEnv(ctx, s), ...secrets };
  const resolved = resolve(ctx, s, env);
  planTakeover(takeoverTarget(ctx, s), resolved);
  checkDatabase(ctx, s, resolved, secrets, opts);
}

export function stackRestartService(
  ctx: StackContext,
  s: StackConfig,
  service: string,
  opts: { secretEnv?: Record<string, string> } = {},
): void {
  assertStackFree(ctx.edge, s.name, Object.keys(s.routes));
  assertStackOwned(ctx, s, "restart");
  const secrets = secretComposeEnv(s, opts.secretEnv);
  if (service !== s.database?.service) checkStackBeforeRestart(ctx, s, opts);
  must("docker", [...composeArgs(ctx, s), "restart", service], {
    cwd: repoDir(s),
    env: { ...composeEnv(ctx, s), ...secrets },
    inherit: true,
  });
}

export function stackStopService(
  ctx: StackContext,
  s: StackConfig,
  service: string,
): void {
  assertStackStoppable(ctx.edge, s.name, Object.keys(s.routes));
  assertStackOwned(ctx, s, "down");
  const override = path.join(stackDir(ctx, s), "override.yml");
  const args = fs.existsSync(override)
    ? overrideArgs(ctx, s)
    : baseArgs(ctx, s);
  must("docker", [...args, "stop", service], {
    cwd: repoDir(s),
    env: interpolationEnv(ctx, s),
    inherit: true,
  });
}

export function stackPs(ctx: StackContext, s: StackConfig): string {
  return run(
    "docker",
    [
      ...baseArgs(ctx, s),
      "ps",
      "--format",
      "table {{.Service}}\t{{.State}}\t{{.Status}}",
    ],
    {
      cwd: repoDir(s),
      env: interpolationEnv(ctx, s),
    },
  ).out;
}

export function stackLogs(
  ctx: StackContext,
  s: StackConfig,
  args: string[],
): number {
  return run("docker", [...baseArgs(ctx, s), "logs", ...args], {
    cwd: repoDir(s),
    env: interpolationEnv(ctx, s),
    inherit: true,
  }).code;
}

export function stackHealth(
  ctx: StackContext,
  s: StackConfig,
  service?: string,
): { ok: boolean | null; detail: string } {
  const project = projectName(s.name, ctx.workspace);
  let r: ReturnType<typeof run>;
  try {
    r = run("docker", [
      "ps",
      "-a",
      "--filter",
      `label=com.docker.compose.project=${project}`,
      ...(service
        ? ["--filter", `label=com.docker.compose.service=${service}`]
        : []),
      "--format",
      '{{.Label "com.docker.compose.service"}}\t{{.State}}\t{{.Status}}',
    ]);
  } catch (e) {
    return {
      ok: null,
      detail: `container state unknown: ${(e as Error).message}`,
    };
  }
  if (r.code !== 0)
    return {
      ok: null,
      detail: `container state unknown: ${r.err.trim() || "docker ps failed"}`,
    };
  const rows = r.out
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [svc = "", state = "", status = ""] = line.split("\t");
      return { project, service: svc, state, status };
    });
  return judgeStackRows(
    rows,
    project,
    service,
    service ? [] : upServiceNames(s),
  );
}

export interface ComposeRow {
  project: string;
  service: string;
  state: string;
  status: string;
  name?: string;
}

export function judgeStackRows(
  rows: ComposeRow[],
  project: string,
  service?: string,
  expected: readonly string[] = [],
): { ok: boolean; detail: string } {
  const mine = rows.filter(
    (r) => r.project === project && (!service || r.service === service),
  );
  if (!mine.length)
    return {
      ok: false,
      detail: `${project}${service ? `/${service}` : ""}: not running`,
    };
  const bad = mine.filter(
    (r) =>
      r.state !== "running" ||
      /\((unhealthy|health: starting)\)/.test(r.status),
  );
  const have = new Set(mine.map((r) => r.service));
  const wrong = [
    ...bad.map((r) => `${r.service}\t${r.state}\t${r.status}`),
    ...expected.filter((n) => !have.has(n)).map((n) => `${n}\tno container`),
  ];
  return wrong.length
    ? { ok: false, detail: wrong.join("; ") }
    : { ok: true, detail: `${mine.length} container(s) running` };
}
