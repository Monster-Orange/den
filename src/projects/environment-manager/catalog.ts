
import * as fs from "fs";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import * as path from "path";
import * as yaml from "yaml";
import type { ServiceCatalog, ServiceCatalogEntry } from "../../shared/types/index.js";
import { getDistRoot } from "../../shared/paths.js";
import { readDenConfig, requireGithubOrg } from "../../shared/den-config.js";
import {
  parseRemote,
  repoSource,
  type WorkOrgsConfig,
} from "../../shared/org-sources.js";
import { checkedRemote, isGitRemote } from "./git-remote.js";


const ROOT = getDistRoot();
const CATALOG_PATH = path.join(ROOT, "config", "local", "service-catalog.yml");

export function readCatalog(): ServiceCatalog {
  try {
    const raw = fs.readFileSync(CATALOG_PATH, "utf-8");
    const parsed = yaml.parse(raw) as unknown;
    if (parsed == null) return {};
    if (typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(
        `Malformed service catalog at ${CATALOG_PATH}: expected a mapping`,
      );
    }
    return parsed as ServiceCatalog;
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw err;
  }
}

export function writeCatalog(catalog: ServiceCatalog): void {
  fs.mkdirSync(path.dirname(CATALOG_PATH), { recursive: true });
  writeFileAtomic(CATALOG_PATH, yaml.stringify(catalog));
}

export function upsertCatalogEntry(
  repoName: string,
  entry: ServiceCatalogEntry,
): void {
  const catalog = readCatalog();
  catalog[repoName] = entry;
  writeCatalog(catalog);
}

export function resolveRepoGhSlug(
  repoName: string,
  catalog: ServiceCatalog = readCatalog(),
  owner: () => string = () => requireGithubOrg(),
): string {
  const gh = catalog[repoName]?.gh?.trim();
  if (gh) return gh;
  return `${owner()}/${repoName}`;
}

export function resolveRepoCloneSource(
  repoName: string,
  catalog: ServiceCatalog = readCatalog(),
  owner: () => string = () => requireGithubOrg(),
  orgs: WorkOrgsConfig | undefined = readDenConfig().orgs,
): string {
  const entry = catalog[repoName];
  const gh = entry?.gh?.trim();
  const remote = entry?.remote?.trim();
  const src = repoSource(repoName, catalog, orgs ?? {});
  if (src?.host === "github") {
    if (gh) return gh;
    const fromRemote = remote ? parseRemote(remote) : null;
    return fromRemote?.host === "github"
      ? `${fromRemote.owner}/${repoName}`
      : `${src.owner ?? ""}/${repoName}`;
  }
  if (remote) return checkedRemote(repoName, remote);
  if (src)
    throw new Error(
      `${repoName}: its org's source is on ${src.host}, which Den clones only ` +
        `from a remote: — set ${repoName}.remote in the service catalog`,
    );
  return resolveRepoGhSlug(repoName, catalog, owner);
}

export function needsGhRepair(
  entry: ServiceCatalogEntry | undefined,
  source: string,
): boolean {
  return !isGitRemote(source) && !entry?.gh?.trim() && !entry?.remote?.trim();
}

export function removeCatalogEntry(repoName: string): void {
  const catalog = readCatalog();
  delete catalog[repoName];
  writeCatalog(catalog);
}
