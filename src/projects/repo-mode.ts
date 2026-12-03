import * as fs from "fs";
import { product } from "../shared/product.js";
import type { WorkspacesFile } from "../shared/types/index.js";
import type { StackConfig } from "./stacks/types.js";
import {
  needsGhRepair,
  readCatalog,
  resolveRepoCloneSource,
  upsertCatalogEntry,
} from "./environment-manager/catalog.js";
import { githubOrgFor } from "./environment-manager/workspace-org.js";
import {
  ensureManagedServiceClone,
  SAFE_BRANCH_RE,
} from "./environment-manager/workspace-manager.js";
import {
  readWorkspacesFile,
  writeWorkspacesFile,
} from "./environment-manager/workspaces.js";

export type RepoMode = "managed" | "dev-managed";

export interface RepoModeChange {
  workspace: string;
  repo: string;
  mode: RepoMode;
  branch?: string;
  path?: string;
  addIfMissing?: boolean;
  repoOf?: (serviceKey: string) => string;
}

export interface RepoModeResult {
  keys: string[];
  added: boolean;
  mode: RepoMode;
  branch?: string;
  path?: string;
  cloned?: string;
}

export interface RepoModeIO {
  read: () => WorkspacesFile;
  write: (f: WorkspacesFile) => void;
  exists: (p: string) => boolean;
  clone: (repo: string, branch: string, workspace: string) => string;
}

export function branchProblem(branch: string): string | null {
  return branch &&
    branch.length <= 200 &&
    SAFE_BRANCH_RE.test(branch) &&
    !branch.startsWith("-") &&
    !branch.includes("..") &&
    !branch.endsWith("/")
    ? null
    : `"${branch}" is not a branch name: use letters, digits, ".", "_", "/" and "-", not starting with "-" and without ".."`;
}

export function applyRepoMode(
  file: WorkspacesFile,
  c: RepoModeChange,
): RepoModeResult {
  const ws = file.workspaces[c.workspace];
  if (!ws) throw new Error(`there is no project "${c.workspace}"`);
  const branch = c.mode === "managed" ? (c.branch ?? "main") : undefined;
  const bad = branch === undefined ? null : branchProblem(branch);
  if (bad) throw new Error(bad);
  if (c.mode === "dev-managed" && !c.path)
    throw new Error(`dev-managed needs the path of your checkout of ${c.repo}`);
  ws.services ??= {};
  const services = ws.services;
  const repoOf = c.repoOf ?? ((k: string) => k.split("/")[0]!);
  let keys = Object.keys(services).filter((k) => repoOf(k) === c.repo);
  const added = keys.length === 0;
  if (added) {
    if (!c.addIfMissing)
      throw new Error(
        `"${c.repo}" is not in project "${c.workspace}": add it first (repo_add, or the Services page's Add repo)`,
      );
    keys = [c.repo];
  }
  for (const k of keys) {
    const keepOff = services[k]?.autostart === false;
    services[k] = {
      mode: c.mode,
      ...(c.mode === "dev-managed" ? { path: c.path } : {}),
      ...(branch !== undefined ? { branch } : {}),
      ...(keepOff ? { autostart: false } : {}),
    };
  }
  return {
    keys,
    added,
    mode: c.mode,
    ...(branch !== undefined ? { branch } : {}),
    ...(c.mode === "dev-managed" ? { path: c.path } : {}),
  };
}

export function switchRepoMode(
  c: RepoModeChange,
  io: RepoModeIO = defaultRepoModeIO(),
): RepoModeResult {
  if (c.mode === "dev-managed" && c.path && !io.exists(c.path))
    throw new Error(
      `No local checkout found at ${c.path}: clone it there first, or use \`${product().cli} register\` for a custom path`,
    );
  const file = io.read();
  const r = applyRepoMode(file, c);
  if (r.branch === undefined) {
    io.write(file);
    return r;
  }
  let cloned: string;
  try {
    cloned = io.clone(c.repo, r.branch, c.workspace);
  } catch (e) {
    throw new Error(
      `${c.repo}: could not clone branch ${r.branch}: ${(e as Error).message.split("\n")[0]}. ` +
        `Nothing changed. Check that the branch exists, then run \`${product().cli} setup ${c.repo} -w ${c.workspace}\`.`,
    );
  }
  io.write(file);
  return { ...r, cloned };
}

export function cloneManagedRepo(
  repo: string,
  branch: string,
  workspace: string,
): string {
  const catalog = readCatalog();
  const entry = catalog[repo];
  if (!entry) throw new Error(`Den's catalog has no repo "${repo}"`);
  const slug = resolveRepoCloneSource(repo, catalog, () =>
    githubOrgFor(workspace),
  );
  if (needsGhRepair(entry, slug))
    upsertCatalogEntry(repo, { ...entry, gh: slug });
  return ensureManagedServiceClone(repo, slug, branch);
}

export function defaultRepoModeIO(): RepoModeIO {
  return {
    read: readWorkspacesFile,
    write: writeWorkspacesFile,
    exists: (p) => fs.existsSync(p),
    clone: cloneManagedRepo,
  };
}

export function stacksOfRepo(
  stacks: Record<string, StackConfig>,
  repo: string,
): string[] {
  return Object.values(stacks)
    .filter((s) => s.repo === repo)
    .map((s) => s.name);
}
