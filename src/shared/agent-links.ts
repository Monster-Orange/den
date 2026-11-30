import { isServerScope } from "./agents/server-agent.js";
import { isLoopbackUrl } from "../edge/web-url-check.js";
import { readWebUrl } from "../edge/web-url.js";
import type { UserConfig } from "./den-config.js";

export const ADDRESS_SETTING_PAGE = "/settings#server.address";

export const SERVER_AGENT_PAGE = "/server-agent";

export function agentPagePath(
  project: string | undefined,
  agent: string | undefined,
): string {
  if (isServerScope(project)) return SERVER_AGENT_PAGE;
  if (!project) return "/agents";
  const p = `/agents?project=${encodeURIComponent(project)}`;
  return agent ? `${p}&agent=${encodeURIComponent(agent)}` : p;
}

export function allowPath(
  agent: string | undefined,
  project: string | undefined,
): string {
  if (isServerScope(project)) return SERVER_AGENT_PAGE;
  if (!agent) return "/agents";
  const q = new URLSearchParams();
  if (project) q.set("project", project);
  q.set("agent", agent);
  return `/agents?${q.toString()}`;
}

export function peopleAddress(url: string | null | undefined): string | null {
  if (typeof url !== "string" || !url.trim()) return null;
  return isLoopbackUrl(url) ? null : url;
}

export function peopleWebUrl(read?: () => UserConfig): string | null {
  return peopleAddress((read ? readWebUrl(read) : readWebUrl())?.url);
}

export function allowLink(
  url: string | null | undefined,
  agent: string | undefined,
  project: string | undefined,
): string | null {
  const at = peopleAddress(url);
  return at ? fullLink(at, allowPath(agent, project)) : null;
}

export function fullLink(url: string, path: string): string {
  return `${url.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

export interface AgentLinks {
  agent: string;
  project?: string;
  notifications: string;
  allow: string;
}

export function agentLinks(
  url: string | null | undefined,
  ws: string,
  id: string,
): AgentLinks | null {
  const at = peopleAddress(url);
  if (!at) return null;
  const server = isServerScope(ws);
  return {
    agent: fullLink(
      at,
      server
        ? SERVER_AGENT_PAGE
        : `/p/${encodeURIComponent(ws)}/agents/${encodeURIComponent(id)}`,
    ),
    ...(server
      ? {}
      : {
          project: fullLink(
            at,
            `/agents?${new URLSearchParams({ project: ws }).toString()}`,
          ),
        }),
    notifications: fullLink(at, "/settings#notifications"),
    allow: fullLink(at, allowPath(id, ws)),
  };
}

export function addressNotSetNote(): string {
  return `This Den's address for people (web.url) is not set, so there are no links to give. A person sets it in Settings (${ADDRESS_SETTING_PAGE}). Never give a localhost or 127.0.0.1 link: it works only on this machine.`;
}

export function addressBriefLine(url: string | null | undefined): string {
  const at = peopleAddress(url);
  return at
    ? `Den's address for people: ${at}. Give full links, never 127.0.0.1.`
    : `Den's address for people is not set (Settings, ${ADDRESS_SETTING_PAGE}): give no links, never 127.0.0.1.`;
}
