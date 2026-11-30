import * as path from "path";
import { readCatalog } from "../shared/environment-manager/catalog.js";
import {
  listWorkspaceServices,
  readWorkspacesFile,
} from "../shared/environment-manager/workspaces.js";

export function projectRepoDirsOf(name: string): string[] {
  try {
    const cfg = readWorkspacesFile().workspaces?.[name];
    if (!cfg) return [];
    return listWorkspaceServices(cfg, readCatalog(), name)
      .map((r) => r.repoPath)
      .filter((p) => !!p && path.isAbsolute(p));
  } catch {
    return [];
  }
}

export function projectRepoDirs(): string[] {
  try {
    const cat = readCatalog();
    const wss = readWorkspacesFile().workspaces ?? {};
    return [
      ...new Set(
        Object.entries(wss).flatMap(([name, cfg]) =>
          listWorkspaceServices(cfg, cat, name)
            .map((r) => r.repoPath)
            .filter((p) => !!p && path.isAbsolute(p)),
        ),
      ),
    ];
  } catch {
    return [];
  }
}
