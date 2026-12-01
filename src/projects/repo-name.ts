export const REPO_OWNER_MAX = 39;
export const REPO_NAME_MAX = 100;

export const REPO_NAME_RE = new RegExp(
  `^([A-Za-z0-9][A-Za-z0-9_-]{0,${REPO_OWNER_MAX - 1}})` +
    `/((?!\\.{1,2}$)(?!-)[A-Za-z0-9._-]{1,${REPO_NAME_MAX}})$`,
);

export function parseRepoName(
  v: unknown,
): { owner: string; name: string } | null {
  if (typeof v !== "string") return null;
  const m = REPO_NAME_RE.exec(v);
  return m ? { owner: m[1]!, name: m[2]! } : null;
}

export function isRepoName(v: unknown): v is string {
  return parseRepoName(v) !== null;
}
