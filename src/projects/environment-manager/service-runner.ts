import { rememberSecretValues } from "../../secrets/secret-values.js";
import { runHolding } from "../worktree-run/store.js";
import { requireProject } from "./require-project.js";
import { repoHasRuntime } from "../repo-kind.js";
import { effectiveLocalCommands } from "../stacks/manifest-commands.js";
import { serviceSecretEnvSpec, startsService } from "./service-secret-spec.js";
import {
  resolveStackService,
  runStackCommand,
} from "../stacks/service-resolve.js";
import { manifestStackName } from "../stacks/config.js";
import { claimHealthyStack } from "../stacks/owners.js";
import fs from "fs";
import path from "path";
import { readManifest } from "../manifest/read-manifest.js";
import {
  spawnStreaming,
  spawnInteractive,
  getServiceLogPath,
} from "../../shared/process/spawn-streaming.js";
import { isProductionEnv, readUserConfig } from "../../shared/den-config.js";
import { placementRefusal, servicePlacement } from "../manifest/placement.js";
import { lookupTab, recordTab, forgetTab } from "../../sessions/cli-tabs.js";
import {
  closeTab,
  openTab,
  resolveTerminalApp,
  shellQuote,
} from "../../sessions/terminal/tabs.js";
import { readCatalog } from "./catalog.js";
import { getSecretsProvider } from "../../secrets/stores/index.js";
import {
  resolveSecretEnv,
  secretEnvKeys,
  type SecretEnvSpec,
} from "../../secrets/stores/secret-env.js";
import type { SecretsProvider } from "../../secrets/stores/types.js";
import { composeCommands } from "../stacks/manifest-commands.js";
import { commandServiceEnv, startedBy, type Started } from "./service-env.js";
import {
  devOpContainerNames,
  diffSpawnedContainers,
  forceStopOpctlContainers,
  inspectOpctlContainer,
  isOpctlAvailable,
  listRunningOpctlContainers,
  listRunningOpctlContainersAsync,
  isOpctlAvailableAsync,
} from "./opctl.js";
import {
  getActiveWorkspace,
  getActiveWorkspaces,
  getFocusedWorkspaceName,
  getWorkspaceByName,
  parseAddress,
  resolveServiceSource,
  listWorkspaceServices,
} from "./workspaces.js";
import {
  checkServiceHealth,
  checkCatalogHealth,
  type ServiceHealthResult,
} from "./health.js";
import { EventEmitter } from "events";
import type {
  CommandDef,
  ResolvedService,
  ServiceCatalog,
  WorkspaceConfig,
} from "../../shared/types/index.js";
import type { ChildProcess } from "child_process";
import { getDistRoot, getStateDir } from "../../shared/paths.js";

import { product } from "../../shared/product.js";
import {
  adoptLegacyProcess,
  busyListenerText,
  servicePort,
} from "../../shared/process/legacy-adopt.js";
import {
  processGroupStateSync,
  recordProcessGroup,
  stopProcessGroup,
  type LinuxStart,
  type RecordedProcessGroup,
} from "../../shared/process/process-group.js";
import { writeFileAtomic } from "../../shared/atomic-write.js";
export type { ServiceHealthResult };
export { checkServiceHealth, checkCatalogHealth };

export interface DaemonRecord extends Started {
  address: string;
  repoName: string;
  subsystem: string;
  repoPath: string;
  logPath: string;
  startedAt: Date;
  branch?: string | null;
  workspaces?: string[];
  containers?: string[];
  root?: string;
  pgid?: number;
  pgidStartedAt?: string;
  pgidLinuxStart?: LinuxStart;
  pid?: number;
}

function daemonRoot(): string | null {
  try {
    return fs.realpathSync(getDistRoot());
  } catch {
    return null;
  }
}

export function daemonRootOf(
  d: Pick<DaemonRecord, "root">,
): "here" | "other" | "unstamped" {
  if (!d.root) return "unstamped";
  return d.root === daemonRoot() ? "here" : "other";
}

export type ServiceConflictReason = "identity_mismatch" | "orphan_containers";

export class ServiceConflictError extends Error {
  readonly reason: ServiceConflictReason;
  readonly address: string;
  readonly owners: string[];
  readonly running: { repoPath: string; branch: string | null };
  readonly requested: { repoPath: string; branch: string | null };
  readonly orphanContainers?: string[];

  constructor(opts: {
    reason: ServiceConflictReason;
    address: string;
    owners: string[];
    running: { repoPath: string; branch: string | null };
    requested: { repoPath: string; branch: string | null };
    orphanContainers?: string[];
    message?: string;
  }) {
    const msg =
      opts.message ??
      (opts.reason === "orphan_containers"
        ? `Service "${opts.address}" has running opctl containers (${(opts.orphanContainers ?? []).join(", ")}) not tracked by ${product().cli} — refuse to start a second instance`
        : `Service "${opts.address}" is already running for project(s) [${opts.owners.join(", ")}] at ${opts.running.repoPath}` +
          ` (branch: ${opts.running.branch ?? "n/a"}), which differs from requested ${opts.requested.repoPath}` +
          ` (branch: ${opts.requested.branch ?? "n/a"})`);
    super(msg);
    this.name = "ServiceConflictError";
    this.reason = opts.reason;
    this.address = opts.address;
    this.owners = opts.owners;
    this.running = opts.running;
    this.requested = opts.requested;
    this.orphanContainers = opts.orphanContainers;
  }
}

type DaemonRecordJSON = Omit<DaemonRecord, "startedAt"> & { startedAt: string };

interface DaemonsFile {
  denPid: number;
  daemons: DaemonRecordJSON[];
}

const _daemonRegistry = new Map<string, DaemonRecord>();
let daemonRegistryLoadedFrom: string | null = null;

function getDaemonsFile(): string {
  return (
    process.env.DEN_DAEMONS_FILE ?? path.join(getStateDir(), "daemons.json")
  );
}

function normalizeBranch(branch: string | null | undefined): string | null {
  return branch ?? null;
}

export function sameDaemonIdentity(
  record: Pick<DaemonRecord, "repoPath" | "branch">,
  repoPath: string,
  branch: string | null | undefined,
): boolean {
  return (
    record.repoPath === repoPath &&
    normalizeBranch(record.branch) === normalizeBranch(branch)
  );
}

function toDaemonRecord(json: DaemonRecordJSON): DaemonRecord {
  return {
    ...json,
    workspaces: Array.isArray(json.workspaces) ? [...json.workspaces] : [],
    branch: normalizeBranch(json.branch),
    startedAt: new Date(json.startedAt),
  };
}

function readDaemonsFile(filePath: string): Map<string, DaemonRecord> {
  const map = new Map<string, DaemonRecord>();
  try {
    if (!fs.existsSync(filePath)) return map;
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8")) as
      | DaemonsFile
      | DaemonRecordJSON[];
    const records = Array.isArray(parsed) ? parsed : (parsed.daemons ?? []);
    for (const record of records) {
      if (!record.address) continue;
      map.set(record.address, toDaemonRecord(record));
    }
  } catch {
    /* empty */
  }
  return map;
}

function replaceDaemonRegistry(records: Map<string, DaemonRecord>): void {
  _daemonRegistry.clear();
  for (const [address, record] of records.entries()) {
    _daemonRegistry.set(address, record);
  }
}

function saveDaemonsFile(filePath: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const records: DaemonRecordJSON[] = Array.from(_daemonRegistry.values()).map(
    (d) => ({ ...d, startedAt: d.startedAt.toISOString() }),
  );
  const file: DaemonsFile = { denPid: process.pid, daemons: records };
  try {
    writeFileAtomic(filePath, JSON.stringify(file, null, 2) + "\n");
  } catch {
    /* empty */
  }
}

export function loadDaemonsFromFile(): void {
  const filePath = getDaemonsFile();
  replaceDaemonRegistry(readDaemonsFile(filePath));
  daemonRegistryLoadedFrom = filePath;
}

export function ensureDaemonRegistryLoaded(): void {
  const filePath = getDaemonsFile();
  if (daemonRegistryLoadedFrom === filePath) return;
  loadDaemonsFromFile();
}

export function registerDaemon(record: DaemonRecord): void {
  loadDaemonsFromFile();
  const existing = _daemonRegistry.get(record.address);
  const inherited = sameDaemonIdentity(
    existing ?? { repoPath: record.repoPath, branch: record.branch },
    record.repoPath,
    record.branch,
  )
    ? (existing?.workspaces ?? [])
    : [];
  const workspaces = [...new Set([...inherited, ...(record.workspaces ?? [])])];
  const root = daemonRoot() ?? record.root;
  _daemonRegistry.set(record.address, {
    ...record,
    ...(root ? { root } : {}),
    ...startedBy(),
    workspaces,
    branch: normalizeBranch(record.branch),
  });
  saveDaemonsFile(getDaemonsFile());
}

export function unregisterDaemon(address: string): void {
  loadDaemonsFromFile();
  _daemonRegistry.delete(address);
  saveDaemonsFile(getDaemonsFile());
}

export function updateDaemonContainers(
  address: string,
  containers: string[],
): void {
  if (containers.length === 0) return;
  loadDaemonsFromFile();
  const existing = _daemonRegistry.get(address);
  if (!existing) return;
  const merged = [...new Set([...(existing.containers ?? []), ...containers])];
  _daemonRegistry.set(address, { ...existing, containers: merged });
  saveDaemonsFile(getDaemonsFile());
}

export function updateDaemonProcessGroup(
  address: string,
  group: RecordedProcessGroup,
): void {
  loadDaemonsFromFile();
  const existing = _daemonRegistry.get(address);
  if (!existing) return;
  _daemonRegistry.set(address, {
    ...existing,
    pgid: group.pgid,
    pgidStartedAt: group.startedAt,
    ...(group.linuxStart ? { pgidLinuxStart: group.linuxStart } : {}),
  });
  saveDaemonsFile(getDaemonsFile());
}

function clearDaemonProcessGroup(address: string): void {
  loadDaemonsFromFile();
  const existing = _daemonRegistry.get(address);
  if (!existing) return;
  const rest = { ...existing };
  delete rest.pgid;
  delete rest.pgidStartedAt;
  delete rest.pgidLinuxStart;
  _daemonRegistry.set(address, rest);
  saveDaemonsFile(getDaemonsFile());
}

export function listDaemons(): DaemonRecord[] {
  loadDaemonsFromFile();
  return Array.from(_daemonRegistry.values()).filter(
    (d) => daemonRootOf(d) !== "other",
  );
}

export function findDaemonByAddress(address: string): DaemonRecord | undefined {
  loadDaemonsFromFile();
  return _daemonRegistry.get(address);
}

function singleServiceAlias(
  resolved: Pick<ResolvedService, "address" | "repoName" | "subsystem"> & {
    repoPath: string;
  },
): string | null {
  const keys = Object.keys(readManifest(resolved.repoPath)?.services ?? {});
  if (keys.length !== 1 || keys[0] !== resolved.subsystem) return null;
  const full = `${resolved.repoName}/${resolved.subsystem}`;
  if (resolved.address === resolved.repoName) return full;
  if (resolved.address === full) return resolved.repoName;
  return null;
}

export function reconcileDaemonAddress(resolved: ResolvedService): void {
  const alias = singleServiceAlias(resolved);
  if (!alias) return;
  loadDaemonsFromFile();
  const other = _daemonRegistry.get(alias);
  if (!other || other.repoPath !== resolved.repoPath) return;
  const own = _daemonRegistry.get(resolved.address);
  if (own) {
    const sameGroup =
      own.pgid === undefined ||
      other.pgid === undefined ||
      own.pgid === other.pgid ||
      isDaemonVerifiablyDead(other);
    if (!sameGroup) return;
  }
  const keep =
    own && (own.pgid !== undefined || other.pgid === undefined) ? own : other;
  const drop = keep === own ? other : own;
  const merged: DaemonRecord = {
    ...keep,
    address: resolved.address,
    workspaces: [
      ...new Set([...(keep.workspaces ?? []), ...(drop?.workspaces ?? [])]),
    ],
  };
  const containers = [
    ...new Set([...(keep.containers ?? []), ...(drop?.containers ?? [])]),
  ];
  if (containers.length > 0) merged.containers = containers;
  _daemonRegistry.delete(alias);
  _daemonRegistry.set(resolved.address, merged);
  saveDaemonsFile(getDaemonsFile());
}

export function attachDaemonOwner(address: string, workspace: string): void {
  loadDaemonsFromFile();
  const existing = _daemonRegistry.get(address);
  if (!existing) return;
  const workspaces = existing.workspaces ?? [];
  if (!workspaces.includes(workspace)) {
    existing.workspaces = [...workspaces, workspace];
    _daemonRegistry.set(address, existing);
    saveDaemonsFile(getDaemonsFile());
  }
}

export function detachDaemonOwner(
  address: string,
  workspace: string,
): { removed: boolean; remaining: string[] } {
  loadDaemonsFromFile();
  const existing = _daemonRegistry.get(address);
  if (!existing) return { removed: true, remaining: [] };
  const remaining = (existing.workspaces ?? []).filter((w) => w !== workspace);
  if (remaining.length === 0) {
    _daemonRegistry.delete(address);
    saveDaemonsFile(getDaemonsFile());
    return { removed: true, remaining: [] };
  }
  existing.workspaces = remaining;
  _daemonRegistry.set(address, existing);
  saveDaemonsFile(getDaemonsFile());
  return { removed: false, remaining };
}

export function activeDaemonOwners(
  record: Pick<DaemonRecord, "workspaces"> | undefined,
  active: Set<string> = new Set(getActiveWorkspaces()),
): string[] {
  return (record?.workspaces ?? []).filter((w) => active.has(w));
}

function workspaceContainsDaemon(
  name: string,
  daemon: Pick<DaemonRecord, "address" | "repoName">,
): boolean {
  const services = getWorkspaceByName(name)?.config.services ?? {};
  return daemon.address in services || daemon.repoName in services;
}

function setDaemonOwners(address: string, workspaces: string[]): void {
  loadDaemonsFromFile();
  const existing = _daemonRegistry.get(address);
  if (!existing) return;
  _daemonRegistry.set(address, { ...existing, workspaces });
  saveDaemonsFile(getDaemonsFile());
}

export interface DaemonRelease {
  address: string;
  outcome: "detached" | "stopped" | "stop-failed";
  remaining: string[];
}

export async function releaseWorkspaceDaemons(
  workspace: string,
  onLine: (line: string) => void = () => {},
): Promise<DaemonRelease[]> {
  const owned = listDaemons().filter((d) =>
    (d.workspaces ?? []).includes(workspace),
  );
  const active = getActiveWorkspaces();
  const releases: DaemonRelease[] = [];

  for (const daemon of owned) {
    const remaining = active.filter(
      (w) => w !== workspace && workspaceContainsDaemon(w, daemon),
    );
    if (remaining.length > 0) {
      setDaemonOwners(daemon.address, remaining);
      onLine(
        `detached "${workspace}" from ${daemon.address} — still running for [${remaining.join(", ")}]`,
      );
      releases.push({
        address: daemon.address,
        outcome: "detached",
        remaining,
      });
      continue;
    }
    const exitCode = await new Promise<number>((resolve) => {
      runServiceCommand({
        address: daemon.address,
        command: "down",
        workspace,
        force: true,
        onLine,
        onClose: resolve,
      });
    });
    releases.push({
      address: daemon.address,
      outcome: exitCode === 0 ? "stopped" : "stop-failed",
      remaining: [],
    });
  }

  return releases;
}

type ServiceIdentity = Pick<
  ResolvedService,
  "address" | "repoPath" | "branch" | "repoName"
>;

function findOrphanContainers(resolved: ServiceIdentity): string[] {
  if (!isOpctlAvailable()) return [];
  const declared = [
    ...devOpContainerNames(resolved.repoPath),
    resolved.repoName,
  ].filter(Boolean);
  if (declared.length === 0) return [];
  const running = new Set(listRunningOpctlContainers().map((c) => c.base));
  return [...new Set(declared.filter((n) => running.has(n)))];
}

function mountsRepo(mountSources: string[], repoPath: string): boolean {
  return mountSources.some(
    (source) =>
      source === repoPath || source.startsWith(`${repoPath}${path.sep}`),
  );
}

export function findAdoptableContainers(
  resolved: ServiceIdentity,
  orphans: string[] = findOrphanContainers(resolved),
): { containers: string[]; startedAt: Date | null } {
  const containers: string[] = [];
  let startedAt: Date | null = null;
  for (const base of orphans) {
    const info = inspectOpctlContainer(base);
    if (!info || !mountsRepo(info.mountSources, resolved.repoPath)) continue;
    containers.push(base);
    if (info.startedAt && (!startedAt || info.startedAt < startedAt)) {
      startedAt = info.startedAt;
    }
  }
  return { containers, startedAt };
}

export function adoptRunningContainers(
  resolved: ResolvedService,
  workspace: string,
): string[] {
  const { containers, startedAt } = findAdoptableContainers(resolved);
  if (containers.length === 0) return [];
  registerDaemon({
    address: resolved.address,
    repoName: resolved.repoName,
    subsystem: resolved.subsystem,
    repoPath: resolved.repoPath,
    branch: resolved.branch,
    workspaces: [workspace],
    logPath: getServiceLogPath(resolved.repoName, resolved.subsystem),
    startedAt: startedAt ?? new Date(),
    containers: [
      ...new Set([...containers, ...devOpContainerNames(resolved.repoPath)]),
    ],
  });
  return containers;
}

export function claimHealthyService(
  resolved: ResolvedService,
  workspace: string,
  onLine: (line: string) => void = () => {},
): "attached" | "adopted" | "untracked" | "conflict" | "busy" {
  const stack = claimHealthyStack(resolved, workspace);
  if (stack) return stack;
  const settled = settleDaemonRecord(resolved, workspace, onLine);
  if (settled.outcome === "busy") return "busy";
  const existing = settled.record;
  if (existing) {
    if (!sameDaemonIdentity(existing, resolved.repoPath, resolved.branch)) {
      return "untracked";
    }
    attachDaemonOwner(resolved.address, workspace);
    return "attached";
  }
  if (adoptRunningContainers(resolved, workspace).length > 0) return "adopted";
  const holder = settleUntrackedListener(
    resolved,
    workspace,
    onLine,
    `${resolved.address} not started`,
  );
  return holder ?? "untracked";
}

export function findDaemonConflict(
  resolved: Pick<
    ResolvedService,
    "address" | "repoPath" | "branch" | "repoName"
  >,
): ServiceConflictError | null {
  loadDaemonsFromFile();
  const existing = _daemonRegistry.get(resolved.address);
  if (existing) {
    if (sameDaemonIdentity(existing, resolved.repoPath, resolved.branch)) {
      return null;
    }
    return new ServiceConflictError({
      reason: "identity_mismatch",
      address: resolved.address,
      owners: existing.workspaces ?? [],
      running: {
        repoPath: existing.repoPath,
        branch: normalizeBranch(existing.branch),
      },
      requested: {
        repoPath: resolved.repoPath,
        branch: normalizeBranch(resolved.branch),
      },
    });
  }

  const orphans = findOrphanContainers(resolved);
  if (orphans.length === 0) return null;
  if (findAdoptableContainers(resolved, orphans).containers.length > 0) {
    return null;
  }
  return new ServiceConflictError({
    reason: "orphan_containers",
    address: resolved.address,
    owners: [],
    running: {
      repoPath: resolved.repoPath,
      branch: normalizeBranch(resolved.branch),
    },
    requested: {
      repoPath: resolved.repoPath,
      branch: normalizeBranch(resolved.branch),
    },
    orphanContainers: orphans,
  });
}

function canResolveDaemonAddress(d: DaemonRecord): boolean {
  return resolvedRepoPathsOf(d).length > 0;
}

export function daemonsOutsideWorkspaces(): DaemonRecord[] {
  return listDaemons().filter((d) => !canResolveDaemonAddress(d));
}

function resolvedRepoPathsOf(d: DaemonRecord): string[] {
  const paths = new Set<string>();
  const add = (r: ResolvedService | null) => {
    if (r) paths.add(r.repoPath);
  };
  add(resolveService(d.address));
  for (const w of new Set([...(d.workspaces ?? []), ...getActiveWorkspaces()]))
    add(resolveService(d.address, w));
  return [...paths];
}

export type DaemonStaleReason = "repo-path-missing" | "relocated";

export function daemonStaleReason(
  d: DaemonRecord,
  running: Set<string> | null,
  deps: {
    exists?: (p: string) => boolean;
    resolvedPaths?: (d: DaemonRecord) => string[];
    devOpNames?: (repoPath: string) => string[];
  } = {},
): DaemonStaleReason | null {
  if (daemonRootOf(d) === "other") return null;
  const exists = deps.exists ?? fs.existsSync;
  if (!d.repoPath || !exists(d.repoPath)) return "repo-path-missing";
  const now = (deps.resolvedPaths ?? resolvedRepoPathsOf)(d);
  if (now.length === 0 || now.includes(d.repoPath)) return null;
  const candidates = [
    ...(d.containers ?? []),
    ...(deps.devOpNames ?? devOpContainerNames)(d.repoPath),
  ].filter(Boolean);
  if (candidates.length === 0) return "relocated";
  if (!running) return null;
  return candidates.some((c) => running.has(c)) ? null : "relocated";
}

export function isDaemonVerifiablyDead(
  d: DaemonRecord,
  running: Set<string> | null = isOpctlAvailable()
    ? new Set(listRunningOpctlContainers().map((c) => c.base))
    : null,
): boolean {
  if (!running) return false;
  const opctlCandidates = [
    ...(d.containers ?? []),
    ...devOpContainerNames(d.repoPath),
  ].filter(Boolean);
  if (opctlCandidates.length === 0) return false;
  return ![...opctlCandidates, d.repoName].some((c) => running.has(c));
}

export function pruneDeadDaemons(): string[] {
  const daemons = listDaemons();
  if (daemons.length === 0) return [];
  const running = isOpctlAvailable()
    ? new Set(listRunningOpctlContainers().map((c) => c.base))
    : null;
  return pruneAgainst(daemons, running);
}

export async function pruneDeadDaemonsAsync(
  onPruned?: (address: string, why: "unresolved" | "stale" | "dead") => void,
): Promise<string[]> {
  const daemons = listDaemons();
  if (daemons.length === 0) return [];
  return pruneAgainst(daemons, await runningContainerBasesAsync(), onPruned);
}

export async function runningContainerBasesAsync(): Promise<Set<string> | null> {
  return (await isOpctlAvailableAsync())
    ? new Set((await listRunningOpctlContainersAsync()).map((c) => c.base))
    : null;
}

function pruneAgainst(
  daemons: DaemonRecord[],
  running: Set<string> | null,
  onPruned?: (address: string, why: "unresolved" | "stale" | "dead") => void,
): string[] {
  const pruned: string[] = [];
  for (const d of daemons) {
    try {
      const root = daemonRootOf(d);
      if (root === "other") continue;
      if (root === "here" && !canResolveDaemonAddress(d)) {
        unregisterDaemon(d.address);
        pruned.push(d.address);
        onPruned?.(d.address, "unresolved");
        continue;
      }
      if (daemonStaleReason(d, running)) {
        unregisterDaemon(d.address);
        pruned.push(d.address);
        onPruned?.(d.address, "stale");
        continue;
      }
      if (isDaemonVerifiablyDead(d, running)) {
        unregisterDaemon(d.address);
        pruned.push(d.address);
        onPruned?.(d.address, "dead");
      }
    } catch {
      /* empty */
    }
  }
  return pruned;
}

export function resolveService(
  address: string,
  workspaceName?: string,
): ResolvedService | null {
  const ws = workspaceName
    ? getWorkspaceByName(workspaceName)
    : getActiveWorkspace();
  if (!ws) return null;
  const catalog = readCatalog();
  const listed = resolveListedService(address, ws, catalog);
  if (listed) return listed;
  const candidates = address.includes("/")
    ? []
    : aliasCandidates(address, ws, catalog);
  if (candidates.length === 1)
    return resolveListedService(candidates[0], ws, catalog);
  return candidates.length ? null : resolveStackService(address, ws.name);
}

type NamedWorkspace = { name: string; config: WorkspaceConfig };

function aliasCandidates(
  alias: string,
  ws: NamedWorkspace,
  catalog: ServiceCatalog,
): string[] {
  if (alias.includes("/") || catalog[alias]) return [];
  const services = new Set<string>();
  const stackRepos = new Set<string>();
  for (const s of listWorkspaceServices(ws.config, catalog, ws.name)) {
    if (s.subsystem === alias) services.add(s.address);
    const manifest = readManifest(s.repoPath);
    if (manifest?.compose && manifestStackName(manifest, s.repoName) === alias)
      stackRepos.add(s.repoName);
  }
  const withService = new Set(
    [...services].map((a) => parseAddress(a, catalog).repoName),
  );
  return [
    ...services,
    ...[...stackRepos].filter((r) => !withService.has(r)),
  ].sort();
}

function namedWorkspace(workspaceName?: string): NamedWorkspace | null {
  return workspaceName
    ? getWorkspaceByName(workspaceName)
    : getActiveWorkspace();
}

export function serviceAliasCandidates(
  alias: string,
  workspaceName?: string,
): string[] {
  const ws = namedWorkspace(workspaceName);
  if (!ws) return [];
  const catalog = readCatalog();
  if (resolveListedService(alias, ws, catalog)) return [];
  return aliasCandidates(alias, ws, catalog);
}

export function canonicalServiceAddress(
  address: string,
  workspaceName?: string,
): string {
  const candidates = serviceAliasCandidates(address, workspaceName);
  if (candidates.length > 1) {
    const ws = namedWorkspace(workspaceName)?.name;
    throw new Error(
      `"${address}" is ambiguous${ws ? ` in project "${ws}"` : ""}: ${candidates.join(", ")}; name one of them`,
    );
  }
  return candidates[0] ?? address;
}

function resolveListedService(
  address: string,
  ws: NamedWorkspace,
  catalog: ServiceCatalog,
): ResolvedService | null {
  let resolved = resolveServiceSource(address, ws.name, ws.config, catalog);

  if (!resolved && !address.includes("/")) {
    const subAddrs = Object.keys(ws.config.services).filter((a) =>
      a.startsWith(`${address}/`),
    );
    if (subAddrs.length > 0) {
      const first = resolveServiceSource(
        subAddrs[0],
        ws.name,
        ws.config,
        catalog,
      );
      const entry = first
        ? readManifest(first.repoPath)?.entrypoint
        : undefined;
      const chosen =
        entry && subAddrs.includes(`${address}/${entry}`)
          ? `${address}/${entry}`
          : subAddrs[0];
      resolved = resolveServiceSource(chosen, ws.name, ws.config, catalog);
    }
  }
  if (!resolved) return null;

  if (resolved.subsystem === resolved.repoName) {
    const manifest = readManifest(resolved.repoPath);
    const serviceKeys = Object.keys(manifest?.services ?? {});
    if (!serviceKeys.includes(resolved.subsystem)) {
      if (serviceKeys.length === 1) {
        return { ...resolved, subsystem: serviceKeys[0] };
      }
      if (manifest?.entrypoint && serviceKeys.includes(manifest.entrypoint)) {
        return { ...resolved, subsystem: manifest.entrypoint };
      }
    }
  }

  return resolved;
}

export function getWorkspaceServices(
  workspaceName?: string,
): ResolvedService[] {
  const ws = workspaceName
    ? getWorkspaceByName(workspaceName)
    : getActiveWorkspace();
  if (!ws) return [];
  const catalog = readCatalog();
  return listWorkspaceServices(ws.config, catalog, ws.name);
}

function commandDefToString(cmdDef: CommandDef): string {
  return typeof cmdDef === "string" ? cmdDef : cmdDef.cmd;
}

function isLegacyOpctlKillCommand(cmdString: string): boolean {
  return /^opctl\s+kill\s*$/.test(cmdString.trim());
}

function inferOpctlContainerName(resolved: ResolvedService): string {
  return resolved.repoName || path.basename(resolved.repoPath);
}

function ownsRepoContainers(
  resolved: Pick<ResolvedService, "address" | "repoPath" | "subsystem">,
): boolean {
  if (!resolved.address.includes("/")) return true;
  const manifest = readManifest(resolved.repoPath);
  const serviceKeys = Object.keys(manifest?.services ?? {});
  if (serviceKeys.length <= 1) return true;
  const entry = manifest?.entrypoint;
  if (!entry) return true;
  return resolved.subsystem === entry;
}

function spawnContainerCandidates(
  resolved: Pick<
    ResolvedService,
    "address" | "repoPath" | "subsystem" | "repoName"
  >,
): string[] {
  const declared = devOpContainerNames(resolved.repoPath);
  if (ownsRepoContainers(resolved)) return declared;
  return declared.filter(
    (n) =>
      n === resolved.subsystem ||
      n === `${resolved.repoName}-${resolved.subsystem}` ||
      n.endsWith(`-${resolved.subsystem}`),
  );
}

function resolveOpctlDownTargets(resolved: ResolvedService): string[] {
  if (!isOpctlAvailable()) return [];
  ensureDaemonRegistryLoaded();
  const repoWide = ownsRepoContainers(resolved);
  const candidates = new Set<string>(
    [
      ...(_daemonRegistry.get(resolved.address)?.containers ?? []),
      ...devOpContainerNames(resolved.repoPath),
      resolved.repoName,
    ].filter(Boolean),
  );
  if (repoWide) {
    for (const [addr, rec] of _daemonRegistry) {
      if (
        addr === resolved.repoName ||
        addr.startsWith(`${resolved.repoName}/`)
      ) {
        for (const c of rec.containers ?? []) candidates.add(c);
      }
    }
  }
  const targets = new Set<string>();
  const otherRepos = Object.keys(readCatalog()).filter(
    (r) => r !== resolved.repoName,
  );
  const claimedByOther = (base: string): boolean =>
    otherRepos.some((o) => base === o || base.startsWith(`${o}-`));
  const subsystemAffine = (base: string): boolean =>
    base === resolved.subsystem ||
    base === `${resolved.repoName}-${resolved.subsystem}` ||
    base.endsWith(`-${resolved.subsystem}`);
  for (const c of listRunningOpctlContainers()) {
    const matched =
      candidates.has(c.base) ||
      c.base === resolved.repoName ||
      (c.base.startsWith(`${resolved.repoName}-`) && !claimedByOther(c.base));
    if (!matched) continue;
    if (!repoWide && !subsystemAffine(c.base)) continue;
    targets.add(c.base);
  }
  return [...targets];
}

export function hasRunningOpctlContainers(resolved: ResolvedService): boolean {
  return resolveOpctlDownTargets(resolved).length > 0;
}

export function rewriteLegacyOpctlKillCommandForContainer(
  command: string,
  cmdString: string,
  containerName: string,
  onLine?: (line: string) => void,
): string {
  if (command !== "down" || !isLegacyOpctlKillCommand(cmdString)) {
    return cmdString;
  }

  const rewritten = `opctl container delete --label container-name=${shellQuote(containerName)}`;
  onLine?.(
    `legacy "opctl kill" mapped to opctl container delete for ${containerName}`,
  );
  return rewritten;
}

function rewriteLegacyOpctlKillCommand(
  command: string,
  cmdString: string,
  resolved: ResolvedService,
  onLine?: (line: string) => void,
): string {
  return rewriteLegacyOpctlKillCommandForContainer(
    command,
    cmdString,
    inferOpctlContainerName(resolved),
    onLine,
  );
}

function isOpctlContainerDownCommand(cmd: string): boolean {
  return /\bopctl\s+container\s+down\b/i.test(cmd);
}

function opctlDownBasesFromCommand(cmd: string): string[] {
  const bases: string[] = [];
  for (const part of cmd.split(/;|&&/)) {
    const m = part.match(/opctl\s+container\s+down\s+(\S+)/i);
    if (!m) continue;
    bases.push(m[1].replace(/^['"]|['"]$/g, ""));
  }
  return bases;
}

export function shouldDetachServiceCommand(
  command: string,
  cmdDef: CommandDef,
): boolean {
  if (command === "down" || command === "setup") return false;
  const starts = command === "up" || command === "restart";
  return typeof cmdDef === "string" ? starts : (cmdDef.detachable ?? starts);
}

export function isInteractiveServiceCommand(cmdDef: CommandDef): boolean {
  return typeof cmdDef === "string" ? false : (cmdDef.interactive ?? false);
}

export function resolveServiceRuntime(command: string): "daemon" | "tab" {
  if (command !== "up" && command !== "restart") return "daemon";
  if (process.env.DEN_FORCE_TABS === "1") return "tab";
  if (process.env.DEN_FORCE_TABS === "0") return "daemon";
  return readUserConfig().cli_tabs ? "tab" : "daemon";
}

export interface RunCommandOptions {
  address: string;
  command: string;
  onLine: (line: string) => void;
  onClose: (exitCode: number) => void;
  env?: NodeJS.ProcessEnv;
  runtime?: "daemon" | "tab";
  workspace?: string;
  force?: boolean;
  onServiceExit?: (exitCode: number) => void;
  secretEnv?: Record<string, string>;
  explicit?: boolean;
  onDownOutcome?: (outcome: DownOutcome) => void;
  restartStep?: "up" | "after-adopt";
  folder?: { dir: string; command: string };
  ownRun?: string;
}

export type DownOutcome =
  | "stopped"
  | "already-exited"
  | "nothing-recorded"
  | "unstoppable";

function downGraceMs(): number {
  const raw = process.env.DEN_DOWN_GRACE_MS;
  const ms = raw === undefined ? NaN : Number(raw);
  return Number.isFinite(ms) && ms >= 0 ? ms : 3000;
}

type GroupRecord = DaemonRecord & { pgid: number; pgidStartedAt: string };

export function groupOf(
  d: Pick<DaemonRecord, "pgidLinuxStart"> & {
    pgid: number;
    pgidStartedAt: string;
  },
): RecordedProcessGroup {
  return {
    pgid: d.pgid,
    startedAt: d.pgidStartedAt,
    ...(isLinuxStart(d.pgidLinuxStart) ? { linuxStart: d.pgidLinuxStart } : {}),
  };
}

function isLinuxStart(v: unknown): v is LinuxStart {
  const o = v as Partial<LinuxStart> | null | undefined;
  return (
    !!o &&
    typeof o === "object" &&
    typeof o.ticks === "string" &&
    typeof o.bootId === "string"
  );
}

function hasProcessGroup(d: DaemonRecord | undefined): d is GroupRecord {
  return !!d && typeof d.pgid === "number" && !!d.pgidStartedAt;
}

async function stopDaemonProcessGroup(
  record: GroupRecord,
  onLine: (line: string) => void,
): Promise<DownOutcome> {
  const result = await stopProcessGroup(groupOf(record), downGraceMs());
  switch (result.outcome) {
    case "stopped":
      onLine(
        `stopped ${record.address}: process group ${record.pgid} (${result.signal})`,
      );
      unregisterDaemon(record.address);
      return "stopped";
    case "gone":
      onLine(
        `${record.address} had already exited (process group ${record.pgid})`,
      );
      unregisterDaemon(record.address);
      return "already-exited";
    case "reused":
      onLine(
        `${record.address} had already exited: ${result.detail}; left it alone`,
      );
      unregisterDaemon(record.address);
      return "already-exited";
    case "survived":
      onLine(
        `Warning: could not stop ${record.address}: process group ${record.pgid} survived SIGKILL (pids ${result.members.join(", ")})`,
      );
      return "unstoppable";
    case "error":
      onLine(`Warning: could not stop ${record.address}: ${result.detail}`);
      return "unstoppable";
  }
}

function repoServiceRecords(repo: string, except: string): DaemonRecord[] {
  return listDaemons().filter(
    (d) =>
      d.address !== except &&
      d.address.startsWith(`${repo}/`) &&
      daemonRootOf(d) !== "other",
  );
}

const DOWN_RANK: Record<DownOutcome, number> = {
  "nothing-recorded": 0,
  "already-exited": 1,
  stopped: 2,
  unstoppable: 3,
};

async function downEach(
  addresses: string[],
  options: RunCommandOptions,
): Promise<{ outcome: DownOutcome; exitCode: number }> {
  let outcome: DownOutcome = "nothing-recorded";
  let exitCode = 0;
  for (const address of addresses) {
    let own: DownOutcome | null = null;
    const code = await new Promise<number>((resolve) => {
      runServiceCommand({
        ...options,
        address,
        command: "down",
        onDownOutcome: (o) => {
          own = o;
        },
        onClose: resolve,
      });
    });
    const o: DownOutcome = own ?? (code === 0 ? "stopped" : "unstoppable");
    if (DOWN_RANK[o] > DOWN_RANK[outcome]) outcome = o;
    exitCode = Math.max(exitCode, code);
  }
  return { outcome, exitCode };
}

function isLegacyRecord(d: DaemonRecord): boolean {
  return (
    !hasProcessGroup(d) &&
    !(d.containers?.length ?? 0) &&
    devOpContainerNames(d.repoPath).length === 0
  );
}

export function settledDaemonRecord(
  resolved: ResolvedService,
  workspace: string,
  onLine: (line: string) => void,
): DaemonRecord | undefined {
  return settleDaemonRecord(resolved, workspace, onLine).record;
}

function settleDaemonRecord(
  resolved: ResolvedService,
  workspace: string,
  onLine: (line: string) => void,
): {
  record: DaemonRecord | undefined;
  outcome: "adopted" | "dropped" | "busy" | null;
} {
  reconcileDaemonAddress(resolved);
  const record = findDaemonByAddress(resolved.address);
  if (!record || !isLegacyRecord(record)) return { record, outcome: null };
  const outcome = settleLegacyRecord(record, resolved, workspace, onLine);
  return { record: findDaemonByAddress(resolved.address), outcome };
}

function serviceProcessFacts(
  resolved: ResolvedService,
  workspace: string,
): { port: number | null; upCommand: string | null; plain: boolean } {
  const manifest = readManifest(resolved.repoPath);
  const svc = manifest?.services?.[resolved.subsystem] as
    | { port?: unknown; health?: { local?: { url?: string } } }
    | undefined;
  const upDef = manifest
    ? effectiveLocalCommands(
        manifest,
        resolved.subsystem,
        resolved.repoName,
        workspace,
      )["up"]
    : undefined;
  const upCommand = upDef ? commandDefToString(upDef) : null;
  const port = servicePort({
    port: svc?.port,
    healthUrl: svc?.health?.local?.url ?? null,
    upCommand,
  });
  const plain =
    !!upCommand &&
    !manifest?.compose &&
    devOpContainerNames(resolved.repoPath).length === 0;
  return { port, upCommand, plain };
}

function settleUntrackedListener(
  resolved: ResolvedService,
  workspace: string,
  onLine: (line: string) => void,
  then: string,
): "adopted" | "busy" | null {
  const facts = serviceProcessFacts(resolved, workspace);
  if (!facts.plain || !facts.port) return null;
  const verdict = adoptLegacyProcess({
    repoPath: resolved.repoPath,
    port: facts.port,
    upCommand: null,
  });
  if (verdict.kind === "adopted") {
    registerDaemon({
      address: resolved.address,
      repoName: resolved.repoName,
      subsystem: resolved.subsystem,
      repoPath: resolved.repoPath,
      branch: resolved.branch,
      workspaces: [workspace],
      logPath: getServiceLogPath(resolved.repoName, resolved.subsystem),
      startedAt: new Date(),
      containers: [],
    });
    updateDaemonProcessGroup(resolved.address, verdict.group);
    onLine(
      `adopted the running process (pid ${verdict.pid}, port ${facts.port}) for ${resolved.address}: it runs in ${resolved.repoPath}`,
    );
    return "adopted";
  }
  if (!verdict.busy) return null;
  onLine(
    `Warning: ${busyListenerText(verdict.busy, resolved.repoPath, resolved.address)}; ${then}`,
  );
  return "busy";
}

function settleLegacyRecord(
  record: DaemonRecord,
  resolved: ResolvedService,
  workspace: string,
  onLine: (line: string) => void,
): "adopted" | "dropped" | "busy" {
  const { port, upCommand } = serviceProcessFacts(resolved, workspace);
  const verdict = adoptLegacyProcess({
    repoPath: record.repoPath,
    pid: typeof record.pid === "number" ? record.pid : undefined,
    port,
    upCommand,
  });
  if (verdict.kind === "adopted") {
    updateDaemonProcessGroup(record.address, verdict.group);
    onLine(
      `adopted pre-dev.37 process (pid ${verdict.pid}` +
        (verdict.port ? `, port ${verdict.port}` : "") +
        `) for ${record.address}`,
    );
    return "adopted";
  }
  onLine(
    `Warning: ${record.address} was recorded before 0.3.0-dev.37 and ` +
      (verdict.busy
        ? "its port is held by a process that is not its up"
        : `nothing running is it (no process on its port in ${record.repoPath}` +
          (typeof record.pid === "number"
            ? `, pid ${record.pid} not its up`
            : "") +
          ")") +
      "; dropped the record, nothing was signalled",
  );
  if (verdict.busy)
    onLine(
      `Warning: ${busyListenerText(verdict.busy, record.repoPath, record.address)}`,
    );
  unregisterDaemon(record.address);
  return verdict.busy ? "busy" : "dropped";
}

function restartAsDownThenUp(
  options: RunCommandOptions,
  logPath: string | undefined,
): RunCommandResult {
  let tail: ChildProcess | null = null;
  let stopTail = false;
  const proxy = new EventEmitter() as unknown as ChildProcess;
  (proxy as unknown as { kill: (s?: NodeJS.Signals) => boolean }).kill = (
    signal,
  ) => {
    stopTail = true;
    try {
      tail?.kill?.(signal);
    } catch {
      /* empty */
    }
    return true;
  };
  runServiceCommand({
    ...options,
    command: "down",
    force: true,
    onDownOutcome: undefined,
    onServiceExit: undefined,
    onClose: (code) => {
      if (code !== 0) {
        options.onClose(code);
        return;
      }
      const up = runServiceCommand({
        ...options,
        command: "up",
        restartStep:
          options.restartStep === "after-adopt" ? "after-adopt" : "up",
      });
      tail = up.proc;
      if (stopTail) {
        try {
          tail?.kill?.("SIGTERM");
        } catch {
          /* empty */
        }
      }
    },
  });
  return { proc: proxy, detachable: true, interactive: false, logPath };
}

export interface RunCommandResult {
  proc: ChildProcess;
  detachable: boolean;
  interactive: boolean;
  logPath?: string;
  tab?: {
    terminalApp: "iterm2" | "terminal";
    tabId: string;
  };
}

function repoStartedFallback(
  resolved: ResolvedService,
  command: string,
  workspace: string | undefined,
): { address?: string; note: string } | null {
  const repoEntry = resolveService(resolved.repoName, workspace);
  if (!repoEntry || repoEntry.subsystem === resolved.subsystem) return null;
  const manifest = readManifest(resolved.repoPath);
  if (!manifest) return null;
  const project = requireProject(workspace);
  if (
    effectiveLocalCommands(
      manifest,
      resolved.subsystem,
      resolved.repoName,
      project,
    )["up"]
  )
    return null;
  const repoCommands = effectiveLocalCommands(
    manifest,
    repoEntry.subsystem,
    resolved.repoName,
    project,
  );
  if (!repoCommands["up"]) return null;
  if (command === "up")
    return {
      address: resolved.repoName,
      note: `${resolved.address} has no up of its own; running ${resolved.repoName}'s up, which starts it`,
    };
  return command === "down"
    ? {
        note:
          `${resolved.address} has no down of its own; it is stopped by ${resolved.repoName}'s down. ` +
          `Run \`${product().cli} down ${resolved.repoName}\` (that stops every service it starts; agents: service_down).`,
      }
    : {
        note:
          `${resolved.address} has no ${command} of its own; it is started by ${resolved.repoName}'s up. ` +
          `Run \`${product().cli} ${command} ${resolved.repoName}\` (that reaches every service it starts; agents: service_${command}).`,
      };
}

function spawningAddress(
  address: string,
  command: string,
  workspace?: string,
): string | null {
  const p = previewServiceCommand(address, command, workspace);
  return p.kind === "run" || p.kind === "via-repo" ? p.address : null;
}

export function previewServiceSecretEnv(
  address: string,
  command: string,
  workspace?: string,
): { address: string; service: string[]; compose: string[] } | null {
  if (!startsService(command)) return null;
  const target = spawningAddress(address, command, workspace);
  const resolved = target ? resolveService(target, workspace) : null;
  if (!resolved) return null;
  const manifest = readManifest(resolved.repoPath);
  const service = Object.keys(
    manifest?.services?.[resolved.subsystem]?.secret_env ?? {},
  ).sort();
  const declared = manifest?.services?.[resolved.subsystem]?.commands?.local;
  const synthesized =
    manifest?.compose && !declared?.[command]
      ? composeCommands(
          manifest,
          resolved.subsystem,
          resolved.repoName,
          requireProject(workspace),
        )[command]
      : undefined;
  const compose = synthesized
    ? Object.keys(manifest?.compose?.secret_env ?? {}).sort()
    : [];
  if (!service.length && !compose.length) return null;
  return { address: resolved.address, service, compose };
}

export type ServiceSecretEnvResult =
  | { ok: true; secretEnv: Record<string, string> }
  | { ok: false; message: string };

export async function prepareServiceSecretEnv(
  address: string,
  command: string,
  workspace?: string,
  provider: () => SecretsProvider = getSecretsProvider,
): Promise<ServiceSecretEnvResult> {
  if (!startsService(command)) return { ok: true, secretEnv: {} };
  const target = spawningAddress(address, command, workspace);
  const resolved = target ? resolveService(target, workspace) : null;
  if (!resolved) return { ok: true, secretEnv: {} };
  let spec: SecretEnvSpec | undefined;
  try {
    spec = serviceSecretEnvSpec(resolved);
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  if (!secretEnvKeys(spec).length) return { ok: true, secretEnv: {} };
  const r = await resolveSecretEnv(spec, provider(), resolved.address);
  if (r.ok) rememberSecretValues(Object.values(r.env));
  return r.ok
    ? { ok: true, secretEnv: r.env }
    : { ok: false, message: r.message };
}

export type ServiceCommandPreview =
  | { kind: "run"; address: string; note?: string }
  | { kind: "via-repo"; address: string; note: string }
  | { kind: "nothing"; address: string; note: string }
  | { kind: "error"; address: string; note: string };

export function previewUpSettle(
  address: string,
  workspace?: string,
): ServiceCommandPreview | null {
  const resolved = resolveService(address, workspace);
  if (!resolved) return null;
  const record = findDaemonByAddress(resolved.address);
  const legacy = !!record && isLegacyRecord(record);
  if (record && !legacy) return null;
  const facts = serviceProcessFacts(resolved, requireProject(workspace));
  if (!facts.upCommand) return null;
  if (!legacy && (!facts.plain || !facts.port)) return null;
  const verdict = adoptLegacyProcess({
    repoPath: resolved.repoPath,
    pid: legacy && typeof record.pid === "number" ? record.pid : undefined,
    port: facts.port,
    upCommand: legacy ? facts.upCommand : null,
  });
  const what = legacy ? "a pre-dev.37 record" : "no record";
  if (verdict.kind === "adopted")
    return {
      kind: "nothing",
      address,
      note:
        `${resolved.address} (${what}): would adopt pid ${verdict.pid}` +
        (verdict.port ? ` (port ${verdict.port})` : "") +
        ", nothing started",
    };
  if (verdict.busy)
    return {
      kind: "error",
      address,
      note:
        verdict.busy.reason === "outside"
          ? `${resolved.address} (${what}): port ${verdict.busy.port} held outside the repo: would not start`
          : `${resolved.address} (${what}): port ${verdict.busy.port} held by pid ${verdict.busy.pid} in Den's own process group: would not start`,
    };
  if (!legacy) return null;
  return {
    kind: "run",
    address,
    note: `${resolved.address} (${what}): would drop the record (nothing running), then start it`,
  };
}

export function previewServiceCommand(
  address: string,
  command: string,
  workspace?: string,
): ServiceCommandPreview {
  const resolved = resolveService(address, workspace);
  if (!resolved) {
    const candidates = serviceAliasCandidates(address, workspace);
    const project = workspace ?? getFocusedWorkspaceName();
    return {
      kind: "error",
      address,
      note:
        (project
          ? `service "${address}" not found in project "${project}"`
          : `service "${address}" not found: name a project`) +
        (candidates.length > 1
          ? `; it is ambiguous: ${candidates.join(", ")}`
          : ""),
    };
  }
  if (resolved.stack) return { kind: "run", address };
  const manifest = readManifest(resolved.repoPath);
  const own = manifest
    ? effectiveLocalCommands(
        manifest,
        resolved.subsystem,
        resolved.repoName,
        requireProject(workspace),
      )
    : {};
  if (own[command] || (command === "restart" && own["up"]))
    return { kind: "run", address };
  const viaRepo = repoStartedFallback(resolved, command, workspace);
  if (viaRepo?.address)
    return { kind: "via-repo", address: viaRepo.address, note: viaRepo.note };
  if (viaRepo)
    return command === "down"
      ? { kind: "nothing", address, note: viaRepo.note }
      : { kind: "error", address, note: viaRepo.note };
  if (command === "down") {
    const record = findDaemonByAddress(resolved.address);
    if (hasProcessGroup(record)) return { kind: "run", address };
    if (
      !address.includes("/") &&
      repoServiceRecords(resolved.repoName, resolved.address).length > 0
    )
      return { kind: "run", address };
    return {
      kind: "nothing",
      address,
      note: "no down command: nothing to stop",
    };
  }
  return {
    kind: "error",
    address,
    note: `command "${command}" not found for service "${address}"`,
  };
}

function setValues(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === "string" && value) out[key] = value;
  }
  return out;
}

export function runServiceCommand(
  options: RunCommandOptions,
): RunCommandResult {
  const {
    address,
    command,
    onLine,
    onClose,
    env: optionEnv,
    onServiceExit,
    force = false,
  } = options;
  const runtime = options.runtime ?? "daemon";
  const workspace = requireProject(options.workspace);

  const { sharedEnv, env } = commandServiceEnv(optionEnv);
  const tabEnv = setValues(sharedEnv);

  const dummy = (): RunCommandResult => ({
    proc: new EventEmitter() as unknown as ChildProcess,
    detachable: false,
    interactive: false,
  });

  const closeAsync = (code: number): void => {
    setImmediate(() => onClose(code));
  };
  const resolved = resolveService(address, workspace);
  if (!resolved) {
    const candidates = serviceAliasCandidates(address, workspace);
    onLine(
      `Error: service "${address}" not found in catalog or project "${workspace}"` +
        (candidates.length > 1
          ? `; it is ambiguous: ${candidates.join(", ")}`
          : ""),
    );
    closeAsync(1);
    return dummy();
  }
  const { repoPath, subsystem } = resolved;
  if (resolved.stack)
    return runStackCommand(resolved.stack, { ...options, workspace, env });
  const held = runHolding(resolved.address);
  if (held && held.id !== options.ownRun) {
    onLine(
      `Error: ${resolved.address} is running from ${held.agent}'s worktree until ${new Date(held.endsAt).toISOString()}; "${command}" is refused until that run ends`,
    );
    closeAsync(1);
    return dummy();
  }
  const folder = command === "up" ? options.folder : undefined;
  reconcileDaemonAddress(resolved);
  const explicit = options.explicit ?? true;
  const reportDown = (outcome: DownOutcome): void =>
    options.onDownOutcome?.(outcome);
  const unstoppableExit = (): number => (explicit ? 1 : 0);

  const downWithoutCommand = (why: string): RunCommandResult => {
    const serviceRecords = address.includes("/")
      ? []
      : repoServiceRecords(resolved.repoName, resolved.address);
    if (serviceRecords.length > 0) {
      void downEach(
        serviceRecords.map((d) => d.address),
        options,
      ).then(({ outcome, exitCode }) => {
        const own = findDaemonByAddress(resolved.address);
        if (own) unregisterDaemon(own.address);
        reportDown(outcome);
        onClose(exitCode);
      });
      return dummy();
    }
    const record = settledDaemonRecord(resolved, workspace, onLine);
    if (hasProcessGroup(record)) {
      void stopDaemonProcessGroup(record, onLine).then((outcome) => {
        reportDown(outcome);
        onClose(outcome === "unstoppable" ? unstoppableExit() : 0);
      });
      return dummy();
    }
    if (record && !isDaemonVerifiablyDead(record)) {
      onLine(
        `Warning: ${record.address} is recorded as running, but ${product().cli} kept no process for it ` +
          `(started before 0.3.0-dev.37) and it has no down command; ` +
          `stop it by its process (${product().cli} has dropped its record)`,
      );
      unregisterDaemon(record.address);
      reportDown("unstoppable");
      closeAsync(unstoppableExit());
      return dummy();
    }
    if (record) unregisterDaemon(record.address);
    onLine(`nothing to stop (${why})`);
    reportDown("nothing-recorded");
    closeAsync(0);
    return dummy();
  };

  const refusal = placementRefusal(
    resolved.address,
    servicePlacement(readManifest(repoPath), subsystem, "local"),
    (e) => isProductionEnv(e) === true,
    command,
  );
  if (refusal) {
    onLine(refusal);
    closeAsync(command === "down" ? 0 : 1);
    return dummy();
  }

  const upSettle =
    command === "up" ? settleDaemonRecord(resolved, workspace, onLine) : null;
  if (upSettle?.outcome === "busy") {
    onLine(`${resolved.address} not started: its port is in use`);
    closeAsync(1);
    return dummy();
  }

  if (command === "up" || command === "restart") {
    let existing = findDaemonByAddress(resolved.address);
    if (existing && isDaemonVerifiablyDead(existing)) {
      onLine(
        `stale daemon record for ${resolved.address} — no running containers; starting fresh`,
      );
      unregisterDaemon(resolved.address);
      existing = undefined;
    }
    if (folder && (existing || findDaemonConflict(resolved))) {
      onLine(`Error: ${resolved.address} is already running; not starting it`);
      closeAsync(1);
      return dummy();
    }
    if (
      existing &&
      sameDaemonIdentity(existing, resolved.repoPath, resolved.branch)
    ) {
      attachDaemonOwner(resolved.address, workspace);
      const owners = findDaemonByAddress(resolved.address)?.workspaces ?? [
        workspace,
      ];
      onLine(
        command === "restart"
          ? `restarting the running instance (shared) — owners: [${owners.join(", ")}] at ${resolved.repoPath}`
          : `already running (shared) — owners: [${owners.join(", ")}] at ${resolved.repoPath}`,
      );
      if (command === "up") {
        closeAsync(0);
        return dummy();
      }
      const coOwners = activeDaemonOwners({ workspaces: owners }).filter(
        (w) => w !== workspace,
      );
      if (coOwners.length > 0) {
        onLine(
          `Warning: restarting a shared instance — this interrupts [${coOwners.join(", ")}]`,
        );
      }
    } else {
      const conflict = findDaemonConflict(resolved);
      if (conflict) {
        onLine(`Error: ${conflict.message}`);
        closeAsync(1);
        return dummy();
      }
      const adopted = folder ? [] : adoptRunningContainers(resolved, workspace);
      if (adopted.length > 0) {
        onLine(
          `adopted already-running containers (${adopted.join(", ")}) — owners: [${workspace}] at ${resolved.repoPath}`,
        );
        if (command === "up") {
          closeAsync(0);
          return dummy();
        }
      } else if (command === "up" && !upSettle?.outcome) {
        const holder = settleUntrackedListener(
          resolved,
          workspace,
          onLine,
          `${resolved.address} not started`,
        );
        if (holder === "adopted" && folder) {
          closeAsync(1);
          return dummy();
        }
        if (holder === "adopted") {
          if (options.restartStep === "up") {
            onLine(`restarting the adopted process for ${resolved.address}`);
            return restartAsDownThenUp(
              { ...options, restartStep: "after-adopt" },
              getServiceLogPath(resolved.repoName, resolved.subsystem),
            );
          }
          closeAsync(0);
          return dummy();
        }
        if (holder === "busy") {
          closeAsync(1);
          return dummy();
        }
      }
    }
  }

  if (command === "down" && !force) {
    const existing = findDaemonByAddress(resolved.address);
    const owners = activeDaemonOwners(existing);
    if (owners.length > 0 && !owners.includes(workspace)) {
      onLine(
        `project "${workspace}" does not own running "${resolved.address}" (owners: [${owners.join(", ")}]) — use \`--force\` to stop it anyway`,
      );
      closeAsync(0);
      return dummy();
    }
    if (owners.length > 1 && owners.includes(workspace)) {
      detachDaemonOwner(resolved.address, workspace);
      const remaining = owners.filter((w) => w !== workspace);
      onLine(
        `detached project "${workspace}" — still running for [${remaining.join(", ")}]`,
      );
      closeAsync(0);
      return dummy();
    }
  }
  if (command === "down") settledDaemonRecord(resolved, workspace, onLine);

  if (command === "down") {
    const targets = resolveOpctlDownTargets(resolved);
    if (targets.length > 0) {
      const downCmd = targets
        .map((name) => `opctl container down ${shellQuote(name)} --force`)
        .join("; ");
      onLine(`opctl container down: ${targets.join(", ")}`);
      const proc = spawnStreaming(
        downCmd,
        [],
        env,
        onLine,
        (exitCode) => {
          unregisterDaemon(resolved.address);
          const existing = lookupTab(resolved.address);
          if (existing) {
            try {
              closeTab(existing.tabId, existing.terminalApp);
              forgetTab(resolved.address);
            } catch {
              /* empty */
            }
          }
          if (exitCode !== 0) {
            const remaining = resolveOpctlDownTargets(resolved);
            if (remaining.length === 0) {
              onLine(
                `opctl exited ${exitCode} but the containers are stopped — down succeeded`,
              );
              onClose(0);
              return;
            }
            onLine(
              `opctl container down failed (exit ${exitCode}); falling back to docker for: ${remaining.join(", ")}`,
            );
            const { stopped, failed } = forceStopOpctlContainers(remaining);
            for (const name of stopped) onLine(`docker rm -f ${name}`);
            if (failed.length > 0) {
              onLine(`docker fallback failed for: ${failed.join(", ")}`);
            } else if (resolveOpctlDownTargets(resolved).length === 0) {
              onLine(
                "docker fallback stopped remaining containers — down succeeded",
              );
              onClose(0);
              return;
            }
          }
          onClose(exitCode);
        },
        fs.existsSync(repoPath) ? repoPath : undefined,
        false,
      );
      return { proc, detachable: false, interactive: false };
    }
  }

  const manifest = readManifest(repoPath);
  if (!manifest) {
    if (command === "down") {
      return downWithoutCommand(
        `no matching opctl containers; no manifest at ${repoPath}`,
      );
    }
    onLine(`Error: could not read ${product().manifestYml} in ${repoPath}`);
    closeAsync(1);
    return dummy();
  }

  const svcCommands = effectiveLocalCommands(
    manifest,
    subsystem,
    resolved.repoName,
    workspace,
  );
  let cmdDef = Object.prototype.hasOwnProperty.call(svcCommands, command)
    ? svcCommands[command]
    : undefined;
  const requestedCmdDef = cmdDef;

  if (!cmdDef && command === "restart") {
    const downDef = svcCommands["down"];
    const upDef = svcCommands["up"];
    if (upDef && (!downDef || runtime !== "tab")) {
      return restartAsDownThenUp(
        options,
        getServiceLogPath(resolved.repoName, resolved.subsystem),
      );
    }
    if (downDef && upDef) {
      const downCmd = rewriteLegacyOpctlKillCommand(
        "down",
        commandDefToString(downDef),
        resolved,
      );
      const upCmd = commandDefToString(upDef);
      cmdDef = `${downCmd} && ${upCmd}`;
    }
  }

  if (folder) cmdDef = folder.command;

  if (!cmdDef) {
    const viaRepo = repoStartedFallback(resolved, command, workspace);
    if (viaRepo?.address) {
      onLine(viaRepo.note);
      return runServiceCommand({ ...options, address: viaRepo.address });
    }
    if (viaRepo) {
      onLine(command === "down" ? viaRepo.note : `Error: ${viaRepo.note}`);
      closeAsync(command === "down" ? 0 : 1);
      return dummy();
    }
    if (command === "down") {
      return downWithoutCommand("no running opctl containers, no down command");
    }
    onLine(
      `Error: command "${command}" not found for service "${address}" (subsystem "${subsystem}") in local environment`,
    );
    closeAsync(1);
    return dummy();
  }

  const cmdString =
    folder?.command ??
    rewriteLegacyOpctlKillCommand(
      command,
      commandDefToString(cmdDef),
      resolved,
      onLine,
    );
  const runDir = folder?.dir ?? repoPath;

  let secretEnv: Record<string, string> = {};
  if (startsService(command)) {
    let declared: string[];
    try {
      declared = secretEnvKeys(serviceSecretEnvSpec(resolved));
    } catch (e) {
      onLine(`Error: ${(e as Error).message}`);
      closeAsync(1);
      return dummy();
    }
    const missing = declared.filter((k) => !options.secretEnv?.[k]);
    if (missing.length) {
      onLine(
        `Error: ${resolved.address} declares secret_env ${missing.join(", ")}, which were not resolved; not starting it`,
      );
      closeAsync(1);
      return dummy();
    }
    secretEnv = Object.fromEntries(
      declared.map((k) => [k, options.secretEnv?.[k] as string]),
    );
  }
  const hasSecrets = Object.keys(secretEnv).length > 0;
  const runEnv: NodeJS.ProcessEnv = { ...env, ...secretEnv };
  if (hasSecrets && runtime === "tab" && startsService(command))
    onLine(
      `${resolved.address} has secret_env: running as a daemon, not in a tab, to keep the values out of the tab's shell`,
    );
  const useTab = runtime === "tab" && !hasSecrets && !folder;

  if (command === "down" && isOpctlContainerDownCommand(cmdString)) {
    const bases = [
      ...new Set([
        ...opctlDownBasesFromCommand(cmdString),
        ...(ownsRepoContainers(resolved) ? [resolved.repoName] : []),
      ]),
    ];
    const running = listRunningOpctlContainers()
      .map((c) => c.base)
      .filter((base) => bases.includes(base));
    if (running.length === 0) {
      onLine(
        `nothing to stop (no running opctl containers for ${bases.join(", ")})`,
      );
      unregisterDaemon(resolved.address);
      closeAsync(0);
      return dummy();
    }
    onLine(
      `opctl container down (manifest): ${running.join(", ")} — using docker-resilient path`,
    );
    const { stopped, failed } = forceStopOpctlContainers(running);
    for (const name of stopped) onLine(`docker rm -f ${name}`);
    if (failed.length > 0) {
      onLine(`docker stop failed for: ${failed.join(", ")}`);
      closeAsync(1);
      return dummy();
    }
    unregisterDaemon(resolved.address);
    closeAsync(0);
    return dummy();
  }

  const detachable = shouldDetachServiceCommand(command, cmdDef);
  const interactive = isInteractiveServiceCommand(cmdDef);

  if (interactive) {
    const proc = spawnInteractive(cmdString, runEnv, onClose, repoPath);
    return { proc, detachable: false, interactive: true };
  }

  const closeExistingTab = (): void => {
    const existing = lookupTab(resolved.address);
    if (!existing) return;
    try {
      closeTab(existing.tabId, existing.terminalApp);
      forgetTab(resolved.address);
    } catch (error) {
      onLine(`Warning: ${(error as Error).message}`);
    }
  };

  const openCommandInTab = (commandToOpen: string): RunCommandResult => {
    try {
      const terminalApp = resolveTerminalApp(readUserConfig().terminal);
      const tab = openTab({
        cmd: commandToOpen,
        cwd: repoPath,
        label: resolved.address,
        terminalApp,
        env: tabEnv,
      });
      recordTab(resolved.address, {
        ...tab,
        cwd: repoPath,
        command: commandToOpen,
      });
      onLine(
        `-> opened ${tab.terminalApp === "iterm2" ? "iTerm2" : "Terminal"} tab for ${resolved.address}`,
      );
      closeAsync(0);
      return {
        proc: new EventEmitter() as unknown as ChildProcess,
        detachable: false,
        interactive: false,
        tab,
      };
    } catch (error) {
      onLine(`Error: ${(error as Error).message}`);
      closeAsync(1);
      return dummy();
    }
  };

  if (useTab && command === "up") {
    return openCommandInTab(cmdString);
  }

  if (useTab && command === "restart") {
    closeExistingTab();
    if (requestedCmdDef) return openCommandInTab(cmdString);

    const downDef = svcCommands["down"];
    const upDef = svcCommands["up"];
    if (downDef && upDef) {
      const downCmd = rewriteLegacyOpctlKillCommand(
        "down",
        commandDefToString(downDef),
        resolved,
      );
      const upCmd = commandDefToString(upDef);
      const proc = spawnStreaming(
        downCmd,
        [],
        env,
        onLine,
        (exitCode) => {
          if (exitCode !== 0) {
            onClose(exitCode);
            return;
          }
          const result = openCommandInTab(upCmd);
          void result;
        },
        repoPath,
        false,
      );
      return { proc, detachable: false, interactive: false };
    }
  }

  const logPath = detachable
    ? getServiceLogPath(resolved.repoName, resolved.subsystem)
    : undefined;
  if (detachable && logPath) {
    onLine(`→ log: ${logPath}`);
  }

  const preSpawnContainers =
    detachable && logPath && command !== "down" && isOpctlAvailable()
      ? listRunningOpctlContainers()
      : null;
  if (detachable && logPath && command !== "down") {
    registerDaemon({
      address: resolved.address,
      repoName: resolved.repoName,
      subsystem: resolved.subsystem,
      repoPath: resolved.repoPath,
      branch: resolved.branch,
      workspaces: [workspace],
      logPath,
      startedAt: new Date(),
      containers: spawnContainerCandidates(resolved),
    });
  }

  const wrappedOnClose = (exitCode: number) => {
    if (command === "down") {
      const remaining = resolveOpctlDownTargets(resolved);
      let sweptClean = false;
      if (remaining.length > 0) {
        onLine(
          `down left running opctl containers — stopping via docker: ${remaining.join(", ")}`,
        );
        const { stopped, failed } = forceStopOpctlContainers(remaining);
        for (const name of stopped) onLine(`docker rm -f ${name}`);
        if (failed.length > 0) {
          onLine(`docker stop failed for: ${failed.join(", ")}`);
          onClose(1);
          return;
        }
        sweptClean = true;
      }
      const effective = exitCode === 0 || sweptClean ? 0 : exitCode;
      const record = findDaemonByAddress(resolved.address);
      if (effective === 0 && hasProcessGroup(record)) {
        void stopDaemonProcessGroup(record, onLine).then((outcome) => {
          closeExistingTab();
          onClose(outcome === "unstoppable" ? unstoppableExit() : 0);
        });
        return;
      }
      if (effective === 0) {
        unregisterDaemon(resolved.address);
        closeExistingTab();
      }
      onClose(effective);
      return;
    }
    if (preSpawnContainers) {
      updateDaemonContainers(
        resolved.address,
        diffSpawnedContainers(preSpawnContainers, listRunningOpctlContainers()),
      );
    }
    onClose(exitCode);
  };

  let recorded: RecordedProcessGroup | null = null;
  const recordGroup =
    detachable && logPath && command !== "down"
      ? (pid: number) => {
          recorded = recordProcessGroup(pid);
          if (recorded) updateDaemonProcessGroup(resolved.address, recorded);
        }
      : null;
  const serviceExited = (exitCode: number): void => {
    const rec: RecordedProcessGroup | null = recorded;
    const state = rec ? (processGroupStateSync(rec)?.state ?? null) : null;
    const now = findDaemonByAddress(resolved.address);
    const action = failedStartCleanup(exitCode, rec, state, now);
    if (action === "unregister") unregisterDaemon(resolved.address);
    else if (action === "clear-group")
      clearDaemonProcessGroup(resolved.address);
    onServiceExit?.(exitCode);
  };
  const proc = recordGroup
    ? spawnStreaming(
        cmdString,
        [],
        runEnv,
        onLine,
        wrappedOnClose,
        runDir,
        detachable,
        logPath,
        serviceExited,
        recordGroup,
      )
    : spawnStreaming(
        cmdString,
        [],
        runEnv,
        onLine,
        wrappedOnClose,
        runDir,
        detachable,
        logPath,
        onServiceExit,
      );
  return { proc, detachable, interactive: false, logPath };
}

export function failedStartCleanup(
  exitCode: number,
  rec: RecordedProcessGroup | null,
  groupState: string | null,
  now: { pgid?: number; containers?: unknown[] } | undefined,
): "unregister" | "clear-group" | "keep" {
  if (exitCode === 0 || !now) return "keep";
  const ours = rec
    ? groupState === "gone" && now.pgid === rec.pgid
    : now.pgid === undefined;
  if (!ours) return "keep";
  return (now.containers?.length ?? 0) ? "clear-group" : "unregister";
}

export async function checkWorkspaceHealth(): Promise<ServiceHealthResult[]> {
  return checkCatalogHealth();
}

export interface ServiceListEntry extends ServiceHealthResult {
  commandsAvailable: string[];
}

export async function listServices(
  workspaceName?: string,
): Promise<ServiceListEntry[]> {
  const ws = workspaceName
    ? getWorkspaceByName(workspaceName)
    : getActiveWorkspace();
  if (!ws) return [];
  const catalog = readCatalog();
  const services = listWorkspaceServices(ws.config, catalog, ws.name).filter(
    (s) => repoHasRuntime(s.repoPath),
  );
  const healthResults = await Promise.all(
    services.map((s) => checkServiceHealth(s)),
  );

  return healthResults.map((h, i) => {
    const resolved = services[i];
    let commandsAvailable: string[] = [];
    try {
      const manifest = readManifest(resolved.repoPath);
      commandsAvailable = manifest
        ? Object.keys(
            effectiveLocalCommands(
              manifest,
              resolved.subsystem,
              resolved.repoName,
              ws.name,
            ),
          )
        : [];
    } catch {
      /* empty */
    }

    return {
      ...h,
      commandsAvailable,
    };
  });
}
