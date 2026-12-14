import type { WorkspaceConfig } from "../../shared/types/index.js";

export const otherProject = (
  workspaces: Record<string, WorkspaceConfig>,
  than?: string,
): string | undefined =>
  Object.keys(workspaces).find((n) => n !== "default" && n !== than);
