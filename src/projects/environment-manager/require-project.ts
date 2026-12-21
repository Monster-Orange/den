import { getFocusedWorkspaceName } from "./workspaces.js";

export class ProjectRequiredError extends Error {
  readonly code = "project_required";
  constructor() {
    super("name a project");
  }
}

export function requireProject(named?: string | null): string {
  const project = named || getFocusedWorkspaceName();
  if (!project) throw new ProjectRequiredError();
  return project;
}
