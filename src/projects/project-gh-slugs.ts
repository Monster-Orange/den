import {
  readCatalog,
  resolveRepoGhSlug,
} from "./environment-manager/catalog.js";
import { githubOrgFor } from "./environment-manager/workspace-org.js";
import { readWorkspacesFile } from "./environment-manager/workspaces.js";

export function projectGhSlugs(project: string): string[] {
  const ws = (readWorkspacesFile().workspaces ?? {})[project];
  if (!ws) return [];
  const names = new Set<string>([
    ...Object.keys(ws.services ?? {}).map((a) => a.split("/")[0]),
    ...Object.keys(ws.repos ?? {}),
  ]);
  const catalog = readCatalog();
  const out: string[] = [];
  for (const n of names)
    try {
      out.push(resolveRepoGhSlug(n, catalog, () => githubOrgFor(project)));
    } catch {
      /* empty */
    }
  return out.sort();
}
