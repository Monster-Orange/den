import { createHash, randomBytes } from "crypto";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { getReposRoot } from "../../shared/den-config.js";
import { getStateDir } from "../../shared/paths.js";
import { product } from "../../shared/product.js";
import { edgeNames, routeUrl } from "../../edge/render.js";
import type { EdgeConfig } from "../../edge/types.js";
import {
  containerName,
  DEN_OWNER_LABEL,
  expandEnv,
  linkNetwork,
  parseTarget,
  projectName,
  providerServices,
  renderOverride,
  renderStackRoutes,
  routedNetworks,
} from "./render.js";
import {
  resolveSecretEnv,
  secretEnvKeys,
  type SecretEnvResolution,
} from "../../secrets/stores/secret-env.js";
import type { SecretsProvider } from "../../secrets/stores/types.js";
import type { ResolvedProject, StackConfig } from "./types.js";

function run(
  cmd: string,
  args: string[],
  opts: { cwd?: string; env?: NodeJS.ProcessEnv; inherit?: boolean } = {},
) {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd,
    encoding: "utf-8",
    env: { ...process.env, ...opts.env },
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
  const checkout = path.resolve(
    s.repoPath ?? path.join(getReposRoot(), s.repo),
    s.dir ?? "",
  );
  return createHash("sha256")
    .update(
      [
        getStateDir(),
        projectName(s.name, ctx.workspace),
        s.name,
        checkout,
      ].join("\0"),
    )
    .digest("hex")
    .slice(0, 16);
}

export interface ProjectOwnership {
  project: string;
  foreign: string[];
  ours: number;
  known: boolean;
  elsewhere?: { name: string; dir: string }[];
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
      `{{.Names}}\t{{.Label "${DEN_OWNER_LABEL}"}}\t{{.Label "com.docker.compose.project.config_files"}}\t{{.Label "com.docker.compose.project.working_dir"}}`,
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
  const elsewhere: { name: string; dir: string }[] = [];
  let ours = 0;
  for (const line of r.out.split("\n").filter(Boolean)) {
    const [name = "", label = "", files = "", dir = ""] = line.split("\t");
    const list = files.split(",").map((f) => f.trim());
    const isOurs = label
      ? label === mine
      : list.includes(override) && list.includes(base);
    if (isOurs) ours++;
    else if (label && list.includes(override)) elsewhere.push({ name, dir });
    else foreign.push(name);
  }
  return { project, foreign, ours, known: true, elsewhere };
}

const stackCommand = (ctx: StackContext, verb: string, s: StackConfig) =>
  `${product().cli} stack ${verb} ${s.name}${ctx.denWorkspace ? ` -w ${ctx.denWorkspace}` : ""}`;

export function assertStackOwned(
  ctx: StackContext,
  s: StackConfig,
  verb: "up" | "down" | "restart",
): ProjectOwnership {
  const o = projectOwnership(ctx, s);
  const other = o.elsewhere ?? [];
  if (!o.foreign.length && other.length && verb !== "down") {
    const dirs = [...new Set(other.map((c) => c.dir || "another checkout"))];
    throw new Error(
      `stack ${s.name}: ${other.length} of this stack's containers run from another checkout ` +
        `(${dirs.join(", ")}). \`stack ${verb}\` won't mix the two. Stop them first with ` +
        `\`${stackCommand(ctx, "down", s)}\` (volumes are kept), then run ` +
        `\`${stackCommand(ctx, "up", s)}\`.`,
    );
  }
  if (!o.foreign.length) return o;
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

function baseArgs(ctx: StackContext, s: StackConfig): string[] {
  return [
    "compose",
    "-p",
    projectName(s.name, ctx.workspace),
    ...s.files.flatMap((f) => ["-f", f]),
  ];
}

function resolve(ctx: StackContext, s: StackConfig): ResolvedProject {
  const out = must(
    "docker",
    [...baseArgs(ctx, s), "config", "--format", "json"],
    {
      cwd: repoDir(s),
      env: composeEnv(ctx, s),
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

function connect(network: string, container: string): void {
  const r = run("docker", ["network", "connect", network, container]);
  if (r.code !== 0 && !/already exists|already connected/i.test(r.err))
    throw new Error(`docker network connect ${network} ${container}: ${r.err}`);
}

function joinEdge(
  edge: EdgeConfig,
  nets: string[],
  on: ReadonlySet<string> = new Set(),
): string[] {
  const container = edgeNames(edge.org).container;
  const joined: string[] = [];
  for (const n of nets) {
    if (on.has(n)) continue;
    connect(n, container);
    joined.push(n);
  }
  return joined;
}

function stackRoutesFile(edge: EdgeConfig, project: string): string {
  return path.join(edge.stateDir, "dynamic", `stack-${project}.yml`);
}

function edgeNetworks(edge: EdgeConfig): string[] {
  return run("docker", [
    "inspect",
    "-f",
    "{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}",
    edgeNames(edge.org).container,
  ])
    .out.split(/\s+/)
    .filter(Boolean);
}

function detachEdge(
  ctx: StackContext,
  s: StackConfig,
  resolved: ResolvedProject | null,
): void {
  const project = projectName(s.name, ctx.workspace);
  const own = new Set(
    Object.values(resolved?.networks ?? {})
      .map((n) => n?.name)
      .filter((n): n is string => !!n),
  );
  const container = edgeNames(ctx.edge.org).container;
  for (const n of edgeNetworks(ctx.edge))
    if (n.startsWith(`${project}_`) || own.has(n))
      run("docker", ["network", "disconnect", n, container]);
}

function heldNetwork(
  ctx: StackContext,
  s: StackConfig,
  err: Error,
): Error {
  const m =
    /network (\S+) has active endpoints \(name:"([^"]+)"/.exec(err.message);
  if (!m) return err;
  return new Error(
    `stack ${s.name}: container ${m[2]} is still attached to network ${m[1]}, so Compose can't recreate it. ` +
      `Stop ${m[2]}, or detach it with \`docker network disconnect ${m[1]} ${m[2]}\`, ` +
      `then run \`${stackCommand(ctx, "up", s)}\`.\n${err.message}`,
  );
}

export function refreshStackRoutes(
  ctx: StackContext,
  s: StackConfig,
): boolean {
  const file = stackRoutesFile(ctx.edge, projectName(s.name, ctx.workspace));
  if (!fs.existsSync(file)) return false;
  const text = renderStackRoutes(ctx.edge, s, resolve(ctx, s));
  if (fs.readFileSync(file, "utf-8") === text) return false;
  writeFileAtomic(file, text);
  return true;
}

export async function stackRoutesHealth(
  ctx: StackContext,
  s: StackConfig,
  service: string | undefined,
  ping: (
    url: string,
  ) => Promise<{ ok: boolean | null; status?: number; error?: string }>,
): Promise<{ ok: boolean; detail: string }> {
  const urls = Object.entries(s.routes)
    .filter(([, t]) => !service || parseTarget(t).service === service)
    .map(([route]) => routeUrl(`${route}.${s.name}`, ctx.edge));
  if (!urls.length) return { ok: true, detail: "no routes" };
  const bad: string[] = [];
  for (const url of urls) {
    const r = await ping(url);
    if (r.ok === false)
      bad.push(`${url}: ${r.error ?? (r.status ? `HTTP ${r.status}` : "no answer")}`);
  }
  return bad.length
    ? {
        ok: false,
        detail: `${bad.join("; ")}. Run \`${stackCommand(ctx, "up", s)}\` to re-render its routes.`,
      }
    : { ok: true, detail: `${urls.length} route(s) answer` };
}

export function rejoinEdgeNetworks(
  contexts: StackContext[],
  onLine: (line: string) => void = console.log,
): string[] {
  if (!contexts.length) return [];
  const edge = contexts[0].edge;
  const on = new Set(edgeNetworks(edge));
  const joined: string[] = [];
  const seen = new Set<string>();
  for (const ctx of contexts) {
    if (ctx.edge.stateDir !== edge.stateDir) continue;
    for (const s of Object.values(ctx.stacks)) {
      const project = projectName(s.name, ctx.workspace);
      if (seen.has(project)) continue;
      seen.add(project);
      if (!fs.existsSync(stackRoutesFile(edge, project))) continue;
      const up = run("docker", [
        "ps",
        "-q",
        "--filter",
        `label=com.docker.compose.project=${project}`,
      ]);
      if (up.code !== 0 || !up.out) continue;
      try {
        if (refreshStackRoutes(ctx, s))
          onLine(`  re-rendered the routes of ${project}`);
        for (const n of joinEdge(
          edge,
          routedNetworks(s, resolve(ctx, s)),
          on,
        )) {
          on.add(n);
          joined.push(n);
          onLine(`  rejoined ${n} (${project})`);
        }
      } catch (err) {
        onLine(
          `  ${project}: not rejoined (${(err as Error).message.split("\n")[0]})`,
        );
      }
    }
  }
  return joined;
}

function running(container: string): boolean {
  return (
    run("docker", ["inspect", "-f", "{{.State.Running}}", container]).out ===
    "true"
  );
}

export function stackUp(
  ctx: StackContext,
  s: StackConfig,
  opts: {
    build?: boolean;
    secretEnv?: Record<string, string>;
  } = {},
) {
  const secrets = secretComposeEnv(s, opts.secretEnv);
  const resolved = resolve(ctx, s);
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
  assertStackOwned(ctx, s, "up");
  detachEdge(ctx, s, resolved);
  const dir = stackDir(ctx, s);
  fs.mkdirSync(dir, { recursive: true });
  writeFileAtomic(
    path.join(dir, "override.yml"),
    renderOverride(s, resolved, ctx.workspace, stackOwner(ctx, s)),
  );
  try {
    must(
      "docker",
      [
        ...overrideArgs(ctx, s),
        "up",
        "-d",
        ...(opts.build ? ["--build"] : []),
        "--remove-orphans",
      ],
      {
        cwd: repoDir(s),
        env: { ...composeEnv(ctx, s), ...secrets },
        inherit: true,
      },
    );
  } catch (e) {
    throw heldNetwork(ctx, s, e as Error);
  }
  for (const c of Object.values(ctx.stacks)) {
    if (!c.uses.includes(s.name)) continue;
    const net = linkNetwork(c.name, s.name, ctx.workspace);
    if (run("docker", ["network", "inspect", net]).code !== 0) continue;
    for (const svc of providerServices(c)[s.name] ?? [])
      connect(net, containerName(projectName(s.name, ctx.workspace), svc));
  }
  const nets = routedNetworks(s, resolved);
  joinEdge(ctx.edge, nets);
  writeFileAtomic(
    stackRoutesFile(ctx.edge, projectName(s.name, ctx.workspace)),
    renderStackRoutes(ctx.edge, s, resolved),
  );
  return { project: resolved.name, networks: nets };
}

export function stackDown(ctx: StackContext, s: StackConfig): void {
  const own = assertStackOwned(ctx, s, "down");
  fs.rmSync(stackRoutesFile(ctx.edge, projectName(s.name, ctx.workspace)), {
    force: true,
  });
  const dir = repoDir(s);
  const override = path.join(stackDir(ctx, s), "override.yml");
  const args = fs.existsSync(override)
    ? overrideArgs(ctx, s)
    : baseArgs(ctx, s);
  let resolved: ResolvedProject | null = null;
  try {
    resolved = resolve(ctx, s);
  } catch {
    resolved = null;
  }
  detachEdge(ctx, s, resolved);
  const orphans = own.elsewhere?.length ? ["--remove-orphans"] : [];
  must("docker", [...args, "down", ...orphans], {
    cwd: dir,
    env: composeEnv(ctx, s),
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
}

export function stackRestartService(
  ctx: StackContext,
  s: StackConfig,
  service: string,
  opts: { secretEnv?: Record<string, string> } = {},
): void {
  assertStackOwned(ctx, s, "restart");
  const secrets = secretComposeEnv(s, opts.secretEnv);
  const override = path.join(stackDir(ctx, s), "override.yml");
  const args = fs.existsSync(override)
    ? overrideArgs(ctx, s)
    : baseArgs(ctx, s);
  must("docker", [...args, "restart", service], {
    cwd: repoDir(s),
    env: { ...composeEnv(ctx, s), ...secrets },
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
      env: composeEnv(ctx, s),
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
    env: composeEnv(ctx, s),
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
  return judgeStackRows(rows, project, service);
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
  return bad.length
    ? {
        ok: false,
        detail: bad
          .map((r) => `${r.service}\t${r.state}\t${r.status}`)
          .join("; "),
      }
    : { ok: true, detail: `${mine.length} container(s) running` };
}
