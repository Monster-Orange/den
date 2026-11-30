import type { WorkspaceConfig } from "../shared/types/index.js";

export interface AgentPlace {
  workspace: string;
  project?: string;
}

export function isEmptyProject(
  ws: string,
  cfg: WorkspaceConfig | undefined,
  agents: readonly AgentPlace[],
): boolean {
  if (cfg) {
    if (Object.keys(cfg.repos ?? {}).length) return false;
    if (Object.keys(cfg.services ?? {}).length) return false;
    if ((cfg.seeded_repos ?? []).length) return false;
  }
  return !agents.some((a) => a.workspace === ws || a.project === ws);
}

export function emptyProjectTest(
  file: () => { workspaces: Record<string, WorkspaceConfig> },
  agents: () => readonly AgentPlace[],
): (ws: string) => boolean {
  let all: Record<string, WorkspaceConfig>;
  let places: readonly AgentPlace[];
  try {
    all = file().workspaces ?? {};
    places = agents();
  } catch {
    return () => false;
  }
  return (ws) => isEmptyProject(ws, all[ws], places);
}

export async function emptyProjectsNow(): Promise<(ws: string) => boolean> {
  const [w, rec, paths] = await Promise.all([
    import("../shared/environment-manager/workspaces.js"),
    import("../shared/agents/records.js"),
    import("../shared/paths.js"),
  ]);
  return emptyProjectTest(
    () => w.readWorkspacesFile(),
    () => rec.listRecords(paths.getStateDir()),
  );
}
