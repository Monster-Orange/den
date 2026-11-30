import type { ApplicationConfig } from "../shared/den-config.js";
import type { RepoKind } from "../shared/types/index.js";

export interface ApplicationContributor {
  repo: string;
  kind: Exclude<RepoKind, "service">;
  contributesTo: string[];
}

export interface Application {
  name: string;
  title: string;
  description?: string;
  owner?: string;
  source: "declared" | "repo";
  repos: string[];
  contributors: ApplicationContributor[];
}

export function resolveApplications(opts: {
  repos: string[];
  config?: Record<string, ApplicationConfig>;
  manifestApplications?: Record<string, string>;
  kinds?: Record<string, RepoKind>;
  contributesTo?: Record<string, string[]>;
}): Application[] {
  const inScope = new Set(opts.repos);
  const placed = new Set<string>();
  const apps = new Map<string, Application>();
  const declare = (name: string): Application => {
    let a = apps.get(name);
    if (!a) {
      const c = opts.config?.[name];
      a = {
        name,
        title: c?.title ?? name,
        ...(c?.description ? { description: c.description } : {}),
        ...(c?.owner ? { owner: c.owner } : {}),
        source: "declared",
        repos: [],
        contributors: [],
      };
      apps.set(name, a);
    }
    return a;
  };
  const place = (a: Application, repo: string) => {
    if (!inScope.has(repo) || placed.has(repo)) return;
    placed.add(repo);
    a.repos.push(repo);
  };

  for (const name of Object.keys(opts.config ?? {})) declare(name);
  for (const [repo, name] of Object.entries(opts.manifestApplications ?? {}))
    place(declare(name), repo);
  for (const [name, c] of Object.entries(opts.config ?? {}))
    for (const repo of c.repos ?? []) place(declare(name), repo);

  const standalone: Application[] = [];
  for (const repo of [...opts.repos].sort()) {
    if (placed.has(repo)) continue;
    const named = apps.get(repo);
    if (named) {
      place(named, repo);
      continue;
    }
    placed.add(repo);
    standalone.push({
      name: repo,
      title: repo,
      source: "repo",
      repos: [repo],
      contributors: [],
    });
  }

  return [...apps.values(), ...standalone].map((a) =>
    splitByKind(a, opts.kinds, opts.contributesTo),
  );
}

function splitByKind(
  a: Application,
  kinds: Record<string, RepoKind> = {},
  contributesTo: Record<string, string[]> = {},
): Application {
  const repos: string[] = [];
  const contributors: ApplicationContributor[] = [];
  for (const repo of [...a.repos].sort()) {
    const kind = kinds[repo] ?? "service";
    if (kind === "service") repos.push(repo);
    else
      contributors.push({
        repo,
        kind,
        contributesTo: contributesTo[repo] ?? [],
      });
  }
  return { ...a, repos, contributors };
}

export function findApplication(
  apps: Application[],
  name: string,
): Application | undefined {
  return apps.find((a) => a.name === name);
}
