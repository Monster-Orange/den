import {
  readCatalog,
  resolveRepoGhSlug,
} from "../../projects/environment-manager/catalog.js";
import { githubOrgFor } from "../../projects/environment-manager/workspace-org.js";
import {
  readWorkspacesFile,
  resolveServiceSource,
} from "../../projects/environment-manager/workspaces.js";
import { ghGraphql } from "../../github/watch/gh-http.js";
import { readReleases, type ReleaseRepo } from "./releases.js";
import type { RepoReleases } from "./types.js";

export function coachRepos(): ReleaseRepo[] {
  const catalog = readCatalog();
  const out = new Map<string, ReleaseRepo>();
  for (const [project, ws] of Object.entries(
    readWorkspacesFile().workspaces ?? {},
  )) {
    const addresses = new Map<string, string>();
    for (const a of [
      ...Object.keys(ws.services ?? {}),
      ...Object.keys(ws.repos ?? {}),
    ])
      addresses.set(a.split("/")[0]!, a);
    for (const [name, address] of addresses) {
      const entry = catalog[name];
      if (entry?.remote && !entry.gh && !/github\.com/i.test(entry.remote))
        continue;
      let repo: string;
      try {
        repo = resolveRepoGhSlug(name, catalog, () => githubOrgFor(project));
      } catch {
        continue;
      }
      const found = out.get(repo) ?? { repo, projects: [] };
      if (!found.projects.includes(project)) found.projects.push(project);
      found.clone ??= resolveServiceSource(
        address,
        project,
        ws,
        catalog,
      )?.repoPath;
      out.set(repo, found);
    }
  }
  return [...out.values()];
}

export const coachReleases =
  (mayCall: () => boolean) =>
  async (since: number): Promise<RepoReleases> => {
    const { runGh } = await import("../../reports/report-routes.js");
    return readReleases({
      repos: coachRepos(),
      since,
      query: ghGraphql(runGh),
      mayCall,
    });
  };
