import type { DenApi } from "../ui/mcp/api.js";
import type { McpScope } from "../ui/mcp/scope.js";
import { scopeWorkspacesBody, softGet } from "./tool-context.js";

const UNSAFE = /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu;

export interface RunFolders {
  folders: string[];
  worktrees: false;
  note: string;
}

export async function runFolders(
  api: DenApi,
  scope: McpScope,
  workspace: string,
  services: unknown,
): Promise<RunFolders> {
  const rows = Array.isArray(services)
    ? (services as { repoPath?: unknown }[])
    : [];
  let found = rows
    .map((r) => r?.repoPath)
    .filter((p): p is string => typeof p === "string" && p !== "");
  if (!found.length) {
    const body = (await scopeWorkspacesBody(api, scope)) as {
      resolvedDirs?: Record<string, string>;
    };
    const dir = body?.resolvedDirs?.[workspace];
    found = dir ? [dir] : [];
  }
  return {
    folders: [...new Set(found)].map((p) => p.replace(UNSAFE, "?")),
    worktrees: false,
    note: "The folders listed here are the main checkouts, which these tools run. service_try with worktree runs your own worktree's branch instead, only after your person's Allow (one service, for at most 1 hour). Stacks can't run a worktree yet.",
  };
}

export async function runFoldersOf(
  api: DenApi,
  scope: McpScope,
  workspace: string,
): Promise<RunFolders> {
  const services = await softGet(api, "/api/services", {
    env: "local",
    workspace,
  });
  return runFolders(api, scope, workspace, services);
}
