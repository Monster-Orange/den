import {
  migrateWorkspaceKeys,
  resolveWorkspaceKey,
  workspaceNameRefusal,
  workspaceSlug,
} from "../workspace-name.js";
import * as fs from "fs";
import { writeFileAtomic } from "../atomic-write.js";
import { reservedWorkspaceError } from "../agents/server-agent.js";
import * as path from "path";
import * as yaml from "yaml";
import type {
  WorkspacesFile,
  WorkspaceConfig,
  ServiceCatalog,
  ResolvedService,
  WorkspaceServiceEntry,
  RawManifest,
} from "../types/index.js";
import { readManifest } from "../manifest/read-manifest.js";
import { depService } from "../manifest/deps.js";
import { getDistRoot } from "../paths.js";
import { readCatalog } from "./catalog.js";
import { auditConfig, callerName } from "../config-audit.js";
import { noteLinksSeen } from "../hub/hub-links-seen.js";

import { product } from "../product.js";
import { claimWorkspacesRoot, workspacesRootFor } from "./workspaces-root.js";
const ROOT = getDistRoot();
const WORKSPACES_PATH = path.join(ROOT, "config", "local", "workspaces.yml");
function ownWorkspaceNames(): string[] {
  try {
    const raw = yaml.parse(fs.readFileSync(WORKSPACES_PATH, "utf-8")) as {
      workspaces?: Record<string, unknown>;
    } | null;
    return Object.keys(raw?.workspaces ?? {});
  } catch {
    return [];
  }
}

function ownWorkspacesRoot(): string {
  const dirName = `${product().workspacesDir}`;
  try {
    return workspacesRootFor(ROOT, dirName, ownWorkspaceNames());
  } catch {
    return path.join(ROOT, "..", dirName);
  }
}

export const DEN_WORKSPACES_DIR = ownWorkspacesRoot();

export function claimOwnWorkspacesRoot(): {
  dir: string;
  leftBehind: string[];
} {
  return claimWorkspacesRoot(
    ROOT,
    `${product().workspacesDir}`,
    ownWorkspaceNames(),
  );
}
export const DEN_SERVICES_DIR = path.join(ROOT, `${product().servicesDir}`);

export function readManifestAnyBranch(
  repoName: string,
  primaryPath: string,
): RawManifest | null {
  const primary = readManifest(primaryPath);
  if (primary) return primary;

  const managedDir = path.join(DEN_SERVICES_DIR, repoName);
  try {
    const branches = fs.readdirSync(managedDir, { withFileTypes: true });
    for (const b of branches) {
      if (!b.isDirectory()) continue;
      const m = readManifest(path.join(managedDir, b.name));
      if (m) return m;
    }
  } catch {
    /* empty */
  }

  const sibling = readManifest(path.join(ROOT, "..", repoName));
  if (sibling) return sibling;

  return null;
}

const DEFAULT_FILE: WorkspacesFile = {
  active: ["default"],
  focus: "default",
  workspaces: {
    default: { services: {} },
  },
};

export function normalizeMode(mode: unknown): "dev-managed" | "managed" {
  if (mode === "linked" || mode === "dev-managed") return "dev-managed";
  if (typeof mode === "string" && /^([a-z][a-z0-9-]*-)?managed$/.test(mode))
    return "managed";
  return (mode ?? "dev-managed") as "dev-managed" | "managed";
}

export function normalizeWorkspacesFileShape(parsed: {
  active?: string | string[];
  focus?: string;
  workspaces?: Record<string, WorkspaceConfig>;
}): { file: WorkspacesFile; changed: boolean } {
  let changed = false;
  const mig = migrateWorkspaceKeys(
    parsed.workspaces && typeof parsed.workspaces === "object"
      ? parsed.workspaces
      : {},
  );
  const workspaces = mig.workspaces;
  if (mig.moved.size) {
    changed = true;
    for (const [from, to] of mig.moved) {
      const cfg = workspaces[to];
      const old = path.join(DEN_WORKSPACES_DIR, from);
      if (cfg && !cfg.directory && fs.existsSync(old))
        workspaces[to] = { ...cfg, directory: old };
    }
    const to = (n: string) => mig.moved.get(n) ?? n;
    if (typeof parsed.active === "string") parsed.active = to(parsed.active);
    else if (Array.isArray(parsed.active))
      parsed.active = parsed.active.map((n) =>
        typeof n === "string" ? to(n) : n,
      );
    if (typeof parsed.focus === "string") parsed.focus = to(parsed.focus);
  }

  let active: string[];
  if (typeof parsed.active === "string") {
    active = parsed.active ? [parsed.active] : [];
    changed = true;
  } else if (Array.isArray(parsed.active)) {
    active = parsed.active.filter((n): n is string => typeof n === "string");
    if (active.length !== parsed.active.length) changed = true;
  } else {
    active = [];
    changed = true;
  }

  const existing = active.filter((n) => Boolean(workspaces[n]));
  if (existing.length !== active.length) changed = true;
  active = existing;

  if (active.length === 0) {
    if (workspaces.default) {
      active = ["default"];
    } else {
      const first = Object.keys(workspaces)[0];
      if (first) active = [first];
    }
    changed = true;
  }

  let focus = typeof parsed.focus === "string" ? parsed.focus : undefined;
  if (!focus || !active.includes(focus)) {
    focus = active[0];
    changed = true;
  }

  return {
    file: { active, focus, workspaces },
    changed,
  };
}

let migrationWriteFailed = false;

function persistNormalizedIfNeeded(
  file: WorkspacesFile,
  changed: boolean,
): void {
  if (!changed || migrationWriteFailed) return;
  try {
    writeWorkspacesFile(file);
  } catch {
    migrationWriteFailed = true;
  }
}

export function readWorkspacesFile(): WorkspacesFile {
  try {
    const raw = fs.readFileSync(WORKSPACES_PATH, "utf-8");
    const parsedRaw = yaml.parse(raw) as unknown;
    if (!parsedRaw || typeof parsedRaw !== "object") {
      return structuredClone(DEFAULT_FILE);
    }
    const parsed = parsedRaw as {
      active?: string | string[];
      focus?: string;
      workspaces?: Record<string, WorkspaceConfig>;
    };
    if (!parsed.workspaces || typeof parsed.workspaces !== "object") {
      parsed.workspaces = {};
    }
    for (const [k, ws] of Object.entries(parsed.workspaces)) {
      if (!ws || typeof ws !== "object")
        parsed.workspaces[k] = { services: {} } as WorkspaceConfig;
      else if (!ws.services || typeof ws.services !== "object")
        ws.services = {};
    }
    for (const ws of Object.values(parsed.workspaces ?? {})) {
      for (const entry of Object.values(
        ws.services ?? {},
      ) as WorkspaceServiceEntry[]) {
        (entry as { mode: string }).mode = normalizeMode(entry.mode);
      }
    }
    const { file, changed } = normalizeWorkspacesFileShape(parsed);
    persistNormalizedIfNeeded(file, changed);
    return file;
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT")
      return structuredClone(DEFAULT_FILE);
    throw err;
  }
}

export function normalizeWorkspaceServices(
  config: WorkspaceConfig,
  catalog: ServiceCatalog,
): WorkspaceConfig {
  const services = config.services ?? {};
  const bareRepos = new Set<string>();
  const subsystemsByRepo = new Map<string, string[]>();
  for (const key of Object.keys(services)) {
    const { repoName } = parseAddress(key, catalog);
    if (key === repoName) {
      bareRepos.add(repoName);
    } else if (key.startsWith(`${repoName}/`)) {
      const list = subsystemsByRepo.get(repoName) ?? [];
      list.push(key);
      subsystemsByRepo.set(repoName, list);
    }
  }

  let changed = false;
  const next: Record<string, WorkspaceServiceEntry> = { ...services };
  for (const [repo, keys] of subsystemsByRepo) {
    const hasBare = bareRepos.has(repo);
    if (keys.length < 2 && !hasBare) continue;
    const ref = hasBare ? services[repo] : services[keys[0]];
    const sameConfig = keys.every(
      (k) =>
        services[k].mode === ref.mode &&
        (services[k].path ?? "") === (ref.path ?? "") &&
        (services[k].branch ?? "") === (ref.branch ?? ""),
    );
    if (!sameConfig) continue;
    const autostartOff =
      (hasBare && services[repo].autostart === false) ||
      keys.some((k) => services[k].autostart === false);
    for (const k of keys) delete next[k];
    next[repo] = {
      mode: ref.mode,
      ...(ref.path ? { path: ref.path } : {}),
      ...(ref.branch ? { branch: ref.branch } : {}),
      ...(autostartOff ? { autostart: false } : {}),
    };
    changed = true;
  }

  return changed ? { ...config, services: next } : config;
}

export function noAutostartRepos(
  config: WorkspaceConfig,
  catalog: ServiceCatalog,
): Set<string> {
  const off = new Set<string>();
  for (const [key, entry] of Object.entries(config.services ?? {})) {
    if (entry.autostart === false) {
      off.add(parseAddress(key, catalog).repoName);
    }
  }
  return off;
}

export function writeWorkspacesFile(
  file: WorkspacesFile,
  by: string = callerName(),
): void {
  const dir = path.dirname(WORKSPACES_PATH);
  const before = readRawWorkspaces();
  fs.mkdirSync(dir, { recursive: true });
  let catalog: ServiceCatalog = {};
  try {
    catalog = readCatalog();
  } catch {
    catalog = {};
  }
  const out: WorkspacesFile = {
    ...file,
    workspaces: Object.fromEntries(
      Object.entries(file.workspaces ?? {}).map(([name, ws]) => [
        name,
        normalizeWorkspaceServices(ws, catalog),
      ]),
    ),
  };
  writeFileAtomic(WORKSPACES_PATH, yaml.stringify(out));
  auditWorkspacesWrite(before, out, by);
}

function readRawWorkspaces(): Partial<WorkspacesFile> {
  try {
    const v = yaml.parse(fs.readFileSync(WORKSPACES_PATH, "utf-8")) as unknown;
    return v && typeof v === "object" ? (v as Partial<WorkspacesFile>) : {};
  } catch {
    return {};
  }
}

type LinkLike = { id?: unknown; slug?: unknown; name?: unknown } | undefined;
const linkWords = (l: LinkLike) =>
  l && typeof l === "object" && typeof l.id === "string"
    ? `${typeof l.slug === "string" ? l.slug : l.id} (${l.id})`
    : "none";

function auditWorkspacesWrite(
  before: Partial<WorkspacesFile>,
  after: WorkspacesFile,
  by: string,
): void {
  try {
    const was = (before.workspaces ?? {}) as Record<string, WorkspaceConfig>;
    const now = after.workspaces ?? {};
    const names = [
      ...new Set([...Object.keys(was), ...Object.keys(now)]),
    ].sort();
    const changed: string[] = [];
    for (const ws of names) {
      const a = was[ws];
      const b = now[ws];
      if (!a) changed.push(`+${ws}`);
      else if (!b) changed.push(`-${ws}`);
      else if (JSON.stringify(a) !== JSON.stringify(b)) changed.push(ws);
      const la = linkWords(a?.hub_project as LinkLike);
      const lb = linkWords(b?.hub_project as LinkLike);
      if (la !== lb)
        auditConfig({
          verb: "hub-link",
          detail: `project ${ws}: Hub project ${la} → ${lb}, by ${by}`,
        });
    }
    if (JSON.stringify(before.focus) !== JSON.stringify(after.focus))
      changed.push(`focus ${String(before.focus ?? "none")} → ${after.focus}`);
    if (JSON.stringify(before.active) !== JSON.stringify(after.active))
      changed.push(`active ${JSON.stringify(after.active)}`);
    if (changed.length)
      auditConfig({
        verb: "config-write",
        detail: `workspaces.yml by ${by}: ${changed.join(", ").slice(0, 400)}`,
      });
    noteLinksSeen(was);
    noteLinksSeen(now);
  } catch {
    /* empty */
  }
}

export function resolveWorkspaceDir(
  name: string,
  ws: Pick<WorkspaceConfig, "directory">,
  reposRoot: string,
): string {
  if (ws.directory) return path.resolve(ROOT, ws.directory);
  const gwDir = path.join(DEN_WORKSPACES_DIR, name);
  if (fs.existsSync(gwDir)) return gwDir;
  const legacyDir = path.join(reposRoot, name);
  if (fs.existsSync(legacyDir)) return legacyDir;
  return reposRoot;
}

export function repoFolders(cfg: WorkspaceConfig | undefined): string[] {
  return Object.values(cfg?.services ?? {})
    .map((e) => (e as { path?: string }).path)
    .filter((p): p is string => typeof p === "string" && path.isAbsolute(p));
}

export function conversationFolders(
  name: string,
  cfg: WorkspaceConfig,
  reposRoot: string,
): { under: string[]; exact: string[] } {
  const dir = resolveWorkspaceDir(name, cfg, reposRoot);
  const repos = repoFolders(cfg);
  if (path.resolve(dir) === path.resolve(reposRoot))
    return { under: repos, exact: [dir] };
  return { under: [dir, ...repos], exact: [] };
}

export function getWorkspaceByName(name: string): {
  name: string;
  config: WorkspaceConfig;
} | null {
  const file = readWorkspacesFile();
  const config = file.workspaces[name];
  if (!config) return null;
  return { name, config };
}

export function requireActiveWorkspace(name: string): {
  name: string;
  config: WorkspaceConfig;
} {
  const ws = getWorkspaceByName(name);
  if (!ws) {
    throw new Error(`Project "${name}" does not exist`);
  }
  if (!isWorkspaceActive(name)) {
    throw new Error(
      `Project "${name}" is not active — run \`${product().cli} workspace activate ${name}\` first`,
    );
  }
  return ws;
}

export function getActiveWorkspaces(): string[] {
  return [...readWorkspacesFile().active];
}

export function isWorkspaceActive(name: string): boolean {
  return getActiveWorkspaces().includes(name);
}

export function getFocusedWorkspaceName(): string | null {
  const file = readWorkspacesFile();
  const name =
    process.env.DEN_WORKSPACE_OVERRIDE ?? file.focus ?? file.active[0] ?? null;
  if (!name || !file.workspaces[name]) return null;
  return name;
}

export function getActiveWorkspace(): {
  name: string;
  config: WorkspaceConfig;
} | null {
  const file = readWorkspacesFile();
  const name = getFocusedWorkspaceName();
  if (!name) return null;
  const config = file.workspaces[name];
  if (!config) return null;
  return { name, config };
}

export function getFocusedWorkspace(): {
  name: string;
  config: WorkspaceConfig;
} | null {
  return getActiveWorkspace();
}

export function activateWorkspace(name: string): void {
  const file = readWorkspacesFile();
  if (!file.workspaces[name]) {
    throw new Error(`Project "${name}" does not exist`);
  }
  if (!file.active.includes(name)) {
    file.active.push(name);
  }
  writeWorkspacesFile(file);
}

export function deactivateWorkspace(name: string): void {
  const file = readWorkspacesFile();
  if (!file.active.includes(name)) {
    return;
  }
  file.active = file.active.filter((n) => n !== name);
  if (file.active.length === 0) {
    if (file.workspaces.default) {
      file.active = ["default"];
    } else {
      const first = Object.keys(file.workspaces)[0];
      if (first) file.active = [first];
    }
  }
  if (!file.active.includes(file.focus ?? "")) {
    file.focus = file.active[0];
  }
  writeWorkspacesFile(file);
}

export function setFocusedWorkspace(name: string): void {
  const file = readWorkspacesFile();
  if (!file.workspaces[name]) {
    throw new Error(`Project "${name}" does not exist`);
  }
  if (!file.active.includes(name)) {
    throw new Error(
      `Project "${name}" is not active — run \`${product().cli} workspace activate ${name}\` first`,
    );
  }
  file.focus = name;
  writeWorkspacesFile(file);
}

export function setActiveWorkspace(name: string): void {
  const file = readWorkspacesFile();
  if (!file.workspaces[name]) {
    throw new Error(`Project "${name}" does not exist`);
  }
  if (!file.active.includes(name)) {
    file.active.push(name);
  }
  file.focus = name;
  writeWorkspacesFile(file);
}

export function createWorkspace(
  name: string,
  config: WorkspaceConfig,
  opts: {
    fixtureMade?: boolean;
  } = {},
): string {
  const file = readWorkspacesFile();
  const refusal = workspaceNameRefusal(name, file.workspaces);
  if (refusal) throw new Error(refusal);
  const typed = name.trim();
  const slug = workspaceSlug(typed)!;
  const reserved =
    reservedWorkspaceError(slug) ?? reservedWorkspaceError(typed);
  if (reserved) throw new Error(reserved);
  const { fixture_made: _never, ...rest } = config;
  void _never;
  const record: WorkspaceConfig = {
    ...rest,
    ...(opts.fixtureMade ? { fixture_made: true as const } : {}),
  };
  file.workspaces[slug] = typed === slug ? record : { ...record, name: typed };
  writeWorkspacesFile(file);
  return slug;
}

export function renameWorkspace(slug: string, name: string): void {
  const file = readWorkspacesFile();
  const cfg = file.workspaces[slug];
  if (!cfg) throw new Error(`no project "${slug}"`);
  const others = { ...file.workspaces };
  delete others[slug];
  const typed = String(name ?? "").trim();
  const refusal = workspaceNameRefusal(typed, others);
  if (refusal) throw new Error(refusal);
  if (typed === slug) delete cfg.name;
  else cfg.name = typed;
  writeWorkspacesFile(file);
}

export function deleteWorkspaceConfig(name: string): void {
  const file = readWorkspacesFile();
  delete file.workspaces[name];
  file.active = file.active.filter((n) => n !== name);
  if (file.active.length === 0) {
    if (file.workspaces.default) {
      file.active = ["default"];
    } else {
      const first = Object.keys(file.workspaces)[0];
      if (first) file.active = [first];
    }
  }
  if (!file.focus || !file.active.includes(file.focus)) {
    file.focus = file.active[0];
  }
  writeWorkspacesFile(file);
}

export function parseAddress(
  address: string,
  catalog?: ServiceCatalog,
): { repoName: string; subsystem: string } {
  if (!address.includes("/")) return { repoName: address, subsystem: address };

  if (catalog?.[address]) return { repoName: address, subsystem: address };

  if (catalog) {
    let pos = address.lastIndexOf("/");
    while (pos > 0) {
      const prefix = address.slice(0, pos);
      if (catalog[prefix]) {
        return { repoName: prefix, subsystem: address.slice(pos + 1) };
      }
      pos = address.lastIndexOf("/", pos - 1);
    }
  }

  const slash = address.indexOf("/");
  return {
    repoName: address.slice(0, slash),
    subsystem: address.slice(slash + 1),
  };
}

export function resolveServiceSource(
  address: string,
  _workspaceName: string,
  workspace: WorkspaceConfig,
  catalog: ServiceCatalog,
): ResolvedService | null {
  const { repoName, subsystem } = parseAddress(address, catalog);
  if (!catalog[repoName]) return null;

  const wsEntry = workspace.services[address] ?? workspace.services[repoName];
  if (!wsEntry) return null;

  const { mode } = wsEntry;
  let repoPath: string;
  let branch: string | null = null;

  const reposBranch = workspace.repos?.[repoName];
  if (reposBranch && workspace.directory) {
    repoPath = path.join(ROOT, workspace.directory, repoName);
    branch = reposBranch;
  } else if (mode === "managed") {
    branch = wsEntry.branch ?? "main";
    repoPath = path.join(DEN_SERVICES_DIR, repoName, branch);
  } else {
    repoPath = wsEntry.path ?? "";
    branch = null;
  }

  return { address, repoName, subsystem, repoPath, branch, mode };
}

function expandMonoRepoEntry(resolved: ResolvedService): ResolvedService[] {
  if (resolved.subsystem !== resolved.repoName) {
    return [resolved];
  }

  const manifest = readManifestAnyBranch(resolved.repoName, resolved.repoPath);
  const serviceKeys = Object.keys(manifest?.services ?? {});

  if (serviceKeys.length === 0) {
    return [resolved];
  }

  if (serviceKeys.length === 1) {
    return [{ ...resolved, subsystem: serviceKeys[0] }];
  }

  if (serviceKeys.includes(resolved.repoName)) {
    const rootService = {
      ...resolved,
      address: resolved.repoName,
      subsystem: resolved.repoName,
    };
    const subsystemServices = serviceKeys
      .filter((subsystem) => subsystem !== resolved.repoName)
      .map((subsystem) => ({
        ...resolved,
        address: `${resolved.repoName}/${subsystem}`,
        subsystem,
      }));
    return [rootService, ...subsystemServices];
  }

  return serviceKeys.map((subsystem) => ({
    ...resolved,
    address: `${resolved.repoName}/${subsystem}`,
    subsystem,
  }));
}

export function computeMissingDeps(
  workspace: WorkspaceConfig,
  catalog: ServiceCatalog,
  workspaceName: string,
): Array<{ address: string; missingDeps: string[] }> {
  const expandedServices = listWorkspaceServices(
    workspace,
    catalog,
    workspaceName,
  );

  const existingAddresses = new Set<string>();
  for (const s of expandedServices) {
    existingAddresses.add(s.address);
    existingAddresses.add(s.repoName);
  }

  const result: Array<{ address: string; missingDeps: string[] }> = [];

  for (const resolved of expandedServices) {
    try {
      const manifest = readManifestAnyBranch(
        resolved.repoName,
        resolved.repoPath,
      );
      const deps = manifest?.services?.[resolved.subsystem]?.depends_on ?? [];
      const missingDeps = deps.map(depService).filter((d) => {
        const resolvedDep = resolveDepAddress(
          d,
          catalog,
          workspace,
          workspaceName,
        );
        const { repoName: depRepo } = parseAddress(resolvedDep, catalog);
        return (
          !existingAddresses.has(resolvedDep) && !existingAddresses.has(depRepo)
        );
      });
      if (missingDeps.length > 0)
        result.push({ address: resolved.address, missingDeps });
    } catch {
      /* empty */
    }
  }

  return result;
}

export function resolveDepAddress(
  dep: string,
  catalog: ServiceCatalog,
  workspace: WorkspaceConfig,
  workspaceName: string,
): string {
  if (dep.includes("/")) return dep;
  if (!catalog[dep]) return dep;

  const resolved = resolveServiceSource(dep, workspaceName, workspace, catalog);
  if (!resolved) return dep;

  const manifest = readManifestAnyBranch(resolved.repoName, resolved.repoPath);
  if (!manifest?.entrypoint) return dep;

  const serviceKeys = Object.keys(manifest.services ?? {});
  if (serviceKeys.length <= 1) return dep;

  return `${dep}/${manifest.entrypoint}`;
}

export function listWorkspaceServices(
  workspace: WorkspaceConfig,
  catalog: ServiceCatalog,
  workspaceName: string,
): ResolvedService[] {
  const results: ResolvedService[] = [];
  for (const address of Object.keys(workspace.services)) {
    const resolved = resolveServiceSource(
      address,
      workspaceName,
      workspace,
      catalog,
    );
    if (resolved) {
      results.push(...expandMonoRepoEntry(resolved));
    }
  }
  return results;
}

export function syncJetBrainsWorkspaceSymlinks(wsFile: WorkspacesFile): void {
  for (const [name, ws] of Object.entries(wsFile.workspaces)) {
    const wsDir = path.join(DEN_WORKSPACES_DIR, name);
    try {
      fs.mkdirSync(wsDir, { recursive: true });
    } catch {
      continue;
    }
    const seen = new Set<string>();
    for (const svc of Object.values(
      ws.services ?? {},
    ) as WorkspaceServiceEntry[]) {
      if (svc.mode !== "dev-managed" || !svc.path) continue;
      const target = svc.path;
      if (seen.has(target)) continue;
      seen.add(target);
      if (target.startsWith(wsDir + path.sep) || target === wsDir) continue;
      const linkPath = path.join(wsDir, path.basename(target));
      try {
        const stat = fs.lstatSync(linkPath);
        if (stat.isSymbolicLink()) {
          if (fs.readlinkSync(linkPath) === target) continue;
          fs.unlinkSync(linkPath);
        } else {
          continue;
        }
      } catch {
        /* empty */
      }
      try {
        fs.symlinkSync(target, linkPath);
      } catch {
        /* empty */
      }
    }
  }
}

export function generateVSCodeWorkspace(
  workspaceName: string,
  workspace: WorkspaceConfig,
  catalog: ServiceCatalog,
): string {
  const wsDir = workspace.directory
    ? path.join(ROOT, workspace.directory)
    : path.join(DEN_WORKSPACES_DIR, workspaceName);

  fs.mkdirSync(wsDir, { recursive: true });

  const services = listWorkspaceServices(workspace, catalog, workspaceName);
  const seen = new Set<string>();
  const folders: Array<{ name: string; path: string }> = [];

  for (const svc of services) {
    if (svc.mode !== "dev-managed") continue;
    if (!svc.repoPath || seen.has(svc.repoPath)) continue;
    seen.add(svc.repoPath);

    const insideWs =
      svc.repoPath === wsDir || svc.repoPath.startsWith(wsDir + path.sep);

    folders.push({
      name: svc.repoName,
      path: insideWs ? path.relative(wsDir, svc.repoPath) : svc.repoPath,
    });
  }

  const outPath = path.join(wsDir, `${workspaceName}.code-workspace`);
  writeFileAtomic(outPath, JSON.stringify({ folders }, null, 2) + "\n");
  return outPath;
}

export const workspaceBinKey = (ws: string, id: string) =>
  `workspaces.${ws}.agents.runtimes.${id}.bin`;

export function workspaceRuntimeBin(
  ws: string,
  id: string,
  read: () => WorkspacesFile = readWorkspacesFile,
): unknown {
  try {
    const rts = read().workspaces[ws]?.agents?.runtimes;
    if (!rts || typeof rts !== "object") return undefined;
    const block = (rts as Record<string, unknown>)[id];
    if (block === undefined || block === null) return undefined;
    if (typeof block !== "object" || Array.isArray(block))
      return {
        why: `${workspaceBinKey(ws, id).replace(/\.bin$/, "")} must be a mapping ({ bin: <absolute path> })`,
      };
    return (block as { bin?: unknown }).bin;
  } catch {
    return undefined;
  }
}

export function setWorkspaceRuntimeBin(
  ws: string,
  id: string,
  bin: string | null,
): void {
  const file = readWorkspacesFile();
  const cfg = file.workspaces[ws];
  if (!cfg) throw new Error(`project "${ws}" does not exist`);
  const agents = { ...(cfg.agents ?? {}) };
  const runtimes = { ...(agents.runtimes ?? {}) };
  if (bin === null) delete runtimes[id];
  else runtimes[id] = { ...(runtimes[id] ?? {}), bin };
  if (Object.keys(runtimes).length) agents.runtimes = runtimes;
  else delete agents.runtimes;
  const next = { ...cfg };
  if (Object.keys(agents).length) next.agents = agents;
  else delete next.agents;
  file.workspaces[ws] = next;
  writeWorkspacesFile(file);
}

export const workspacePermissionKey = (ws: string) =>
  `workspaces.${ws}.agents.permission`;

export function workspaceAgentPermission(
  ws: string,
  read: () => WorkspacesFile = readWorkspacesFile,
): unknown {
  try {
    return read().workspaces[ws]?.agents?.permission ?? undefined;
  } catch {
    return undefined;
  }
}

export function workspacesOverridingAgentMode(
  read: () => WorkspacesFile = readWorkspacesFile,
): string[] {
  try {
    return Object.entries(read().workspaces ?? {})
      .filter(([, w]) => w?.agents?.permission != null)
      .map(([ws]) => ws)
      .sort();
  } catch {
    return [];
  }
}

export function workspaceHubToolsRestart(
  ws: string,
  install: boolean,
  read: () => WorkspacesFile = readWorkspacesFile,
): boolean {
  try {
    const v = read().workspaces[ws]?.agents?.hub_tools_restart;
    return typeof v === "boolean" ? v : install;
  } catch {
    return install;
  }
}

export function workspaceMcpServersRaw(
  ws: string,
  read: () => WorkspacesFile = readWorkspacesFile,
): unknown {
  try {
    return read().workspaces[ws]?.agents?.mcp_servers ?? undefined;
  } catch {
    return undefined;
  }
}

export function workspaceEntryRaw(
  ws: string,
  read: () => WorkspacesFile = readWorkspacesFile,
): unknown {
  try {
    return read().workspaces[ws] ?? undefined;
  } catch {
    return undefined;
  }
}

export function workspaceEventFeedsRaw(
  ws: string,
  read: () => WorkspacesFile = readWorkspacesFile,
): unknown {
  try {
    return read().workspaces[ws]?.agents?.event_feeds ?? undefined;
  } catch {
    return undefined;
  }
}

export function setWorkspaceMcpServers(
  ws: string,
  servers: { name: string; url: string; bearer?: string }[],
): void {
  const file = readWorkspacesFile();
  const cfg = file.workspaces[ws];
  if (!cfg) throw new Error(`project "${ws}" does not exist`);
  const agents = { ...(cfg.agents ?? {}) };
  if (servers.length) agents.mcp_servers = servers;
  else delete agents.mcp_servers;
  const next = { ...cfg };
  if (Object.keys(agents).length) next.agents = agents;
  else delete next.agents;
  file.workspaces[ws] = next;
  writeWorkspacesFile(file);
}

export function setWorkspaceEventFeeds(
  ws: string,
  feeds: Record<string, unknown>[],
): void {
  const file = readWorkspacesFile();
  const cfg = file.workspaces[ws];
  if (!cfg) throw new Error(`project "${ws}" does not exist`);
  const agents = { ...(cfg.agents ?? {}) };
  if (feeds.length) agents.event_feeds = feeds;
  else delete agents.event_feeds;
  const next = { ...cfg };
  if (Object.keys(agents).length) next.agents = agents;
  else delete next.agents;
  file.workspaces[ws] = next;
  writeWorkspacesFile(file);
}

export function setWorkspaceAgentPermission(
  ws: string,
  intent: string | null,
): void {
  const file = readWorkspacesFile();
  const cfg = file.workspaces[ws];
  if (!cfg) throw new Error(`project "${ws}" does not exist`);
  const agents = { ...(cfg.agents ?? {}) };
  if (intent === null) delete agents.permission;
  else agents.permission = intent;
  const next = { ...cfg };
  if (Object.keys(agents).length) next.agents = agents;
  else delete next.agents;
  file.workspaces[ws] = next;
  writeWorkspacesFile(file);
}

export function resolveWorkspaceInput(input: string): string {
  try {
    return resolveWorkspaceKey(input, readWorkspacesFile().workspaces) ?? input;
  } catch {
    return input;
  }
}
