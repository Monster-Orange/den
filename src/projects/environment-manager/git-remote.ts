
import { REPO_NAME_RE } from "../../shared/repo-name.js";

export const SAFE_SLUG_RE = REPO_NAME_RE;

const REMOTE_RE =
  /^(?:(?:https?|ssh|git|file):\/\/[A-Za-z0-9._~@:%+/-]+|[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:[A-Za-z0-9._~+/-]+|\/[A-Za-z0-9._~@+/-]+)$/;

export function isGitRemote(spec: string): boolean {
  return !SAFE_SLUG_RE.test(spec);
}

export function isSafeRemote(remote: string): boolean {
  return REMOTE_RE.test(remote) && !remote.includes("..");
}

export function redactRemote(remote: string): string {
  return remote.replace(/^([a-z+]+:\/\/)[^@/]+@/i, "$1***@");
}

export function checkedRemote(repo: string, remote: string): string {
  const r = remote.trim();
  if (!isSafeRemote(r))
    throw new Error(
      `service catalog: ${repo}.remote is not a git URL Den can clone ` +
        `(https://, ssh://, git://, file://, user@host:path or an absolute path)`,
    );
  return r;
}
