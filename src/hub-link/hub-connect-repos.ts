import { isRepoName } from "../projects/repo-name.js";

export const CONNECT_REPOS_MAX = 50;

export function connectRepos(
  projects: readonly string[],
  reposOf: (ws: string) => string[],
  isServer: (ws: string) => boolean = () => false,
): string[] {
  const out = new Set<string>();
  for (const ws of projects) {
    if (isServer(ws)) continue;
    for (const r of reposOf(ws)) {
      const x = r.toLowerCase();
      if (isRepoName(x)) out.add(x);
    }
  }
  return [...out];
}
