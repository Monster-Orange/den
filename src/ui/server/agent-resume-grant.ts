export const AGENT_RESUME_ACTION = "agent_resume";

export const AGENT_RESUME_ROUTE =
  /^\/api\/workspaces\/([^/]+)\/agents\/([^/]+)\/resume$/;

export interface ResumingAgent {
  actor: string;
  workspace: string;
  grants: readonly string[];
}

export function agentResumeRefusal(
  p: ResumingAgent,
  ws: string,
  id: string,
  actions: readonly string[],
): string | null {
  if (!actions.includes(AGENT_RESUME_ACTION))
    return `${p.actor} can't resume agents: the org config's mcp.actions doesn't list ${AGENT_RESUME_ACTION}.`;
  if (ws !== p.workspace && !p.grants.includes(ws))
    return `${p.actor} can resume agents of project ${p.workspace} only${p.grants.length ? ` (or ${p.grants.join(", ")}, its grants)` : ""}, not ${ws}.`;
  if (`agent:${id}` === p.actor) return `${p.actor} can't resume itself.`;
  return null;
}

export function agentResumeTarget(
  pathname: string,
): { ws: string; id: string } | null {
  const m = AGENT_RESUME_ROUTE.exec(pathname);
  if (!m) return null;
  try {
    return { ws: decodeURIComponent(m[1]), id: decodeURIComponent(m[2]) };
  } catch {
    return null;
  }
}

export const AGENT_IMPORT_ACTION = "agent_import";

export const AGENT_IMPORT_ROUTE =
  /^\/api\/workspaces\/([^/]+)\/conversations(?:\/([^/]+)\/import)?$/;

export function agentImportRefusal(
  p: ResumingAgent,
  ws: string,
  actions: readonly string[],
): string | null {
  if (!actions.includes(AGENT_IMPORT_ACTION))
    return `${p.actor} can't bring in conversations: the org config's mcp.actions doesn't list ${AGENT_IMPORT_ACTION}.`;
  if (ws !== p.workspace && !p.grants.includes(ws))
    return `${p.actor} can bring in conversations of project ${p.workspace} only${p.grants.length ? ` (or ${p.grants.join(", ")}, its grants)` : ""}, not ${ws}.`;
  return null;
}

export const AGENT_IMPORT_HELD =
  "bringing a conversation in is a held write: ask with agent_import (POST /api/approvals); the person allows it";

export function agentImportTarget(
  pathname: string,
): { ws: string; imports: boolean } | null {
  const m = AGENT_IMPORT_ROUTE.exec(pathname);
  if (!m) return null;
  try {
    return { ws: decodeURIComponent(m[1]), imports: m[2] !== undefined };
  } catch {
    return null;
  }
}
