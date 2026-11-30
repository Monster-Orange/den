import { ConfigError, type ConfigIssue } from "../shared/config-error.js";
import type { ServiceCatalog, ServiceCatalogEntry } from "../shared/types/index.js";

export interface OrgSourceConfig {
  host: string;
  owner?: string;
  group?: string;
}

export interface WorkOrgConfig {
  label?: string;
  color?: string;
  sources?: OrgSourceConfig[];
  repos?: string[];
}

export type WorkOrgsConfig = Record<string, WorkOrgConfig>;

export interface RepoOwner {
  host: string;
  hostname: string;
  owner: string;
}

const lower = (s: string): string => s.toLowerCase();
const HOST_RE = /^[a-z][a-z0-9-]*$/;
const GH_OWNER_RE = /^[A-Za-z0-9][A-Za-z0-9-]*$/;
const GROUP_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;

export function isSourcedOrg(entry: WorkOrgConfig | undefined): boolean {
  return (
    !!entry &&
    typeof entry === "object" &&
    ("sources" in entry || "repos" in entry)
  );
}

const sourceOwner = (s: OrgSourceConfig): string =>
  (s.owner ?? s.group ?? "").trim();

export function validateOrgSources(orgs: unknown, file: string): void {
  if (!orgs || typeof orgs !== "object" || Array.isArray(orgs)) return;
  const issues: ConfigIssue[] = [];
  const bad = (key: string, text: string): void => {
    const message = text.startsWith(key)
      ? text.slice(key.length).replace(/^:?\s*/, "")
      : text;
    issues.push({ file, key, message, text });
  };
  const entries = Object.entries(orgs as Record<string, unknown>);
  const repoAt = new Map<string, string>();
  const ownerAt = new Map<string, string>();
  for (const [id, raw] of entries) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const e = raw as Record<string, unknown>;
    const at = `orgs.${id}`;
    if ("sources" in e) {
      if (!Array.isArray(e.sources))
        bad(
          `${at}.sources`,
          `${at}.sources must be a list of { host, owner } or { host, group }`,
        );
      else
        e.sources.forEach((s: unknown, i: number) => {
          const k = `${at}.sources[${i}]`;
          if (!s || typeof s !== "object" || Array.isArray(s))
            return bad(
              k,
              `${k} must be a map: { host: github, owner: <owner> }`,
            );
          const src = s as Record<string, unknown>;
          const unknown = Object.keys(src).find(
            (key) => !["host", "owner", "group"].includes(key),
          );
          if (unknown !== undefined)
            return bad(
              k,
              `${k}: unknown key "${unknown}" (known: host, owner, group)`,
            );
          if (typeof src.host !== "string" || !HOST_RE.test(src.host))
            return bad(
              `${k}.host`,
              `${k}.host must be a git host id such as github or gitlab`,
            );
          const hasOwner = src.owner !== undefined;
          const hasGroup = src.group !== undefined;
          if (hasOwner === hasGroup)
            return bad(k, `${k} needs exactly one of owner or group`);
          const key = hasOwner ? "owner" : "group";
          const v = src[key];
          const ok =
            typeof v === "string" &&
            (src.host === "github" ? GH_OWNER_RE : GROUP_RE).test(v.trim());
          if (!ok)
            return bad(
              `${k}.${key}`,
              src.host === "github"
                ? `${k}.${key} must be a GitHub owner name (letters, digits and hyphens)`
                : `${k}.${key} must be an owner or group path`,
            );
          const claim = `${src.host}:${lower((v as string).trim())}`;
          const prior = ownerAt.get(claim);
          if (prior && !prior.startsWith(`${at}.`))
            return bad(
              k,
              `${src.host} owner ${(v as string).trim()} is claimed by both ${prior} and ${k}`,
            );
          if (!prior) ownerAt.set(claim, k);
        });
    }
    if ("repos" in e) {
      if (
        !Array.isArray(e.repos) ||
        e.repos.some((r) => typeof r !== "string" || !r.trim())
      )
        bad(`${at}.repos`, `${at}.repos must be a list of repo names`);
      else
        for (const r of e.repos as string[]) {
          const prior = repoAt.get(r.trim());
          if (prior && prior !== `${at}.repos`)
            bad(
              `${at}.repos`,
              `repo ${r.trim()} is claimed by both ${prior} and ${at}.repos`,
            );
          else repoAt.set(r.trim(), `${at}.repos`);
        }
    }
  }
  for (const [id, raw] of entries) {
    if (isSourcedOrg(raw as WorkOrgConfig)) continue;
    const prior = ownerAt.get(`github:${lower(id)}`);
    if (prior)
      bad(
        `orgs.${id}`,
        `github owner ${id} is claimed by both ${prior} and orgs.${id} ` +
          `(an org with no sources: is the GitHub owner of its own name)`,
      );
  }
  if (issues.length) throw new ConfigError(issues);
}

export function ghOwnerOf(entry: ServiceCatalogEntry | undefined): string {
  const gh = entry?.gh ?? "";
  const slash = gh.indexOf("/");
  return slash > 0 ? gh.slice(0, slash) : "";
}

export function parseRemote(remote: string): RepoOwner | null {
  const r = remote.trim();
  let hostname = "";
  let p = "";
  const scp = /^[A-Za-z0-9._-]+@([A-Za-z0-9.-]+):(.+)$/.exec(r);
  if (scp) {
    hostname = scp[1];
    p = scp[2];
  } else {
    try {
      const u = new URL(r);
      if (u.protocol === "file:") return null;
      hostname = u.hostname;
      p = u.pathname;
    } catch {
      return null;
    }
  }
  const parts = p
    .replace(/\.git$/, "")
    .split("/")
    .filter(Boolean);
  if (!hostname || parts.length < 2) return null;
  const host = lower(hostname) === "github.com" ? "github" : lower(hostname);
  return {
    host,
    hostname: lower(hostname),
    owner: parts.slice(0, -1).join("/"),
  };
}

export function repoOwnerOf(
  entry: ServiceCatalogEntry | undefined,
): RepoOwner | null {
  const gh = ghOwnerOf(entry);
  if (gh) return { host: "github", hostname: "github.com", owner: gh };
  return entry?.remote ? parseRemote(entry.remote) : null;
}

export function sourceClaims(src: OrgSourceConfig, owner: RepoOwner): boolean {
  const want = lower(sourceOwner(src));
  if (!want) return false;
  const have = lower(owner.owner);
  if (src.host === "github") return owner.host === "github" && have === want;
  const onHost =
    owner.hostname === `${src.host}.com` ||
    owner.hostname.startsWith(`${src.host}.`);
  return onHost && (have === want || have.startsWith(`${want}/`));
}

function claimsOf(
  repo: string,
  catalog: ServiceCatalog,
  orgs: WorkOrgsConfig,
): { listed?: string; claimed?: { org: string; source: OrgSourceConfig } } {
  const out: ReturnType<typeof claimsOf> = {};
  const owner = repoOwnerOf(catalog[repo]);
  for (const [id, e] of Object.entries(orgs)) {
    if (!isSourcedOrg(e)) continue;
    if (!out.listed && Array.isArray(e.repos) && e.repos.includes(repo))
      out.listed = id;
    if (!out.claimed && owner && Array.isArray(e.sources)) {
      const src = e.sources.find((s) => sourceClaims(s, owner));
      if (src) out.claimed = { org: id, source: src };
    }
  }
  return out;
}

export function orgOfRepo(
  repo: string,
  catalog: ServiceCatalog,
  orgs: WorkOrgsConfig = {},
): string {
  const { listed, claimed } = claimsOf(repo, catalog, orgs);
  if (listed) return listed;
  if (claimed) return claimed.org;
  const gh = ghOwnerOf(catalog[repo]);
  if (gh) return gh;
  const remote = repoOwnerOf(catalog[repo]);
  return remote?.host === "github" ? remote.owner : "";
}

export function repoSource(
  repo: string,
  catalog: ServiceCatalog,
  orgs: WorkOrgsConfig = {},
): OrgSourceConfig | null {
  const { listed, claimed } = claimsOf(repo, catalog, orgs);
  if (listed) {
    const owner = repoOwnerOf(catalog[repo]);
    const srcs = orgs[listed]?.sources ?? [];
    return (owner && srcs.find((s) => sourceClaims(s, owner))) || null;
  }
  return claimed?.source ?? null;
}

export function githubOwnersOf(
  org: string,
  orgs: WorkOrgsConfig = {},
): string[] {
  const key = Object.keys(orgs).find((k) => lower(k) === lower(org));
  const e = key === undefined ? undefined : orgs[key];
  if (!isSourcedOrg(e)) return [org];
  return (e?.sources ?? [])
    .filter((s) => s.host === "github")
    .map(sourceOwner)
    .filter(Boolean);
}

export function orgHasGithub(org: string, orgs: WorkOrgsConfig = {}): boolean {
  return githubOwnersOf(org, orgs).length > 0;
}

export function orgClaimingOwner(
  owner: string,
  orgs: WorkOrgsConfig = {},
): string | undefined {
  const o: RepoOwner = { host: "github", hostname: "github.com", owner };
  return Object.entries(orgs).find(
    ([, e]) =>
      isSourcedOrg(e) &&
      Array.isArray(e.sources) &&
      e.sources.some((s) => sourceClaims(s, o)),
  )?.[0];
}
