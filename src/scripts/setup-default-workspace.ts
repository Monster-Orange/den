
import * as fs from "fs";
import * as path from "path";
import { readManifest } from "../projects/manifest/read-manifest.js";
import { depService } from "../projects/manifest/deps.js";
import {
  readWorkspacesFile,
  writeWorkspacesFile,
} from "../projects/environment-manager/workspaces.js";
import { upsertCatalogEntry } from "../projects/environment-manager/catalog.js";
import { getGitHubCoords } from "../gate/smoke/git-remote.js";
import {
  getReposRoot,
  readDenConfig,
  readReleaseConfig,
  requireGithubOrg,
} from "../shared/den-config.js";
import type { WorkspaceServiceEntry } from "../shared/types/index.js";

import { product } from "../shared/product.js";
const WORKSPACE_KEY = "default";

function entryRepo(): string | undefined {
  return readDenConfig().defaults?.workspace?.entry?.trim() || undefined;
}

function extraStandardRepos(): string[] {
  const infra = readDenConfig().graph?.infra?.repo?.trim();
  return infra ? [infra] : [];
}

function getDepsFromManifest(repoPath: string): string[] {
  const manifest = readManifest(repoPath);
  if (!manifest?.services) return [];
  const deps = new Set<string>();
  for (const svc of Object.values(manifest.services)) {
    for (const rawDep of svc.depends_on ?? []) {
      const dep = depService(rawDep);
      deps.add(dep.includes("/") ? dep.split("/")[0] : dep);
    }
  }
  return Array.from(deps);
}

function collectAllDeps(startRepoName: string, reposRoot: string): string[] {
  const visited = new Set<string>([startRepoName]);
  const ordered: string[] = [];
  const queue: string[] = [path.join(reposRoot, startRepoName)];

  while (queue.length > 0) {
    const repoPath = queue.shift()!;
    if (!fs.existsSync(repoPath)) continue;

    for (const depName of getDepsFromManifest(repoPath)) {
      if (!visited.has(depName)) {
        visited.add(depName);
        ordered.push(depName);
        queue.push(path.join(reposRoot, depName));
      }
    }
  }

  return ordered;
}

export function computeSeedRepos(
  fleetRepos: string[],
  graphDeps: string[],
  extras: string[] = [],
  entry?: string,
): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const name of [entry, ...fleetRepos, ...graphDeps, ...extras]) {
    if (!name || seen.has(name)) continue;
    seen.add(name);
    ordered.push(name);
  }
  return ordered;
}

export function deriveSeedRepos(): string[] {
  const reposRoot = getReposRoot();
  const fleet = (readReleaseConfig().repos ?? [])
    .filter((r) => r.enabled !== false)
    .map((r) => r.name);
  const entry = entryRepo();
  return computeSeedRepos(
    fleet,
    entry ? collectAllDeps(entry, reposRoot) : [],
    extraStandardRepos(),
    entry,
  );
}

function ghSlugFor(repoPath: string, repoName: string, org: string): string {
  const coords = getGitHubCoords(repoPath);
  return coords ? `${coords.owner}/${coords.repo}` : `${org}/${repoName}`;
}

async function main() {
  console.log(`\n  ${product().cli} · Default Workspace Setup\n`);
  console.log(
    '  This builds the "default" workspace — every standard system repo,\n' +
      `  all managed: ${product().cli} clones and keeps each one up to date for\n` +
      "  you, no checkouts or decisions required. For anything you actively\n" +
      "  develop, flip that repo to dev-managed in the web UX (Workspaces)\n" +
      "  and point it at your own checkout.\n",
  );

  const reposRoot = getReposRoot();
  const org = requireGithubOrg();
  const seed = deriveSeedRepos();

  const services: Record<string, WorkspaceServiceEntry> = {};
  for (const repoName of seed) {
    const localPath = path.join(reposRoot, repoName);
    const exists = fs.existsSync(localPath);
    const slug = exists
      ? ghSlugFor(localPath, repoName, org)
      : `${org}/${repoName}`;

    services[repoName] = { mode: "managed", branch: "main" };
    upsertCatalogEntry(repoName, { gh: slug });

    console.log(
      `  ✓ ${repoName.padEnd(18)} →  managed (main)${
        exists
          ? `   local checkout at ${localPath} left untouched`
          : `   no local checkout — ${product().cli} clones it on first use`
      }`,
    );
  }

  const wsFile = readWorkspacesFile();
  const { fixture_made: _never, ...kept } =
    wsFile.workspaces[WORKSPACE_KEY] ?? {};
  void _never;
  wsFile.workspaces[WORKSPACE_KEY] = { ...kept, services };
  writeWorkspacesFile(wsFile);

  console.log(
    `\n  ✓ Default workspace configured with ${seed.length} service(s), all managed.`,
  );
  console.log(
    "  Change any repo to dev-managed in the web UX: make web → Workspaces.",
  );
  console.log(`  Run 'make ${product().cli}-up' to start your services.\n`);
}

const isDirectRun = Boolean(
  process.argv[1] && /setup-default-workspace\.(ts|js)$/.test(process.argv[1]),
);
if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
