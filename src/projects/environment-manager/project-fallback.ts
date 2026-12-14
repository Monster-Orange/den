import type { WorkspaceConfig } from "../../shared/types/index.js";

export const otherProject = (
  workspaces: Record<string, WorkspaceConfig>,
  than?: string,
): string | undefined =>
  Object.keys(workspaces).find((n) => n !== "default" && n !== than);

export class OnlyActiveProjectError extends Error {
  readonly code = "only_active_project";
  constructor(name: string) {
    super(
      `"${name}" is the only active project; activate another one before turning it off`,
    );
  }
}
