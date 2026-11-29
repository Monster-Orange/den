import type { OnboardCheck } from "./doctor-onboard.js";
import {
  broadRootReason,
  type BroadRootOptions,
} from "../../shared/manifest/contained-read.js";

export interface RepoRoot {
  project: string;
  repoPath: string;
}

export function repoRootLines(
  roots: readonly RepoRoot[],
  opts: BroadRootOptions = {},
): { lines: string[]; check: OnboardCheck; problem: boolean } {
  const seen = new Set<string>();
  const broad: string[] = [];
  for (const { project, repoPath } of roots) {
    const key = `${project}\0${repoPath}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const why = broadRootReason(repoPath, opts);
    if (why) broad.push(`${project}: ${repoPath} (${why})`);
  }
  const parts: string[] = [];
  if (broad.length)
    parts.push(
      `Validate refuses ${broad.length === 1 ? "this repo root" : "these repo roots"}, far too broad to read inside: ${broad.join("; ")}; fix: point the project's repo at the repo's own folder`,
    );
  const status = broad.length ? "fail" : "ok";
  const detail = parts.length
    ? parts.join("; ")
    : "every repo root is a repo's own folder";
  const mark = status === "fail" ? "✗" : "✓";
  return {
    lines: [`  Repo roots  ${mark}  ${detail}`],
    check: { id: "repo_roots", status, detail },
    problem: status === "fail",
  };
}

export async function defaultRepoRoots(): Promise<RepoRoot[]> {
  try {
    const { readWorkspacesFile, listWorkspaceServices } =
      await import("../../shared/environment-manager/workspaces.js");
    const { readCatalog } =
      await import("../../shared/environment-manager/catalog.js");
    const catalog = readCatalog();
    return Object.entries(readWorkspacesFile().workspaces ?? {}).flatMap(
      ([project, config]) =>
        listWorkspaceServices(config, catalog, project)
          .filter((s) => !!s.repoPath)
          .map((s) => ({ project, repoPath: s.repoPath })),
    );
  } catch {
    return [];
  }
}
