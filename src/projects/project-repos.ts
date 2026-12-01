import { readCatalog } from "./environment-manager/catalog.js";
import {
  listWorkspaceServices,
  readWorkspacesFile,
} from "./environment-manager/workspaces.js";
import { ownerRepo } from "../hub-link/hub.js";

export function projectRepos(name: string): string[] {
  try {
    const cfg = readWorkspacesFile().workspaces[name];
    if (!cfg) return [];
    const cat = readCatalog();
    const out: string[] = [];
    for (const r of listWorkspaceServices(cfg, cat, name)) {
      const slug = ownerRepo(cat[r.repoName]);
      if (slug && !out.includes(slug)) out.push(slug);
    }
    return out;
  } catch {
    return [];
  }
}
