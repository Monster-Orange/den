import { readManifest } from "../manifest/read-manifest.js";
import { composeServiceContainers } from "../stacks/manifest-commands.js";
import { resolveStackWorkspaces } from "../stacks/status.js";
import {
  findConventionalContainer,
  pickConventionalContainer,
  runningComposeRows,
  runningComposeRowsAsync,
  runningDockerNames,
  runningDockerNamesAsync,
} from "./opctl.js";
import { pickComposeContainer } from "./compose-container.js";

export { containerMissLine } from "./compose-container.js";

export function findStackServiceContainer(
  repoName: string,
  repoPath: string | undefined,
  subsystem: string | undefined,
): string | null {
  const candidates = stackCandidates(repoName, repoPath, subsystem);
  if (!candidates?.length) return null;
  let running: string[];
  try {
    running = runningDockerNames();
  } catch {
    return null;
  }
  return candidates.find((c) => running.includes(c)) ?? null;
}

function stackCandidates(
  repoName: string,
  repoPath: string | undefined,
  subsystem: string | undefined,
  project?: string | null,
): string[] | null {
  if (!repoPath || !subsystem) return null;
  const manifest = readManifest(repoPath);
  if (!manifest?.compose) return null;
  try {
    const { stackWorkspace } = resolveStackWorkspaces(project);
    return composeServiceContainers(
      manifest,
      subsystem,
      repoName,
      stackWorkspace,
    );
  } catch {
    return null;
  }
}

export function findServiceContainer(
  repoName: string,
  repoPath?: string,
  subsystem?: string,
): string | null {
  return (
    findStackServiceContainer(repoName, repoPath, subsystem) ??
    findConventionalContainer(repoName, repoPath, subsystem) ??
    findComposeContainer(repoName, repoPath, subsystem)
  );
}

export async function findServiceContainerAsync(
  repoName: string,
  repoPath?: string,
  subsystem?: string,
  project?: string | null,
): Promise<string | null> {
  return (
    (await findNamedContainerAsync(repoName, repoPath, subsystem, project)) ??
    (await findFolderContainerAsync(repoName, repoPath, subsystem, project))
  );
}

export async function findNamedContainerAsync(
  repoName: string,
  repoPath?: string,
  subsystem?: string,
  project?: string | null,
): Promise<string | null> {
  const running = await runningDockerNamesAsync();
  if (!running) return null;
  const stack = stackCandidates(repoName, repoPath, subsystem, project);
  return (
    stack?.find((c) => running.includes(c)) ??
    pickConventionalContainer(running, repoName, repoPath, subsystem)
  );
}

function findComposeContainer(
  repoName: string,
  repoPath: string | undefined,
  subsystem: string | undefined,
): string | null {
  if (!repoPath || !subsystem) return null;
  try {
    const rows = runningComposeRows();
    return pickComposeContainer(rows, repoName, repoPath, subsystem);
  } catch {
    return null;
  }
}

export async function findFolderContainerAsync(
  repoName: string,
  repoPath: string | undefined,
  subsystem: string | undefined,
  project?: string | null,
): Promise<string | null> {
  if (!repoPath || !subsystem) return null;
  try {
    const rows = await runningComposeRowsAsync();
    return rows
      ? pickComposeContainer(rows, repoName, repoPath, subsystem, project)
      : null;
  } catch {
    return null;
  }
}
