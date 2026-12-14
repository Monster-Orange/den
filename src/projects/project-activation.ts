import type { WorkspaceConfig } from "../shared/types/index.js";
import { listRecords } from "../shared/agents/records.js";
import { getStateDir } from "../shared/paths.js";
import { isEmptyProject } from "./empty-project.js";
import {
  activateWorkspace,
  createWorkspace,
  readWorkspacesFile,
  setActiveWorkspace,
  writeWorkspacesFile,
} from "./environment-manager/workspaces.js";

export { requireProject } from "./environment-manager/require-project.js";

const DEFAULT = "default";

export interface Activated {
  deactivated: string | null;
}

export function retireEmptyDefault(project: string): string | null {
  if (project === DEFAULT) return null;
  const file = readWorkspacesFile();
  const def = file.workspaces[DEFAULT];
  if (!def || !file.workspaces[project] || !file.active.includes(DEFAULT))
    return null;
  if (file.active.some((n) => n !== DEFAULT && n !== project)) return null;
  const own = { ...def, seeded_repos: undefined };
  if (!isEmptyProject(DEFAULT, own, listRecords(getStateDir()))) return null;
  file.active = [project];
  if (!file.focus || file.focus === DEFAULT) file.focus = project;
  writeWorkspacesFile(file);
  return DEFAULT;
}

export const createEmptyProject = (name: string): string =>
  createWorkspace(name, { services: {} });

function firstTime(project: string, turnOn: (name: string) => void): Activated {
  const was = readWorkspacesFile().active.includes(project);
  turnOn(project);
  return { deactivated: was ? null : retireEmptyDefault(project) };
}

export const activateProject = (project: string): Activated =>
  firstTime(project, activateWorkspace);

export const useProject = (project: string): Activated =>
  firstTime(project, setActiveWorkspace);

export function createProject(
  name: string,
  config: WorkspaceConfig,
  opts: { fixtureMade?: boolean } = {},
): Activated & { slug: string } {
  const first = Object.keys(readWorkspacesFile().workspaces).every(
    (n) => n === DEFAULT,
  );
  const slug = createWorkspace(name, config, opts);
  return { slug, deactivated: first ? retireEmptyDefault(slug) : null };
}
