import { readManifest } from "../../shared/manifest/read-manifest.js";
import { composeServiceContainers } from "../../shared/stacks/manifest-commands.js";
import { resolveStackWorkspaces } from "../../shared/stacks/status.js";
import {
  findConventionalContainer,
  pickConventionalContainer,
  runningDockerNames,
  runningDockerNamesAsync,
} from "./opctl.js";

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
): string[] | null {
  if (!repoPath || !subsystem) return null;
  const manifest = readManifest(repoPath);
  if (!manifest?.compose) return null;
  try {
    const { stackWorkspace } = resolveStackWorkspaces();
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
    findConventionalContainer(repoName, repoPath, subsystem)
  );
}

export async function findServiceContainerAsync(
  repoName: string,
  repoPath?: string,
  subsystem?: string,
): Promise<string | null> {
  const running = await runningDockerNamesAsync();
  if (!running) return null;
  const stack = stackCandidates(repoName, repoPath, subsystem);
  return (
    stack?.find((c) => running.includes(c)) ??
    pickConventionalContainer(running, repoName, repoPath, subsystem)
  );
}
