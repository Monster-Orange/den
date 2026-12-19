import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { syncEdgeRoutes } from "../../edge/live-sync.js";
import { clearRejected } from "../../edge/rejected-routes.js";
import { edgeNames } from "../../edge/render.js";
import { removeStackCertificate } from "./stack-cert.js";
import type { EdgeConfig } from "../../edge/types.js";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { product } from "../../shared/product.js";
import { getStateDir } from "../../shared/paths.js";
import { withoutAddedOp } from "../../secrets/command-op.js";
import { releaseClaim, routeFiles, thisDen } from "./claims.js";
import { routerHosts } from "./edge-names.js";
import { listedProjects, type Listed } from "./old-projects.js";
import { DEN_OWNER_LABEL } from "./render.js";
import type { ResolvedProject } from "./types.js";

export interface TakeoverTarget {
  edge: EdgeConfig;
  stack: string;
  routes: string[];
  workspace: string;
  stacks: string[];
  ownerOf: (namespace: string) => string;
  claimedBefore: string | null;
  choice?: string;
}

export type TakeoverCode =
  | "stack_takeover.route_held"
  | "stack_takeover.unknown_projects"
  | "stack_takeover.project_listed"
  | "stack_takeover.not_ours"
  | "stack_takeover.ambiguous_name"
  | "stack_takeover.foreign_containers"
  | "stack_takeover.both_volumes"
  | "stack_takeover.choice_needed"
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
    const unchanged =
      code === "stack_takeover.docker" ? "" : ". Nothing was changed";
    super(`stack ${stack}: ${what}${unchanged} (${code})`);
  }
}

type Volumes = Record<string, string>;

interface Saved {
  volumes: Volumes;
  chosen?: string;
}

interface Released {
  file: string;
  namespace: string;
  volumes: Volumes;
}

interface Old {
  name: string;
  namespace: string;
}

export interface Leaving {
  namespace: string;
  file: string;
  volumes: Volumes;
  run: (log?: (line: string) => void, keepClaim?: boolean) => void;
}

export interface Takeover {
  volumes: Volumes;
  chosen?: string;
  changed: boolean;
  lines: string[];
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

function startedByThisDen(t: TakeoverTarget, namespace: string): boolean {
  const file = overridePath(t, `${t.stack}-${namespace}`);
  const override = quietly(() => fs.readFileSync(file, "utf-8"), "");
  return override.includes(`"${DEN_OWNER_LABEL}": "${t.ownerOf(namespace)}"`);
}

function namesOwnHosts(stack: string, text: string): boolean {
  return routerHosts(text).every(({ name, hosts }) => {
    const own = `${name.slice(`stack-${stack}-`.length)}.${stack}.`;
    return hosts.some((h) => h.startsWith(own.toLowerCase()));
  });
}

function ownsRouteFile(
  t: TakeoverTarget,
  namespace: string,
  text: string,
  header: unknown,
) {
  const h = header as { id?: string; stack?: string } | null;
  const me = thisDen().id;
  if (text.startsWith(CLAIM_LINE)) {
    if (h?.id !== me || h.stack !== t.stack) return false;
  } else if (
    t.edge.managed === false ||
    (t.claimedBefore !== me && !startedByThisDen(t, namespace)) ||
    !namesOwnHosts(t.stack, text)
  )
    return false;
  const routers = routerHosts(text).map((r) => r.name);
  const prefix = `stack-${t.stack}-`;
  return routers.length > 0 && routers.every((r) => r.startsWith(prefix));
}

export function claimedBy(edge: EdgeConfig, stack: string): string | null {
  return quietly<string | null>(() => {
    const file = path.join(edge.stateDir, "claims", `${stack}.json`);
    return (JSON.parse(fs.readFileSync(file, "utf-8")) as { id: string }).id;
  }, null);
}

function overridePath(t: TakeoverTarget, project: string): string {
  return path.join(t.edge.stateDir, "stacks", project, "override.yml");
}

function inUse(t: TakeoverTarget, listed: Listed, project: string): boolean {
  return (
    listed.projects.has(project) ||
    (!!t.workspace &&
      [...t.stacks, t.stack].some((s) => `${s}-${t.workspace}` === project))
  );
}

function assertOneReading(
  t: TakeoverTarget,
  listed: Listed,
  project: string,
): void {
  const claimed = quietly(
    () => fs.readdirSync(path.join(t.edge.stateDir, "claims")),
    [],
  ).map((f) => f.replace(/\.json$/, ""));
  const readings = [
    ...new Set([...listed.stacks, ...t.stacks, t.stack, ...claimed]),
  ]
    .filter((s) => project.startsWith(`${s}-`) && project.length > s.length + 1)
    .map((stack) => ({ stack, project: project.slice(stack.length + 1) }));
  if (readings.length > 1)
    throw new StackTakeoverError(
      "stack_takeover.ambiguous_name",
      t.stack,
      `${project} could be ${readings.map((r) => `stack ${r.stack} of project ${r.project}`).join(" or ")}, and Den won't guess`,
      { project, readings },
    );
}

const releasedDir = (stack: string) =>
  path.join(getStateDir(), "stack-volumes", "released", stack);

function releasedRecords(stack: string): Released[] {
  const dir = releasedDir(stack);
  return quietly(() => fs.readdirSync(dir), []).flatMap((name) => {
    const file = path.join(dir, name);
    const record = quietly<Released | null>(
      () => JSON.parse(fs.readFileSync(file, "utf-8")) as Released,
      null,
    );
    return record?.namespace && record.volumes ? [{ ...record, file }] : [];
  });
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeFileAtomic(file, JSON.stringify(value, null, 2) + "\n");
}

function labelVolumes(t: TakeoverTarget, project: string): Volumes {
  const out: Volumes = {};
  for (const row of rows(
    docker(t, [
      "volume",
      "ls",
      "--filter",
      `label=${PROJECT}=${project}`,
      "--format",
      `{{.Name}}\t{{.Label "com.docker.compose.volume"}}`,
    ]),
  )) {
    const [name, key] = row.split("\t");
    if (key) out[key] = name;
  }
  return out;
}

const volumesOf = (t: TakeoverTarget, namespace: string): Volumes => ({
  ...labelVolumes(t, `${t.stack}-${namespace}`),
  ...readSaved(t, `${t.stack}-${namespace}`).volumes,
});

function readListed(t: TakeoverTarget): Listed {
  let bad = { what: "the projects file", reason: "" };
  const listed = listedProjects(undefined, undefined, (b) => (bad = b));
  if (!listed)
    throw new StackTakeoverError(
      "stack_takeover.unknown_projects",
      t.stack,
      `can't read ${bad.what}: ${bad.reason}`,
      bad,
    );
  return listed;
}

function assertGone(
  t: TakeoverTarget,
  listed: Listed,
  namespace: string,
  recorded = false,
): void {
  const project = `${t.stack}-${namespace}`;
  if (listed.namespaces.has(namespace) || inUse(t, listed, project))
    throw new StackTakeoverError(
      "stack_takeover.project_listed",
      t.stack,
      `${project} belongs to a project this Den still has`,
      { project },
    );
  if (!recorded) assertOneReading(t, listed, project);
}

export function heldBy(t: TakeoverTarget, except?: string) {
  const prefix = `stack-${t.stack}-`;
  const mine = new Set(t.routes.map((r) => `${prefix}${r}`));
  const listed = listedProjects();
  if (!listed) return;
  for (const { file, text, header } of routeFiles(t.edge.stateDir)) {
    const name = path.basename(file);
    const project = /^stack-(.+)\.ya?ml$/.exec(name)?.[1];
    if (!project?.startsWith(`${t.stack}-`)) continue;
    const ns = project.slice(t.stack.length + 1);
    if (ns === t.workspace || ns === except || listed.namespaces.has(ns))
      continue;
    if (inUse(t, listed, project)) continue;
    if (!routerHosts(text).some((r) => mine.has(r.name))) continue;
    if (ownsRouteFile(t, ns, text, header))
      return { project, namespace: ns, file: name };
  }
  return undefined;
}

function assertRouteNotHeld(t: TakeoverTarget, except?: string): void {
  const held = heldBy(t, except);
  if (!held) return;
  const run = `${product().cli} stack`;
  const { project, namespace: ns, file } = held;
  throw new StackTakeoverError(
    "stack_takeover.route_held",
    t.stack,
    `${file} of ${project} already has this stack's routes. If "${ns}" is a project you renamed or deleted, run \`${run} down ${t.stack} -w ${ns}\` and then \`${run} up ${t.stack}\`. That stops that stack's containers and keeps its data`,
    held,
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

interface Picking {
  t: TakeoverTarget;
  project: string;
  saved: Saved;
  choice?: string;
  chosenVolumes: Volumes;
  offered: Map<string, Old[]>;
}

function created(t: TakeoverTarget, name: string) {
  return {
    name,
    created: docker(t, ["volume", "inspect", "-f", "{{.CreatedAt}}", name]),
  };
}

function refuseBoth(p: Picking, both: [string, Old][]): never {
  const { t, project } = p;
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
      `A person decides which data to keep, so an agent asks first. Then run \`${product().cli} stack up ${t.stack} --use-volumes-of ${namespaces.join("|")}\` for the old data, or \`--use-volumes-of ${t.workspace}\` for the new. The other set stays on disk`,
    { volumes: facts },
  );
}

function takenByAnother(p: Picking, name: string): boolean {
  const dir = path.dirname(mapFile(p.project));
  return quietly(() => fs.readdirSync(dir), [])
    .filter((f) => f.startsWith(`${p.t.stack}-`) && f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length))
    .some(
      (other) =>
        other !== p.project && quietly(() => keeps(p.t, other, name), true),
    );
}

export function onlyCandidate(t: TakeoverTarget, listed: Listed): boolean {
  const holders = listed.holders.get(t.stack) ?? [];
  return holders.length === 1 && holders[0].has(t.workspace);
}

function handedOver(p: Picking, key: string, offered: Old[]): Old | undefined {
  if (!offered.length) return undefined;
  const listed = readListed(p.t);
  const gone = offered.filter((o) => !listed.namespaces.has(o.namespace));
  if (!gone.length) return undefined;
  if (gone.length > 1)
    throw new StackTakeoverError(
      "stack_takeover.two_old_volumes",
      p.t.stack,
      `two old projects each have a volume for "${key}": ${gone.map((o) => o.name).join(" and ")}. Name one with --use-volumes-of`,
      { key, volumes: gone.map((o) => o.name) },
    );
  const [old] = gone;
  if (onlyCandidate(p.t, listed) && !takenByAnother(p, old.name)) return old;
  throw new StackTakeoverError(
    "stack_takeover.choice_needed",
    p.t.stack,
    `the data of ${old.namespace} (volume ${old.name}) could belong to more than one project, so a person decides. Run \`${product().cli} stack up ${p.t.stack} --use-volumes-of ${old.namespace}\` to use it here, or \`--use-volumes-of ${p.t.workspace}\` for this project's own`,
    { key, volume: old.name, namespace: old.namespace },
  );
}

function pick(p: Picking, key: string): Old | undefined {
  const own = `${p.project}_${key}`;
  const offered = p.offered.get(key) ?? [];
  const kept = p.saved.volumes[key];
  if (p.choice === p.t.workspace) return undefined;
  if (p.choice) {
    const name = p.chosenVolumes[key];
    return name ? { name, namespace: p.choice } : undefined;
  }
  if (kept) return { name: kept, namespace: "" };
  if (p.saved.chosen === p.t.workspace) return undefined;
  if (offered.some((o) => o.name === own)) return undefined;
  return handedOver(p, key, offered);
}

function namedChoice(t: TakeoverTarget): string | undefined {
  if (!t.choice) return undefined;
  const own = `${t.stack}-${t.workspace}`;
  if (t.choice === t.workspace || t.choice === own) return t.workspace;
  const listed = readListed(t);
  const prefixed = t.choice.startsWith(`${t.stack}-`)
    ? t.choice.slice(t.stack.length + 1)
    : null;
  const namespace = [t.choice, prefixed].find(
    (n) => !!n && Object.keys(volumesOf(t, n)).length > 0,
  );
  if (!namespace)
    throw new StackTakeoverError(
      "stack_takeover.unknown_choice",
      t.stack,
      `--use-volumes-of ${t.choice} names neither this project (${t.workspace}) nor an old one with volumes`,
      { choice: t.choice },
    );
  const recorded = releasedRecords(t.stack).some(
    (r) => r.namespace === namespace,
  );
  assertGone(t, listed, namespace, recorded);
  return namespace;
}

function offeredVolumes(records: Released[]): Map<string, Old[]> {
  const by = new Map<string, Old[]>();
  for (const { namespace, volumes } of records)
    for (const [key, name] of Object.entries(volumes)) {
      const have = by.get(key) ?? [];
      if (!have.some((o) => o.name === name)) have.push({ name, namespace });
      by.set(key, have);
    }
  return by;
}

function overrideVolumes(t: TakeoverTarget, project: string) {
  const text = quietly(
    () => fs.readFileSync(overridePath(t, project), "utf-8"),
    "",
  );
  const block = text.split("\nvolumes:\n")[1] ?? "";
  return [...block.matchAll(/^ {2}"(.+)": !override\n {4}name: "(.+)"$/gm)].map(
    ([, key, name]) => ({ key, name }),
  );
}

function assertMapKept(p: Picking, volumes: Volumes): void {
  if (p.choice || p.saved.chosen || Object.keys(p.saved.volumes).length) return;
  const lost = overrideVolumes(p.t, p.project).filter(
    ({ key, name }) => volumes[key] !== name,
  );
  if (lost.length)
    throw new StackTakeoverError(
      "stack_takeover.map_unreadable",
      p.t.stack,
      `this stack last ran on ${lost.map((l) => l.name).join(", ")}, and the saved list of kept volumes ${mapFile(p.project)} is gone. \`${product().cli} stack up ${p.t.stack} --use-volumes-of ${p.t.workspace}\` starts on this project's own data instead`,
      { volumes: lost.map((l) => l.name) },
    );
}

function keeps(t: TakeoverTarget, project: string, name: string): boolean {
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(project)) return false;
  return Object.values(readSaved(t, project).volumes).includes(name);
}

function keptElsewhere(t: TakeoverTarget, project: string, name: string) {
  const dir = path.dirname(mapFile(project));
  return quietly(() => fs.readdirSync(dir), [])
    .filter((f) => f.endsWith(".json") && f !== `${project}.json`)
    .some((f) =>
      quietly(() => keeps(t, f.slice(0, -".json".length), name), true),
    );
}

function assertFreeToMount(
  t: TakeoverTarget,
  project: string,
  name: string,
  kept: boolean,
  leaving?: string,
): void {
  if (!kept && !keptElsewhere(t, project, name)) return;
  const others = rows(
    docker(t, [
      "ps",
      "-a",
      "--filter",
      `volume=${name}`,
      "--format",
      `{{.Names}}\t{{.Label "${PROJECT}"}}\t{{.State}}`,
    ]),
  )
    .map((row) => row.split("\t"))
    .filter(
      ([, other = "", state = ""]) =>
        other !== project &&
        other !== leaving &&
        (!!other || state === "running") &&
        (kept || keeps(t, other, name)),
    );
  if (!others.length) return;
  const containers = others.map(([container]) => container);
  const prefix = `${t.stack}-`;
  const old = others.find(([, other = ""]) => other.startsWith(prefix))?.[1];
  const free = old
    ? `Run \`${product().cli} stack down ${t.stack} -w ${old.slice(prefix.length)}\` first`
    : "Remove that container first";
  throw new StackTakeoverError(
    "stack_takeover.volume_in_use",
    t.stack,
    `volume ${name} is in use by ${others.map(([c, p]) => (p ? `${c} of ${p}` : c)).join(", ")}, and two stacks never write one volume. ${free}`,
    { volume: name, containers },
  );
}

function oldDataLines(
  t: TakeoverTarget,
  own: (key: string) => boolean,
  volumes: Volumes,
): string[] {
  const prefix = `${t.stack}-`;
  const dirs = quietly(
    () => fs.readdirSync(path.join(t.edge.stateDir, "stacks")),
    [],
  ).filter((d) => d.startsWith(prefix));
  if (!dirs.length) return [];
  const listed = listedProjects();
  if (!listed) return [];
  return dirs.flatMap((project) => {
    const ns = project.slice(prefix.length);
    if (ns === t.workspace || listed.namespaces.has(ns)) return [];
    if (inUse(t, listed, project) || !startedByThisDen(t, ns)) return [];
    return Object.entries(volumesOf(t, ns))
      .filter(([key, name]) => own(key) && volumes[key] !== name)
      .map(
        ([, name]) =>
          `  old data exists: volume ${name} of ${ns}; \`${product().cli} stack up ${t.stack} --use-volumes-of ${ns}\` uses it`,
      );
  });
}

export function assertVolumesFree(
  t: TakeoverTarget,
  resolved: ResolvedProject,
): void {
  const project = `${t.stack}-${t.workspace}`;
  const saved = readSaved(t, project).volumes;
  const mounted = new Map(
    overrideVolumes(t, project).map(({ key, name }) => [key, name]),
  );
  const keys = Object.keys(resolved.volumes ?? {});
  for (const key of keys.filter(ownKeys(resolved, project))) {
    const kept = mounted.get(key) ?? saved[key];
    assertFreeToMount(t, project, kept ?? `${project}_${key}`, !!kept);
  }
}

export function planTakeover(
  t: TakeoverTarget,
  resolved: ResolvedProject,
  leaving?: Leaving | null,
): Takeover {
  assertRouteNotHeld(t, leaving?.namespace);
  const project = `${t.stack}-${t.workspace}`;
  const saved = readSaved(t, project);
  const choice = namedChoice(t);
  const records = releasedRecords(t.stack).filter(
    (r) => r.namespace !== t.workspace,
  );
  const offered = offeredVolumes(leaving ? [...records, leaving] : records);
  const chosenVolumes =
    choice && choice !== t.workspace ? volumesOf(t, choice) : {};
  const picking = { t, project, saved, choice, chosenVolumes, offered };
  const own = ownKeys(resolved, project);
  const volumes: Volumes = {};
  const lines: string[] = [];
  const both: [string, Old][] = [];
  const keys = Object.keys(resolved.volumes ?? {}).filter(own);
  for (const key of keys) {
    const mine = `${project}_${key}`;
    const use = pick(picking, key);
    if (!use || use.name === mine) continue;
    if (!choice && !saved.volumes[key] && exists(t, mine))
      both.push([key, use]);
    if (!exists(t, use.name))
      throw new StackTakeoverError(
        "stack_takeover.volume_missing",
        t.stack,
        `the kept volume ${use.name} is gone, and Den won't start on an empty one`,
        { volume: use.name },
      );
    volumes[key] = use.name;
    lines.push(
      `  using volume ${use.name} ("${key}")${use.namespace ? ` of ${use.namespace}` : ""}; \`--use-volumes-of ${t.workspace}\` switches to this project's own`,
    );
  }
  if (both.length) refuseBoth(picking, both);
  assertMapKept(picking, volumes);
  for (const key of keys)
    assertFreeToMount(
      t,
      project,
      volumes[key] ?? `${project}_${key}`,
      !!volumes[key],
      leaving ? `${t.stack}-${leaving.namespace}` : undefined,
    );
  const chosen = choice ?? saved.chosen;
  return {
    volumes,
    chosen,
    changed:
      JSON.stringify(volumes) !== JSON.stringify(saved.volumes) ||
      chosen !== saved.chosen,
    lines: [...lines, ...quietly(() => oldDataLines(t, own, volumes), [])],
  };
}

export function applyTakeover(
  t: TakeoverTarget,
  plan: Takeover,
  log: (line: string) => void = console.log,
): void {
  const project = `${t.stack}-${t.workspace}`;
  if (plan.changed) {
    const mine = rows(
      docker(t, ["ps", "-a", "-q", "--filter", `label=${PROJECT}=${project}`]),
    );
    if (mine.length) {
      docker(t, ["stop", ...mine]);
      docker(t, ["rm", "-f", ...mine]);
    }
    writeJson(mapFile(project), {
      volumes: plan.volumes,
      chosen: plan.chosen,
    });
  }
  for (const line of plan.lines) log(line);
}

function ownContainers(t: TakeoverTarget, namespace: string): string[] {
  const project = `${t.stack}-${namespace}`;
  const containers = rows(
    docker(t, [
      "ps",
      "-a",
      "--filter",
      `label=${PROJECT}=${project}`,
      "--format",
      `{{.Names}}\t{{.Label "${DEN_OWNER_LABEL}"}}\t{{.Label "${PROJECT}.config_files"}}`,
    ]),
  ).map((row) => row.split("\t"));
  const owner = t.ownerOf(namespace);
  const override = overridePath(t, project);
  const foreign = containers
    .filter(([, mark = "", files = ""]) =>
      mark ? mark !== owner : !files.split(",").includes(override),
    )
    .map(([name]) => name);
  if (foreign.length)
    throw new StackTakeoverError(
      "stack_takeover.foreign_containers",
      t.stack,
      `compose project ${project} has containers this Den didn't start (${foreign.join(", ")})`,
      { project, containers: foreign },
    );
  return containers.map(([name]) => name);
}

function removeNetworks(
  t: TakeoverTarget,
  networks: string[],
  log: (line: string) => void,
): void {
  const edge = edgeNames(t.edge.org).container;
  for (const network of networks) {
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

export function downOldProject(
  target: TakeoverTarget,
  namespace: string,
  log: (line: string) => void = console.log,
): void {
  planDown(target, namespace).run(log);
}

export function planDown(target: TakeoverTarget, namespace: string): Leaving {
  const t = { ...target, workspace: "" };
  const project = `${t.stack}-${namespace}`;
  const listed = readListed(t);
  assertGone(t, listed, namespace);
  const named = routeFiles(t.edge.stateDir).filter(
    ({ file }) => path.basename(file) === `stack-${project}.yml`,
  );
  if (
    named.some(({ text, header }) => !ownsRouteFile(t, namespace, text, header))
  )
    throw new StackTakeoverError(
      "stack_takeover.not_ours",
      t.stack,
      `stack-${project}.yml is not this Den's to remove`,
      { file: `stack-${project}.yml` },
    );
  const containers = ownContainers(t, namespace);
  const found =
    !!named.length || !!containers.length || startedByThisDen(t, namespace);
  const volumes = found ? volumesOf(t, namespace) : {};
  const run: Leaving["run"] = (log = console.log, keepClaim = false) => {
    if (!found) return log(`  nothing of ${project} was found`);
    takeDown(t, { namespace, listed, named, containers, volumes }, log);
    if (!keepClaim) releaseUnrouted(t, listed);
  };
  return { namespace, file: `stack-${project}.yml`, volumes, run };
}

interface Down {
  namespace: string;
  listed: Listed;
  named: { file: string }[];
  containers: string[];
  volumes: Volumes;
}

function releaseUnrouted(t: TakeoverTarget, listed: Listed): void {
  const routed = [...listed.namespaces].some((ns) =>
    fs.existsSync(
      path.join(t.edge.stateDir, "dynamic", `stack-${t.stack}-${ns}.yml`),
    ),
  );
  if (!routed) releaseClaim(t.edge, t.stack);
}

function takeDown(
  t: TakeoverTarget,
  { namespace, named, containers, volumes }: Down,
  log: (line: string) => void,
): void {
  const project = `${t.stack}-${namespace}`;
  if (Object.keys(volumes).length) {
    const file = path.join(releasedDir(t.stack), `${namespace}.json`);
    const had = releasedRecords(t.stack).find((r) => r.file === file);
    writeJson(file, {
      namespace,
      volumes: { ...had?.volumes, ...volumes },
    });
  }
  for (const { file } of named) {
    fs.rmSync(file, { force: true });
    clearRejected(t.edge.stateDir, path.basename(file));
    log(`  removed ${path.basename(file)}`);
  }
  if (named.length) syncEdgeRoutes(t.edge);
  removeStackCertificate(t.edge, project);
  if (containers.length) {
    docker(t, ["stop", ...containers]);
    docker(t, ["rm", "-f", ...containers]);
  }
  const networks = rows(
    docker(t, [
      "network",
      "ls",
      "--filter",
      `label=${PROJECT}=${project}`,
      "--format",
      "{{.Name}}",
    ]),
  );
  removeNetworks(t, networks, log);
  for (const [key, name] of Object.entries(volumes))
    log(`  volume ${name} ("${key}") is kept`);
}
