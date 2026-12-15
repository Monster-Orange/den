import {
  parseAddress,
  readWorkspacesFile,
  writeWorkspacesFile,
} from "./workspaces.js";
import { suggestedProjectName } from "../legacy-default.js";
import { LEGACY_DEFAULT } from "../workspace-name.js";
import { readCatalog, writeCatalog } from "./catalog.js";
import {
  readWorkspaceBlueprints,
  type ResolvedWorkspaceBlueprint,
} from "../../shared/den-config.js";
import {
  githubOrgFor,
  readOrgContext,
  resolveWorkspaceOrg,
  type OrgContext,
} from "./workspace-org.js";
import { orgHasGithub } from "../org-sources.js";
import type {
  ServiceCatalog,
  WorkspaceConfig,
  WorkspaceServiceEntry,
  WorkspacesFile,
} from "../../shared/types/index.js";

function singleBlueprint(): ResolvedWorkspaceBlueprint | null {
  const bps = readWorkspaceBlueprints();
  return bps.shape === "single" ? bps.workspaces[0] : null;
}

export function isMultiBlueprint(): boolean {
  return readWorkspaceBlueprints().shape === "multi";
}

export function blueprintWorkspaces(): ResolvedWorkspaceBlueprint[] {
  return readWorkspaceBlueprints().workspaces.filter((b) => b.repos.length > 0);
}

export function defaultWorkspaceRepos(): string[] {
  return singleBlueprint()?.repos ?? [];
}

function blueprintServices(
  bp: ResolvedWorkspaceBlueprint,
  repos: string[] = bp.repos,
): Record<string, WorkspaceServiceEntry> {
  const autostartOff = new Set(bp.autostartOff);
  const services: Record<string, WorkspaceServiceEntry> = {};
  for (const repo of repos) {
    services[repo] = {
      mode: "managed",
      branch: bp.branch,
      ...(autostartOff.has(repo) ? { autostart: false } : {}),
    };
  }
  return services;
}

function blueprintStackNamespace(
  bp: ResolvedWorkspaceBlueprint,
): Pick<WorkspaceConfig, "stack_namespace"> {
  return bp.stackNamespace ? { stack_namespace: bp.stackNamespace } : {};
}

export function catalogFill(
  workspaces: { name: string; repos: string[] }[],
  catalog: ServiceCatalog = readCatalog(),
  ctx: OrgContext = readOrgContext(),
): Map<string, string> {
  const fill = new Map<string, string>();
  for (const ws of workspaces) {
    const org = resolveWorkspaceOrg(ws.name, ctx).org;
    if (org && !orgHasGithub(org, ctx.config.orgs)) continue;
    for (const repo of ws.repos) {
      if (catalog[repo]?.gh || catalog[repo]?.remote || fill.has(repo))
        continue;
      fill.set(repo, `${githubOrgFor(ws.name, ctx)}/${repo}`);
    }
  }
  return fill;
}

function fillCatalog(
  workspaces: { name: string; repos: string[] }[],
  catalog: ServiceCatalog = readCatalog(),
): void {
  const fill = catalogFill(workspaces, catalog);
  if (fill.size === 0) return;
  for (const [repo, gh] of fill) catalog[repo] = { gh };
  writeCatalog(catalog);
}

export function blueprintKey(file: WorkspacesFile): string {
  if (file.workspaces[LEGACY_DEFAULT]) return LEGACY_DEFAULT;
  const seeded = Object.entries(file.workspaces).find(
    ([, ws]) => ws.seeded_repos !== undefined,
  );
  return seeded?.[0] ?? suggestedProjectName();
}

export function isFreshWorkspaceSetup(
  file: WorkspacesFile = readWorkspacesFile(),
): boolean {
  if (file.seed_declined) return false;
  const all = Object.entries(file.workspaces);
  if (all.length && !file.active?.length) return false;
  return all.every(
    ([name, ws]) =>
      name === LEGACY_DEFAULT &&
      !Object.keys(ws.services ?? {}).length &&
      ws.seeded_repos === undefined,
  );
}

export function defaultWorkspaceNeedsSeeding(): boolean {
  if (blueprintWorkspaces().length === 0) return false;
  return isFreshWorkspaceSetup();
}

export function defaultWorkspaceHasServices(): boolean {
  const file = readWorkspacesFile();
  const names = isMultiBlueprint()
    ? blueprintWorkspaces().map((b) => b.name)
    : [blueprintKey(file)];
  return names.some(
    (n) => Object.keys(file.workspaces[n]?.services ?? {}).length > 0,
  );
}

function sameEntry(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return (
    ka.length === kb.length &&
    ka.every(
      (k, i) =>
        k === kb[i] &&
        sameEntry(
          (a as Record<string, unknown>)[k],
          (b as Record<string, unknown>)[k],
        ),
    )
  );
}

export function blueprintAlreadySeeded(
  file: WorkspacesFile = readWorkspacesFile(),
): boolean {
  const bps = blueprintWorkspaces();
  if (bps.length === 0) return false;
  const multi = isMultiBlueprint();
  return bps.every((bp) => {
    const name = multi ? bp.name : blueprintKey(file);
    const ws = file.workspaces[name];
    if (!ws) return false;
    if (multi && !(file.active ?? []).includes(name)) return false;
    const applied = ws.seeded_repos ?? [];
    if (
      applied.length !== bp.repos.length ||
      bp.repos.some((r, i) => applied[i] !== r)
    )
      return false;
    if (bp.stackNamespace && ws.stack_namespace !== bp.stackNamespace)
      return false;
    return sameEntry(ws.services ?? {}, blueprintServices(bp));
  });
}

export function seedDefaultWorkspace(): string[] {
  if (isMultiBlueprint())
    return seedBlueprintWorkspaces().flatMap((w) => w.repos);
  const bp = singleBlueprint();
  if (!bp) return [];
  const repos = bp.repos;

  const file = readWorkspacesFile();
  const name = blueprintKey(file);
  fillCatalog([{ name, repos }]);
  file.workspaces[name] = {
    ...(file.workspaces[name] ?? {}),
    services: blueprintServices(bp),
    seeded_repos: [...repos],
    ...blueprintStackNamespace(bp),
  };
  if (!file.active?.length) {
    file.active = [name];
    file.focus = name;
  }
  writeWorkspacesFile(file);
  return repos;
}

export function seedBlueprintWorkspaces(): { name: string; repos: string[] }[] {
  const bps = blueprintWorkspaces();
  if (bps.length === 0) return [];
  fillCatalog(bps);
  const file = readWorkspacesFile();
  for (const bp of bps) {
    const prev: WorkspaceConfig | undefined = file.workspaces[bp.name];
    const { fixture_made: _never, ...kept } = prev ?? {};
    void _never;
    file.workspaces[bp.name] = {
      ...kept,
      services: blueprintServices(bp),
      seeded_repos: [...bp.repos],
      ...blueprintStackNamespace(bp),
    };
  }
  const names = bps.map((b) => b.name);
  const kept = (file.active ?? []).filter(
    (n) =>
      names.includes(n) ||
      n !== LEGACY_DEFAULT ||
      Object.keys(file.workspaces[n]?.services ?? {}).length > 0,
  );
  file.active = [...names, ...kept.filter((n) => !names.includes(n))];
  file.focus = (bps.find((b) => b.focus) ?? bps[0]).name;
  writeWorkspacesFile(file);
  return bps.map((b) => ({ name: b.name, repos: [...b.repos] }));
}

export function topUpDefaultWorkspace(): string[] {
  const bp = singleBlueprint();
  if (!bp || bp.repos.length === 0) return [];
  const repos = bp.repos;

  const file = readWorkspacesFile();
  const name = blueprintKey(file);
  if (Object.keys(file.workspaces).some((n) => n !== name)) return [];
  const def = file.workspaces[name];
  if (!def || Object.keys(def.services ?? {}).length === 0) return [];

  const applied = new Set(def.seeded_repos ?? []);
  const catalog = readCatalog();
  const present = new Set(
    Object.values(file.workspaces).flatMap((ws) =>
      Object.keys(ws.services ?? {}).map(
        (k) => parseAddress(k, catalog).repoName,
      ),
    ),
  );

  const missing = repos.filter((r) => !applied.has(r) && !present.has(r));
  Object.assign(def.services, blueprintServices(bp, missing));

  const blueprintChanged =
    def.seeded_repos?.length !== repos.length ||
    repos.some((r, i) => def.seeded_repos?.[i] !== r);
  if (missing.length === 0 && !blueprintChanged) return [];

  def.seeded_repos = [...repos];
  writeWorkspacesFile(file);
  if (missing.length > 0) fillCatalog([{ name, repos: missing }], catalog);
  return missing;
}

export function recordRemovedFromWorkspace(
  file: WorkspacesFile,
  wsName: string,
  repoName: string,
): void {
  if (wsName !== blueprintKey(file)) return;
  const def = file.workspaces[wsName];
  if (!def) return;
  let blueprint: string[] = [];
  try {
    blueprint = defaultWorkspaceRepos();
  } catch {
    return;
  }
  if (!blueprint.includes(repoName)) return;
  const seeded = def.seeded_repos ?? [];
  if (!seeded.includes(repoName)) def.seeded_repos = [...seeded, repoName];
}

export function markDefaultWorkspaceDeclined(): void {
  const file = readWorkspacesFile();
  file.seed_declined = true;
  writeWorkspacesFile(file);
}
