import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import {
  getGitRemoteOrigin,
  parseGitHubOwnerRepo,
} from "../../gate/smoke/git-remote.js";
import type {
  ServiceCatalog,
  WorkspaceConfig,
} from "../../shared/types/index.js";
import { readCatalog } from "./catalog.js";
import {
  DEN_SERVICES_DIR,
  conversationFolders,
  listWorkspaceServices,
} from "./workspaces.js";

type Scope = { under: string[]; exact: string[] };

function gitConfigFile(dir: string): string | undefined {
  const dotGit = path.join(dir, ".git");
  const st = fs.statSync(dotGit, { throwIfNoEntry: false });
  if (!st) return undefined;
  if (st.isDirectory()) return path.join(dotGit, "config");
  try {
    const m = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(dotGit, "utf-8"));
    if (!m) return undefined;
    const gitDir = path.resolve(dir, m[1].trim());
    const common = path.join(gitDir, "commondir");
    return fs.existsSync(common)
      ? path.join(
          path.resolve(gitDir, fs.readFileSync(common, "utf-8").trim()),
          "config",
        )
      : path.join(gitDir, "config");
  } catch {
    return undefined;
  }
}

const origins = new Map<string, { stamp: string; origin: string | null }>();

function originOf(dir: string): string | null {
  const file = gitConfigFile(dir);
  const st = file && fs.statSync(file, { throwIfNoEntry: false });
  if (!st) return getGitRemoteOrigin(dir);
  const stamp = `${file}:${st.mtimeMs}:${st.size}`;
  const hit = origins.get(dir);
  if (hit?.stamp === stamp) return hit.origin;
  const origin = getGitRemoteOrigin(dir);
  origins.set(dir, { stamp, origin });
  return origin;
}

function originIs(dir: string, repoName: string, catalog: ServiceCatalog) {
  const entry = catalog[repoName];
  const origin = entry?.gh || entry?.remote ? originOf(dir) : null;
  if (entry?.gh) {
    const c = origin ? parseGitHubOwnerRepo(origin) : null;
    return (
      !!c && `${c.owner}/${c.repo}`.toLowerCase() === entry.gh.toLowerCase()
    );
  }
  return !!entry?.remote && origin === entry.remote;
}

const TOP_TTL_MS = 5 * 60_000;
const tops = new Map<string, { at: number; top: string | undefined }>();

function checkoutTop(dir: string): string | undefined {
  const hit = tops.get(dir);
  if (hit && Date.now() - hit.at < TOP_TTL_MS) return hit.top;
  const top = readCheckoutTop(dir);
  tops.set(dir, { at: Date.now(), top });
  return top;
}

function readCheckoutTop(dir: string): string | undefined {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: dir,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf-8",
    }).trim();
  } catch {
    return undefined;
  }
}

function insideServices(dir: string): boolean {
  const real = fs.existsSync(DEN_SERVICES_DIR)
    ? fs.realpathSync(DEN_SERVICES_DIR)
    : DEN_SERVICES_DIR;
  return [DEN_SERVICES_DIR, real].some((base) => {
    const rel = path.relative(base, dir);
    return !rel.startsWith("..") && !path.isAbsolute(rel);
  });
}

function managedRepos(cfg: WorkspaceConfig): string[] {
  const out = new Set<string>();
  for (const [address, entry] of Object.entries(cfg.services ?? {}))
    if (entry?.mode === "managed") out.add(address.split("/")[0]);
  return [...out];
}

function localCheckout(
  repoName: string,
  catalog: ServiceCatalog,
  reposRoot: string,
): string | undefined {
  const dir = path.join(reposRoot, repoName);
  return fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() &&
    originIs(dir, repoName, catalog)
    ? dir
    : undefined;
}

export function agentProjectFolders(
  name: string,
  cfg: WorkspaceConfig,
  reposRoot: string,
  cwd?: string,
  catalog: ServiceCatalog = readCatalog(),
): Scope {
  const scope = conversationFolders(name, cfg, reposRoot);
  const repos = managedRepos(cfg);
  const extra = repos
    .map((r) => localCheckout(r, catalog, reposRoot))
    .filter((d): d is string => !!d);
  const top = cwd && repos.length ? checkoutTop(cwd) : undefined;
  if (
    top &&
    !insideServices(top) &&
    repos.some((r) => originIs(top, r, catalog))
  )
    extra.push(top);
  return { ...scope, under: [...scope.under, ...extra] };
}

export function agentServiceFolders(
  name: string,
  cfg: WorkspaceConfig,
  reposRoot: string,
  catalog: ServiceCatalog = readCatalog(),
): { address: string; path: string }[] {
  const managed = new Set(managedRepos(cfg));
  return listWorkspaceServices(cfg, catalog, name).map((s) => ({
    address: s.address,
    path:
      (managed.has(s.repoName) &&
        localCheckout(s.repoName, catalog, reposRoot)) ||
      s.repoPath,
  }));
}

export function ownFolder(real: string, recorded?: string): string | undefined {
  if (recorded === undefined) return real;
  try {
    return recorded && fs.realpathSync(recorded) === real ? real : undefined;
  } catch {
    return undefined;
  }
}
