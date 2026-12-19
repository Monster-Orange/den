import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { syncEdgeRoutes } from "../../edge/live-sync.js";
import { clearRejected } from "../../edge/rejected-routes.js";
import { edgeNames } from "../../edge/render.js";
import type { EdgeConfig } from "../../edge/types.js";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { getStateDir } from "../../shared/paths.js";
import { withoutAddedOp } from "../../secrets/command-op.js";
import { releaseClaim, routeFiles, thisDen } from "./claims.js";
import { routerHosts } from "./edge-names.js";
import { liveNamespaces } from "./old-projects.js";
import { DEN_OWNER_LABEL } from "./render.js";
import type { ResolvedProject } from "./types.js";

export interface TakeoverTarget {
  edge: EdgeConfig;
  stack: string;
  routes: string[];
  workspace: string;
  stacks: string[];
  ownerOf: (namespace: string) => string;
  choice?: string;
}

export type TakeoverCode =
  | "stack_takeover.unknown_projects"
  | "stack_takeover.project_listed"
  | "stack_takeover.not_ours"
  | "stack_takeover.foreign_containers"
  | "stack_takeover.both_volumes"
  | "stack_takeover.unknown_choice"
  | "stack_takeover.two_old_volumes"
  | "stack_takeover.volume_in_use"
  | "stack_takeover.volume_missing"
  | "stack_takeover.map_unreadable"
  | "stack_takeover.docker";

export class StackTakeoverError extends Error {
  constructor(
    readonly code: TakeoverCode,
    stack: string,
    what: string,
    readonly facts: Record<string, unknown> = {},
  ) {
    super(`stack ${stack}: ${what}. Nothing was changed (${code})`);
  }
}

interface OldProject {
  namespace: string;
  project: string;
  files: string[];
  containers: string[];
  networks: string[];
  volumes: Record<string, string>;
}

interface Saved {
  volumes: Record<string, string>;
  chosen?: string;
}

export interface Takeover {
  olds: OldProject[];
  volumes: Record<string, string>;
  chosen?: string;
  changed: boolean;
  kept: { key: string; name: string; namespace: string }[];
  left: { key: string; name: string; namespace: string }[];
}

const CLAIM_LINE = "# den-claim:";
const PROJECT = "com.docker.compose.project";

function docker(t: TakeoverTarget, args: string[]): string {
  const r = spawnSync("docker", args, {
    encoding: "utf-8",
    env: withoutAddedOp({ ...process.env }),
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.error || r.status !== 0)
    throw new StackTakeoverError(
      "stack_takeover.docker",
      t.stack,
      `docker ${args.slice(0, 2).join(" ")} failed: ${r.error?.message ?? (r.stderr ?? "").trim()}`,
    );
  return (r.stdout ?? "").trim();
}

const rows = (out: string) => out.split("\n").filter(Boolean);

function volumeExists(name: string): boolean {
  const r = spawnSync("docker", ["volume", "inspect", name], {
    encoding: "utf-8",
    env: withoutAddedOp({ ...process.env }),
  });
  if (r.status === 0) return true;
  if (/no such volume/i.test(r.stderr ?? "")) return false;
  throw new Error((r.stderr ?? "").trim() || "docker volume inspect failed");
}

const mapFile = (project: string) =>
  path.join(getStateDir(), "stack-volumes", `${project}.json`);

function readSaved(t: TakeoverTarget, project: string): Saved {
  let text: string;
  try {
    text = fs.readFileSync(mapFile(project), "utf-8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { volumes: {} };
    text = "";
  }
  const saved = quietly<Saved | null>(() => {
    const parsed = JSON.parse(text) as Saved;
    return Object.values(parsed.volumes).every((v) => typeof v === "string")
      ? parsed
      : null;
  }, null);
  if (saved) return saved;
  throw new StackTakeoverError(
    "stack_takeover.map_unreadable",
    t.stack,
    `the saved list of kept volumes ${mapFile(project)} can't be read`,
  );
}

function quietly<T>(read: () => T, otherwise: T): T {
  try {
    return read();
  } catch {
    return otherwise;
  }
}

function ownsRouteFile(t: TakeoverTarget, text: string, header: unknown) {
  const h = header as { id?: string; stack?: string } | null;
  const me = thisDen().id;
  if (text.startsWith(CLAIM_LINE)) {
    if (h?.id !== me || h.stack !== t.stack) return false;
  } else if (t.edge.managed === false || claimedBy(t) !== me) return false;
  const routers = routerHosts(text).map((r) => r.name);
  const mine = new Set(t.routes.map((r) => `stack-${t.stack}-${r}`));
  return routers.length > 0 && routers.every((r) => mine.has(r));
}

function claimedBy(t: TakeoverTarget): string | null {
  try {
    const file = path.join(t.edge.stateDir, "claims", `${t.stack}.json`);
    return (JSON.parse(fs.readFileSync(file, "utf-8")) as { id: string }).id;
  } catch {
    return null;
  }
}

function overridePath(t: TakeoverTarget, project: string): string {
  return path.join(t.edge.stateDir, "stacks", project, "override.yml");
}

function namespacesLeftBehind(t: TakeoverTarget): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const prefix = `${t.stack}-`;
  for (const { file, text, header } of routeFiles(t.edge.stateDir)) {
    const project = /^stack-(.+)\.ya?ml$/.exec(path.basename(file))?.[1];
    if (!project?.startsWith(prefix) || !ownsRouteFile(t, text, header))
      continue;
    const ns = project.slice(prefix.length);
    found.set(ns, [...(found.get(ns) ?? []), file]);
  }
  const dirs = quietly(
    () => fs.readdirSync(path.join(t.edge.stateDir, "stacks")),
    [],
  );
  for (const project of dirs) {
    if (!project.startsWith(prefix)) continue;
    const ns = project.slice(prefix.length);
    const override = quietly(
      () => fs.readFileSync(overridePath(t, project), "utf-8"),
      "",
    );
    if (override.includes(`"${DEN_OWNER_LABEL}": "${t.ownerOf(ns)}"`))
      found.set(ns, found.get(ns) ?? []);
  }
  found.delete(t.workspace);
  return found;
}

function stillOwned(t: TakeoverTarget, live: Set<string>, project: string) {
  return [...live, t.workspace].some((ns) =>
    [...t.stacks, t.stack].some((stack) => `${stack}-${ns}` === project),
  );
}

function inspectOld(
  t: TakeoverTarget,
  namespace: string,
  files: string[],
): OldProject {
  const project = `${t.stack}-${namespace}`;
  const label = `label=${PROJECT}=${project}`;
  const containers = rows(
    docker(t, [
      "ps",
      "-a",
      "--filter",
      label,
      "--format",
      `{{.Names}}\t{{.Label "${DEN_OWNER_LABEL}"}}\t{{.Label "${PROJECT}.config_files"}}`,
    ]),
  ).map((row) => row.split("\t"));
  const owner = t.ownerOf(namespace);
  const override = overridePath(t, project);
  const foreign = containers
    .filter(
      ([, mark = "", files = ""]) =>
        mark !== owner && !files.split(",").includes(override),
    )
    .map(([name]) => name);
  if (foreign.length)
    throw new StackTakeoverError(
      "stack_takeover.foreign_containers",
      t.stack,
      `compose project ${project} has containers this Den didn't start (${foreign.join(", ")})`,
      { project, containers: foreign },
    );
  const networks = rows(
    docker(t, ["network", "ls", "--filter", label, "--format", "{{.Name}}"]),
  );
  const volumes = { ...readSaved(t, project).volumes };
  for (const row of rows(
    docker(t, [
      "volume",
      "ls",
      "--filter",
      label,
      "--format",
      `{{.Name}}\t{{.Label "${PROJECT}.volume"}}`,
    ]),
  )) {
    const [name, key] = row.split("\t");
    if (key) volumes[key] = name;
  }
  return {
    namespace,
    project,
    files,
    containers: containers.map(([name]) => name),
    networks,
    volumes,
  };
}

function goneProjects(t: TakeoverTarget): OldProject[] {
  const found = namespacesLeftBehind(t);
  if (!found.size) return [];
  const live = liveNamespaces();
  if (!live)
    throw new StackTakeoverError(
      "stack_takeover.unknown_projects",
      t.stack,
      `${[...found.keys()].map((n) => `${t.stack}-${n}`).join(", ")} may be left over, but the projects file can't be read`,
    );
  return [...found]
    .filter(([ns]) => !live.has(ns) && !stillOwned(t, live, `${t.stack}-${ns}`))
    .map(([ns, files]) => inspectOld(t, ns, files));
}

function created(t: TakeoverTarget, name: string) {
  return {
    name,
    created: docker(t, ["volume", "inspect", "-f", "{{.CreatedAt}}", name]),
  };
}

function exists(t: TakeoverTarget, name: string): boolean {
  try {
    return volumeExists(name);
  } catch (e) {
    throw new StackTakeoverError(
      "stack_takeover.docker",
      t.stack,
      (e as Error).message,
    );
  }
}

type Old = { name: string; namespace: string };

function oldVolumes(olds: OldProject[]): Map<string, Old[]> {
  const by = new Map<string, Old[]>();
  for (const old of olds)
    for (const [key, name] of Object.entries(old.volumes)) {
      const have = by.get(key) ?? [];
      if (!have.some((v) => v.name === name))
        have.push({ name, namespace: old.namespace });
      by.set(key, have);
    }
  return by;
}

function chosenNamespace(
  t: TakeoverTarget,
  olds: OldProject[],
): string | undefined {
  if (!t.choice) return undefined;
  const namespace = t.choice.startsWith(`${t.stack}-`)
    ? t.choice.slice(t.stack.length + 1)
    : t.choice;
  const known = olds.filter((o) => Object.keys(o.volumes).length);
  if (namespace === t.workspace || known.some((o) => o.namespace === namespace))
    return namespace;
  throw new StackTakeoverError(
    "stack_takeover.unknown_choice",
    t.stack,
    `--use-volumes-of ${t.choice} names neither this project (${t.workspace}) nor an old one with volumes (${known.map((o) => o.namespace).join(", ") || "none"})`,
    { choice: t.choice, old: known.map((o) => o.namespace) },
  );
}

function ownKeys(
  resolved: ResolvedProject,
  project: string,
): (key: string) => boolean {
  const declared = (resolved.volumes ?? {}) as Record<
    string,
    { name?: string; external?: unknown }
  >;
  return (key) =>
    key in declared &&
    !declared[key]?.external &&
    (declared[key]?.name ?? `${project}_${key}`) === `${project}_${key}`;
}

function refuseBoth(
  t: TakeoverTarget,
  project: string,
  both: [string, Old][],
): never {
  const facts = both.map(([key, old]) => ({
    key,
    old: created(t, old.name),
    new: created(t, `${project}_${key}`),
  }));
  const namespaces = [...new Set(both.map(([, old]) => old.namespace))];
  throw new StackTakeoverError(
    "stack_takeover.both_volumes",
    t.stack,
    `both the old project and this one have their own data: ${facts
      .map(
        (f) =>
          `"${f.key}" is in ${f.old.name} (created ${f.old.created}) and in ${f.new.name} (created ${f.new.created})`,
      )
      .join("; ")}. ` +
      `A person decides which data to keep, so an agent asks first. Then run \`stack up ${t.stack} --use-volumes-of ${namespaces.join("|")}\` for the old data, or \`--use-volumes-of ${t.workspace}\` for the new. The other set stays on disk`,
    { volumes: facts },
  );
}

function assertFreeToMount(
  t: TakeoverTarget,
  name: string,
  mine: Set<string>,
): void {
  const others = rows(
    docker(t, [
      "ps",
      "-a",
      "--filter",
      `volume=${name}`,
      "--format",
      `{{.Names}}\t{{.Label "${PROJECT}"}}`,
    ]),
  )
    .map((row) => row.split("\t"))
    .filter(([, project = ""]) => !mine.has(project))
    .map(([container]) => container);
  if (others.length)
    throw new StackTakeoverError(
      "stack_takeover.volume_in_use",
      t.stack,
      `volume ${name} is in use by ${others.join(", ")}`,
      { volume: name, containers: others },
    );
}

export function planTakeover(
  t: TakeoverTarget,
  resolved: ResolvedProject,
): Takeover {
  const project = `${t.stack}-${t.workspace}`;
  const saved = readSaved(t, project);
  const olds = goneProjects(t);
  const choice = chosenNamespace(t, olds);
  const chosen = choice ?? saved.chosen;
  const found = oldVolumes(olds);
  const own = ownKeys(resolved, project);
  const volumes: Record<string, string> = {};
  const plan: Takeover = {
    olds,
    volumes,
    chosen,
    changed: false,
    kept: [],
    left: [],
  };
  const mine = new Set([project, ...olds.map((o) => o.project)]);
  const both: [string, Old][] = [];
  for (const key of new Set([...Object.keys(saved.volumes), ...found.keys()])) {
    const candidates = found.get(key) ?? [];
    if (!own(key)) {
      for (const c of candidates) plan.left.push({ key, ...c });
      continue;
    }
    const picked = candidates.filter((c) => c.namespace === chosen);
    const pool = picked.length ? picked : candidates;
    let use: Old | undefined;
    if (!choice && saved.volumes[key])
      use = {
        name: saved.volumes[key],
        namespace:
          candidates.find((c) => c.name === saved.volumes[key])?.namespace ??
          saved.volumes[key],
      };
    else if (chosen === t.workspace && exists(t, `${project}_${key}`))
      use = undefined;
    else {
      if (pool.length > 1)
        throw new StackTakeoverError(
          "stack_takeover.two_old_volumes",
          t.stack,
          `two old projects each have a volume for "${key}": ${pool.map((c) => c.name).join(" and ")}. Name one with --use-volumes-of`,
          { key, volumes: pool.map((c) => c.name) },
        );
      use = pool[0];
      if (!use && saved.volumes[key])
        use = { name: saved.volumes[key], namespace: saved.volumes[key] };
      if (use && !picked.length && !saved.volumes[key])
        if (exists(t, `${project}_${key}`)) both.push([key, use]);
    }
    for (const c of candidates)
      if (c.name !== use?.name) plan.left.push({ key, ...c });
    if (!use) continue;
    if (!exists(t, use.name))
      throw new StackTakeoverError(
        "stack_takeover.volume_missing",
        t.stack,
        `the kept volume ${use.name} is gone, and Den won't start on an empty one`,
        { volume: use.name },
      );
    volumes[key] = use.name;
    plan.kept.push({ key, ...use });
  }
  if (both.length) refuseBoth(t, project, both);
  plan.changed =
    JSON.stringify(volumes) !== JSON.stringify(saved.volumes) ||
    chosen !== saved.chosen;
  if (plan.changed)
    for (const name of Object.values(volumes)) assertFreeToMount(t, name, mine);
  return plan;
}

function assertStillGone(t: TakeoverTarget, plan: Takeover): void {
  if (!plan.olds.length) return;
  const live = liveNamespaces();
  const back = plan.olds.filter((o) => !live || live.has(o.namespace));
  if (back.length)
    throw new StackTakeoverError(
      "stack_takeover.project_listed",
      t.stack,
      `${back.map((o) => o.project).join(", ")} belongs to a project again, or the projects file can't be read`,
      { projects: back.map((o) => o.project) },
    );
}

export function removeOldContainers(
  t: TakeoverTarget,
  plan: Takeover,
  log: (line: string) => void = console.log,
): void {
  const project = `${t.stack}-${t.workspace}`;
  assertStillGone(t, plan);
  if (plan.changed) {
    const running = rows(
      docker(t, ["ps", "-q", "--filter", `label=${PROJECT}=${project}`]),
    );
    if (running.length) docker(t, ["stop", ...running]);
    writeFileAtomic(
      mapFile(project),
      JSON.stringify({ volumes: plan.volumes, chosen: plan.chosen }, null, 2) +
        "\n",
    );
  }
  for (const k of plan.kept)
    log(
      `  keeping volume ${k.name} ("${k.key}") from deleted/renamed project ${k.namespace}`,
    );
  for (const l of plan.left)
    log(
      `  volume ${l.name} ("${l.key}") of project ${l.namespace} is left in place`,
    );
  const edge = edgeNames(t.edge.org).container;
  for (const old of plan.olds) {
    if (old.containers.length) docker(t, ["rm", "-f", ...old.containers]);
    for (const network of old.networks) {
      spawnSync("docker", ["network", "disconnect", network, edge], {
        env: withoutAddedOp({ ...process.env }),
      });
      const users = docker(t, [
        "ps",
        "-a",
        "-q",
        "--filter",
        `network=${network}`,
      ]);
      if (users) log(`  network ${network} is kept: something still uses it`);
      else docker(t, ["network", "rm", network]);
    }
  }
}

export function removeOldRoutes(
  t: TakeoverTarget,
  plan: Takeover,
  log: (line: string) => void = console.log,
): void {
  for (const old of plan.olds)
    for (const file of old.files) {
      fs.rmSync(file, { force: true });
      clearRejected(t.edge.stateDir, path.basename(file));
      log(
        `  took over ${path.basename(file)} left by deleted/renamed project ${old.namespace}`,
      );
    }
}

export function downOldProject(
  target: TakeoverTarget,
  namespace: string,
  log: (line: string) => void = console.log,
): void {
  const t = { ...target, workspace: "" };
  const project = `${t.stack}-${namespace}`;
  const live = liveNamespaces();
  if (!live)
    throw new StackTakeoverError(
      "stack_takeover.unknown_projects",
      t.stack,
      "the projects file can't be read",
    );
  if (live.has(namespace) || stillOwned(t, live, project))
    throw new StackTakeoverError(
      "stack_takeover.project_listed",
      t.stack,
      `${project} belongs to a project this Den still has`,
      { project },
    );
  const files = namespacesLeftBehind(t).get(namespace) ?? [];
  const named = routeFiles(t.edge.stateDir).filter(
    ({ file }) => path.basename(file) === `stack-${project}.yml`,
  );
  if (named.some(({ file }) => !files.includes(file)))
    throw new StackTakeoverError(
      "stack_takeover.not_ours",
      t.stack,
      `stack-${project}.yml is not this Den's to remove`,
      { file: `stack-${project}.yml` },
    );
  const old = inspectOld(t, namespace, files);
  const plan: Takeover = {
    olds: [old],
    volumes: {},
    changed: false,
    kept: [],
    left: [],
  };
  removeOldRoutes(t, plan, log);
  if (files.length) syncEdgeRoutes(t.edge);
  removeOldContainers(t, plan, log);
  for (const [key, name] of Object.entries(old.volumes))
    log(`  volume ${name} ("${key}") is left in place`);
  const routed = [...live].some((ns) =>
    fs.existsSync(
      path.join(t.edge.stateDir, "dynamic", `stack-${t.stack}-${ns}.yml`),
    ),
  );
  if (!routed) releaseClaim(t.edge, t.stack);
}
