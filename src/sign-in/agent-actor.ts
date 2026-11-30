import type { IncomingHttpHeaders } from "http";

export const AUDIT_HEADERS = {
  actor: "x-den-actor",
  client: "x-den-mcp-client",
  clientVersion: "x-den-mcp-client-version",
  pid: "x-den-mcp-pid",
  session: "x-den-mcp-session",
  agent: "x-den-mcp-agent",
  workspace: "x-den-mcp-workspace",
} as const;

export const AGENT_ACTOR_RE = /^agent:[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const WORKSPACE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export interface AgentInfo {
  client: string;
  clientVersion: string;
  mcpPid: number | null;
  session: string;
  agent?: string;
  workspace?: string;
}

export interface AgentActor extends AgentInfo {
  kind: "agent";
  unverified?: true;
}

export type Actor = AgentActor | null;

function clean(v: unknown, max = 64): string {
  const s = Array.isArray(v) ? v[0] : v;
  return String(s ?? "")
    .replace(/[^\x20-\x7e]/g, "")
    .trim()
    .slice(0, max);
}

export function agentAuditHeaders(info: AgentInfo): Record<string, string> {
  return {
    [AUDIT_HEADERS.actor]: "agent",
    [AUDIT_HEADERS.client]: clean(info.client) || "unknown",
    [AUDIT_HEADERS.clientVersion]: clean(info.clientVersion) || "unknown",
    [AUDIT_HEADERS.pid]: info.mcpPid === null ? "" : String(info.mcpPid),
    [AUDIT_HEADERS.session]: clean(info.session).replace(/[^A-Za-z0-9-]/g, ""),
    ...(info.agent && AGENT_ACTOR_RE.test(info.agent)
      ? { [AUDIT_HEADERS.agent]: info.agent }
      : {}),
    ...(info.workspace && WORKSPACE_NAME_RE.test(info.workspace)
      ? { [AUDIT_HEADERS.workspace]: info.workspace }
      : {}),
  };
}

export function actorFromHeaders(
  headers: IncomingHttpHeaders | Record<string, string | undefined>,
): Actor {
  const h = headers as Record<string, string | string[] | undefined>;
  if (clean(h[AUDIT_HEADERS.actor]) !== "agent") return null;
  const pid = clean(h[AUDIT_HEADERS.pid], 10);
  const agent = clean(h[AUDIT_HEADERS.agent], 80);
  const workspace = clean(h[AUDIT_HEADERS.workspace], 80);
  return {
    kind: "agent",
    client: clean(h[AUDIT_HEADERS.client]) || "unknown",
    clientVersion: clean(h[AUDIT_HEADERS.clientVersion], 32) || "unknown",
    mcpPid: /^\d+$/.test(pid) ? Number(pid) : null,
    session: clean(h[AUDIT_HEADERS.session]).replace(/[^A-Za-z0-9-]/g, ""),
    ...(AGENT_ACTOR_RE.test(agent) ? { agent } : {}),
    ...(WORKSPACE_NAME_RE.test(workspace) ? { workspace } : {}),
  };
}

export function actorLabel(actor: AgentActor): string {
  const who = actor.agent ?? "agent";
  const ws = actor.workspace ? `project ${actor.workspace}, ` : "";
  return (
    `${who} ${actor.client} ${actor.clientVersion} ` +
    `(${ws}mcp pid ${actor.mcpPid ?? "?"}, session ${actor.session || "?"})` +
    (actor.unverified ? " (unverified)" : "")
  );
}
