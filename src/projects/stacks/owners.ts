import { spawnSync } from "child_process";
import * as fs from "fs";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import * as path from "path";
import { getReposRoot } from "../../shared/den-config.js";
import { readCatalog } from "../../shared/environment-manager/catalog.js";
import {
  getActiveWorkspaces,
  getWorkspaceByName,
  listWorkspaceServices,
} from "../../shared/environment-manager/workspaces.js";
import { ServiceConflictError } from "../../shared/environment-manager/service-runner.js";
import { readManifest } from "../manifest/read-manifest.js";
import { manifestStackName, readStacks } from "./config.js";
import { isPrimary } from "./manifest-commands.js";
import { resolveStackNamespace } from "./namespace.js";
import { projectName } from "./render.js";
import { stackDir, type StackContext } from "./runtime.js";
import { loadStackContext } from "./status.js";
import type { StackConfig } from "./types.js";

export interface StackCheckout {
  repoPath: string;
  branch: string | null;
}

interface OwnersRecord extends StackCheckout {
  project: string;
  workspaces: string[];
}

export interface StackOwnerDeps {
  active?: () => string[];
  namespaceOf?: (workspace: string) => string | null;
  holds?: (workspace: string, stack: string) => boolean;
  running?: (project: string) => boolean | null;
}

export function stackRefcounted(
  ctx: StackContext,
): ctx is StackContext & { denWorkspace: string } {
  return !!ctx.denWorkspace && ctx.namespaceSource !== "env";
}

function ownersFile(ctx: StackContext, s: StackConfig): string {
  return path.join(stackDir(ctx, s), "owners.json");
}

function readRecord(ctx: StackContext, s: StackConfig): OwnersRecord | null {
  try {
    const raw = JSON.parse(
      fs.readFileSync(ownersFile(ctx, s), "utf-8"),
    ) as Partial<OwnersRecord>;
    if (typeof raw.repoPath !== "string" || !Array.isArray(raw.workspaces))
      return null;
    return {
      project: projectName(s.name, ctx.workspace),
      repoPath: raw.repoPath,
      branch: typeof raw.branch === "string" ? raw.branch : null,
      workspaces: raw.workspaces.filter(
        (w): w is string => typeof w === "string",
      ),
    };
  } catch {
    return null;
  }
}

function writeRecord(
  ctx: StackContext,
  s: StackConfig,
  rec: OwnersRecord,
): void {
  const file = ownersFile(ctx, s);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeFileAtomic(file, JSON.stringify(rec, null, 2) + "\n");
}

export function forgetStackOwners(ctx: StackContext, s: StackConfig): void {
  try {
    fs.unlinkSync(ownersFile(ctx, s));
  } catch {
    /* empty */
  }
}

export function stackCheckout(
  workspace: string,
  s: StackConfig,
): StackCheckout {
  const repoPath = s.repoPath ?? path.join(getReposRoot(), s.repo);
  let branch: string | null = null;
  try {
    const ws = getWorkspaceByName(workspace);
    if (ws)
      branch =
        listWorkspaceServices(ws.config, readCatalog(), ws.name).find(
          (svc) => svc.repoPath === repoPath,
        )?.branch ?? null;
  } catch {
    /* empty */
  }
  return { repoPath, branch };
}

const same = (a: StackCheckout, b: StackCheckout): boolean =>
  a.repoPath === b.repoPath && (a.branch ?? null) === (b.branch ?? null);

function composeRunning(project: string): boolean | null {
  const r = spawnSync(
    "docker",
    ["ps", "-q", "--filter", `label=com.docker.compose.project=${project}`],
    { encoding: "utf-8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"] },
  );
  if (r.error || r.status !== 0) return null;
  return (r.stdout ?? "").trim().length > 0;
}

const defaultDeps: Required<StackOwnerDeps> = {
  active: getActiveWorkspaces,
  namespaceOf: (w) => {
    try {
      return resolveStackNamespace(w).namespace;
    } catch {
      return null;
    }
  },
  holds: (w, stack) => {
    try {
      if (!getWorkspaceByName(w)) return false;
      return stack in readStacks(undefined, { workspace: w });
    } catch {
      return true;
    }
  },
  running: composeRunning,
};

function coOwners(
  ctx: StackContext,
  s: StackConfig,
  workspace: string,
  deps: StackOwnerDeps,
): { record: OwnersRecord | null; others: string[] } {
  const d = { ...defaultDeps, ...deps };
  const record = readRecord(ctx, s);
  if (!record) return { record, others: [] };
  const active = new Set(d.active());
  const others = record.workspaces.filter(
    (w) =>
      w !== workspace &&
      active.has(w) &&
      d.namespaceOf(w) === ctx.workspace &&
      d.holds(w, s.name),
  );
  if (others.length && d.running(record.project) === false)
    return { record, others: [] };
  return { record, others };
}

export function assertStackClaim(
  ctx: StackContext,
  s: StackConfig,
  workspace: string,
  deps: StackOwnerDeps = {},
): string[] {
  const { record, others } = coOwners(ctx, s, workspace, deps);
  if (!record || others.length === 0) return [];
  const requested = stackCheckout(workspace, s);
  if (same(record, requested)) return others;
  const project = projectName(s.name, ctx.workspace);
  const n = (b: string | null) => b ?? "n/a";
  throw new ServiceConflictError({
    reason: "identity_mismatch",
    address: s.name,
    owners: others,
    running: { repoPath: record.repoPath, branch: record.branch },
    requested,
    message:
      `stack ${s.name}: Compose project ${project} (stack namespace "${ctx.workspace}") ` +
      `is already running for project(s) [${others.join(", ")}] at ${record.repoPath} ` +
      `(branch: ${n(record.branch)}), which differs from ${requested.repoPath} ` +
      `(branch: ${n(requested.branch)}) for project "${workspace}". ` +
      `Not swapping its containers: stop it there first, or give "${workspace}" its own stack_namespace`,
  });
}

export function recordStackOwner(
  ctx: StackContext,
  s: StackConfig,
  workspace: string,
): void {
  const checkout = stackCheckout(workspace, s);
  const prev = readRecord(ctx, s);
  const kept = prev && same(prev, checkout) ? prev.workspaces : [];
  writeRecord(ctx, s, {
    project: projectName(s.name, ctx.workspace),
    ...checkout,
    workspaces: [...new Set([...kept, workspace])],
  });
}

export function releaseStackOwner(
  ctx: StackContext,
  s: StackConfig,
  workspace: string,
  deps: StackOwnerDeps = {},
): { stop: boolean; remaining: string[] } {
  const { record, others } = coOwners(ctx, s, workspace, deps);
  if (!record || others.length === 0) return { stop: true, remaining: [] };
  writeRecord(ctx, s, { ...record, workspaces: others });
  return { stop: false, remaining: others };
}

export function claimHealthyStack(
  resolved: { repoPath: string; repoName: string; subsystem: string },
  workspace: string,
  deps: StackOwnerDeps = {},
): "attached" | "conflict" | null {
  try {
    const m = readManifest(resolved.repoPath);
    if (!m?.compose || !isPrimary(m, resolved.subsystem)) return null;
    const ctx = loadStackContext(workspace);
    if (!stackRefcounted(ctx)) return null;
    const s = ctx.stacks[manifestStackName(m, resolved.repoName)];
    if (!s) return null;
    let others: string[];
    try {
      others = assertStackClaim(ctx, s, workspace, deps);
    } catch (e) {
      if (e instanceof ServiceConflictError) return "conflict";
      throw e;
    }
    recordStackOwner(ctx, s, workspace);
    return others.length ? "attached" : null;
  } catch {
    return null;
  }
}
