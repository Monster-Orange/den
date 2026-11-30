
import { execSync } from "child_process";
import * as fs from "fs";
import { isPlaceholderGithubOrg } from "../../shared/den-config.js";

export interface GitHubCoords {
  owner: string;
  repo: string;
}

export function getGitRemoteOrigin(repoPath: string): string | null {
  try {
    return execSync("git remote get-url origin", {
      cwd: repoPath,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf-8",
    }).trim();
  } catch {
    return null;
  }
}

export function parseGitHubOwnerRepo(remoteUrl: string): GitHubCoords | null {
  const httpsMatch = remoteUrl.match(
    /^https?:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/,
  );
  if (httpsMatch) {
    return { owner: httpsMatch[1], repo: httpsMatch[2] };
  }

  const sshMatch = remoteUrl.match(
    /^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?$/,
  );
  if (sshMatch) {
    return { owner: sshMatch[1], repo: sshMatch[2] };
  }

  return null;
}

export function getGitHubCoords(repoPath: string): GitHubCoords | null {
  const origin = getGitRemoteOrigin(repoPath);
  if (!origin) return null;
  return parseGitHubOwnerRepo(origin);
}

export function distributionGitHubOwner(distRoot: string): string | null {
  try {
    const top = execSync("git rev-parse --show-toplevel", {
      cwd: distRoot,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf-8",
    }).trim();
    if (!top || fs.realpathSync(top) !== fs.realpathSync(distRoot)) return null;
  } catch {
    return null;
  }
  return getGitHubCoords(distRoot)?.owner ?? null;
}

export function managedReposOrg(
  githubOrg: string | undefined,
  distRoot: string,
): string | null {
  const set = githubOrg?.trim();
  const configured = set && !isPlaceholderGithubOrg(set) ? set : "";
  const org = configured || distributionGitHubOwner(distRoot);
  return org && /^[A-Za-z0-9][A-Za-z0-9-]*$/.test(org) ? org : null;
}
