import {
  readDenConfig,
  readWorkspaceBlueprints,
  requireGithubOrg,
  type DenConfig,
  type ResolvedWorkspaceBlueprint,
} from "../../shared/den-config.js";
import { readCatalog } from "./catalog.js";
import { parseAddress, readWorkspacesFile } from "./workspaces.js";
import { orgOf } from "../../shared/manifest/service-links.js";
import { githubOwnersOf, orgClaimingOwner } from "../../shared/org-sources.js";
import { cachedRead } from "../../shared/read-cache.js";
import type {
  ServiceCatalog,
  WorkspaceConfig,
  WorkspacesFile,
} from "../../shared/types/index.js";

export type OrgSource = "workspace" | "blueprint" | "catalog" | "default";

export interface WorkspaceOrg {
  workspace: string;
  org: string | null;
  source: OrgSource | null;
  warnings: string[];
}

export interface OrgContext {
  config: DenConfig;
  catalog: ServiceCatalog;
  file: WorkspacesFile;
  blueprints: ResolvedWorkspaceBlueprint[];
}

const lower = (s: string): string => s.toLowerCase();

export function readOrgContext(): OrgContext {
  const config = readDenConfig();
  let blueprints: ResolvedWorkspaceBlueprint[] = [];
  try {
    blueprints = readWorkspaceBlueprints(config).workspaces;
  } catch {
    /* empty */
  }
  return {
    config,
    catalog: readCatalog(),
    file: readWorkspacesFile(),
    blueprints,
  };
}

export function canonicalOrg(id: string, config: DenConfig): string {
  const key = Object.keys(config.orgs ?? {}).find(
    (k) => lower(k) === lower(id),
  );
  return key ?? orgClaimingOwner(id, config.orgs) ?? id;
}

export function defaultOrg(config: DenConfig): string | null {
  const d = config.github_org?.trim();
  return d ? canonicalOrg(d, config) : null;
}

function workspaceRepos(
  ws: WorkspaceConfig | undefined,
  bp: ResolvedWorkspaceBlueprint | undefined,
  catalog: ServiceCatalog,
): string[] {
  const held = [
    ...Object.keys(ws?.services ?? {}).map(
      (k) => parseAddress(k, catalog).repoName,
    ),
    ...Object.keys(ws?.repos ?? {}),
  ];
  return [...new Set(held.length > 0 ? held : (bp?.repos ?? []))];
}

function knownOrgs(ctx: OrgContext): Set<string> {
  const ids = new Set(Object.keys(ctx.config.orgs ?? {}).map(lower));
  for (const repo of Object.keys(ctx.catalog)) {
    const o = orgOf(repo, ctx.catalog, ctx.config.orgs);
    if (o) ids.add(lower(o));
  }
  const d = ctx.config.github_org?.trim();
  if (d) ids.add(lower(d));
  return ids;
}

export function resolveWorkspaceOrg(
  name: string,
  ctx: OrgContext,
): WorkspaceOrg {
  const warnings: string[] = [];
  const ws = ctx.file.workspaces[name];
  const bp = ctx.blueprints.find((b) => b.name === name);
  const rawWsOrg = ws?.org as unknown;
  const wsOrg =
    typeof rawWsOrg === "string" && rawWsOrg.trim()
      ? rawWsOrg.trim()
      : undefined;
  if (rawWsOrg !== undefined && rawWsOrg !== null && !wsOrg)
    warnings.push(
      `project ${name}: org in workspaces.yml is not an org id; ignored`,
    );

  const repos = workspaceRepos(ws, bp, ctx.catalog);
  const owners = new Map<string, string>();
  for (const repo of repos) {
    const o = orgOf(repo, ctx.catalog, ctx.config.orgs);
    if (o && !owners.has(lower(o))) owners.set(lower(o), o);
  }

  let org: string | null = null;
  let source: OrgSource | null = null;
  if (wsOrg) {
    org = wsOrg;
    source = "workspace";
    if (bp?.org && lower(bp.org) !== lower(wsOrg))
      warnings.push(
        `project ${name}: org ${wsOrg} in workspaces.yml overrides the blueprint's org ${bp.org}`,
      );
  } else if (bp?.org) {
    org = bp.org;
    source = "blueprint";
  } else if (owners.size === 1) {
    org = [...owners.values()][0];
    source = "catalog";
  } else {
    org = ctx.config.github_org?.trim() || null;
    source = org ? "default" : null;
    if (owners.size > 1)
      warnings.push(
        `project ${name}: its repos belong to several owners (${[...owners.values()].join(", ")}); ` +
          `using ${org ?? "no org"}. Set org: on the project to choose one`,
      );
  }
  if (org) org = canonicalOrg(org, ctx.config);

  if (
    org &&
    (source === "workspace" || source === "blueprint") &&
    !knownOrgs(ctx).has(lower(org))
  )
    warnings.push(
      `project ${name}: org ${org} is not in orgs:, the catalog or github_org`,
    );

  if (
    org &&
    (owners.size <= 1 || source === "workspace" || source === "blueprint")
  )
    for (const repo of repos) {
      const o = orgOf(repo, ctx.catalog, ctx.config.orgs);
      if (o && lower(o) !== lower(org))
        warnings.push(
          `project ${name}: repo ${repo} belongs to ${o}, not the project's org ${org}`,
        );
    }

  return { workspace: name, org, source, warnings };
}

function workspaceNames(ctx: OrgContext): string[] {
  return [
    ...new Set([
      ...Object.keys(ctx.file.workspaces),
      ...ctx.blueprints.map((b) => b.name),
    ]),
  ];
}

export function resolveAllWorkspaceOrgs(ctx?: OrgContext): WorkspaceOrg[] {
  const compute = (c: OrgContext) =>
    workspaceNames(c).map((n) => resolveWorkspaceOrg(n, c));
  if (ctx) return compute(ctx);
  return cachedRead("workspace-orgs", () => compute(readOrgContext()));
}

export function githubOrgFor(workspace: string, ctx?: OrgContext): string {
  const hit = ctx
    ? resolveWorkspaceOrg(workspace, ctx)
    : (resolveAllWorkspaceOrgs().find((w) => w.workspace === workspace) ??
      resolveWorkspaceOrg(workspace, readOrgContext()));
  if (!hit.org) return requireGithubOrg(ctx?.config);
  const orgs = (ctx?.config ?? readDenConfig()).orgs;
  const owner = githubOwnersOf(hit.org, orgs)[0];
  if (owner) return owner;
  throw new Error(
    `org ${hit.org} has no GitHub source (orgs.${hit.org}.sources): ` +
      `give project ${workspace}'s repos a remote: in the service catalog`,
  );
}

export interface OrgEntry {
  id: string;
  label: string;
  color?: string;
}

export function withOrgMembership<T extends OrgEntry>(
  orgs: T[],
  resolved: WorkspaceOrg[],
  file: WorkspacesFile,
  config: DenConfig,
): Array<T & { default: boolean; workspaces: string[] }> {
  const entryFor = (id: string): number => {
    const exact = orgs.findIndex((o) => o.id === id);
    return exact !== -1
      ? exact
      : orgs.findIndex((o) => lower(o.id) === lower(id));
  };
  const d = defaultOrg(config);
  const defaultAt = d === null ? -1 : entryFor(d);
  const members = orgs.map((): string[] => []);
  const local = new Set(Object.keys(file.workspaces));
  for (const w of resolved) {
    if (!w.org || !local.has(w.workspace)) continue;
    const at = entryFor(w.org);
    if (at !== -1) members[at].push(w.workspace);
  }
  return orgs.map((o, i) => ({
    ...o,
    default: i === defaultAt,
    workspaces: members[i],
  }));
}
