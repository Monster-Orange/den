import {
  readWorkspacesFile,
  writeWorkspacesFile,
} from "../projects/environment-manager/workspaces.js";
import type { WorkspacesFile } from "../shared/types/index.js";
import { callerName } from "../logs-audit/config-audit.js";
import { forgetLinkSeen } from "./hub-links-seen.js";
import { WORKSPACE_NAME_MAX } from "../projects/workspace-name.js";
import { parseHubCreate, type HubCreate } from "./hub-project-create.js";
import { hubOrigin, readHubBinding, type HubBinding } from "./hub-binding.js";
import { getStateDir } from "../shared/paths.js";

export interface HubProjectLink {
  id: string;
  slug: string;
  name: string;
  hub?: LinkHub;
}

export interface LinkHub {
  origin: string;
  company?: string;
}

function boundNow(): HubBinding | null {
  try {
    return readHubBinding(getStateDir());
  } catch {
    return null;
  }
}

export function isLinkElsewhere(
  link: HubProjectLink,
  bound: HubBinding | null,
): boolean {
  if (!link.hub || !bound) return false;
  if (link.hub.origin !== bound.origin) return true;
  return Boolean(
    link.hub.company && bound.company && link.hub.company !== bound.company,
  );
}

export const HUB_PROJECT_ID_RE =
  /^(?:proj_[a-z0-9]{1,40}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

const plain = (v: unknown, max: number): string =>
  typeof v === "string"
    ? v
        .replace(/[^\x20-\x7e\u00a0-\uffff]/g, "")
        .trim()
        .slice(0, max)
    : "";

export function parseHubProjectLink(v: unknown): HubProjectLink | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const id = plain(o.id, 64);
  if (!HUB_PROJECT_ID_RE.test(id)) return null;
  const slug = plain(o.slug, 100) || id;
  const h = (o.hub ?? null) as Record<string, unknown> | null;
  const origin = h && typeof h.origin === "string" ? hubOrigin(h.origin) : "";
  const company = h ? plain(h.company, 100) : "";
  return {
    id,
    slug,
    name: plain(o.name, 200) || slug,
    ...(origin ? { hub: { origin, ...(company ? { company } : {}) } } : {}),
  };
}

export function hubProjectOf(
  ws: string,
  read: () => WorkspacesFile = readWorkspacesFile,
  bound: () => HubBinding | null = boundNow,
): HubProjectLink | null {
  try {
    const link = parseHubProjectLink(read().workspaces[ws]?.hub_project);
    return link && !isLinkElsewhere(link, bound()) ? link : null;
  } catch {
    return null;
  }
}

export function hubLinkElsewhere(
  ws: string,
  read: () => WorkspacesFile = readWorkspacesFile,
  bound: () => HubBinding | null = boundNow,
): HubProjectLink | null {
  try {
    const link = parseHubProjectLink(read().workspaces[ws]?.hub_project);
    return link && isLinkElsewhere(link, bound()) ? link : null;
  } catch {
    return null;
  }
}

export function hubElsewhereMap(
  names: string[],
  read: () => WorkspacesFile = readWorkspacesFile,
  bound: () => HubBinding | null = boundNow,
): Record<string, true> {
  const out: Record<string, true> = {};
  try {
    const file = read();
    const b = bound();
    for (const ws of names) {
      const link = parseHubProjectLink(file.workspaces[ws]?.hub_project);
      if (link && isLinkElsewhere(link, b)) out[ws] = true;
    }
  } catch {
    /* empty */
  }
  return out;
}

export function setHubProject(
  ws: string,
  link: HubProjectLink | null,
  by: string = callerName(),
): void {
  const file = readWorkspacesFile();
  const cfg = file.workspaces[ws];
  if (!cfg) throw new Error(`project "${ws}" does not exist`);
  const next = { ...cfg };
  const was = parseHubProjectLink(cfg.hub_project);
  if (link) {
    const ok = parseHubProjectLink(link);
    if (!ok) throw new Error(`"${link.id}" is not a Hub project id`);
    const b = ok.hub ? null : boundNow();
    next.hub_project = b
      ? {
          ...ok,
          hub: {
            origin: b.origin,
            ...(b.company ? { company: b.company } : {}),
          },
        }
      : ok;
    if (was?.id !== ok.id) delete next.hub_rename;
    delete next.hub_create;
  } else {
    const last = parseHubProjectLink(cfg.hub_project)?.name?.trim();
    if (last) next.name = last.slice(0, WORKSPACE_NAME_MAX);
    delete next.hub_project;
    delete next.hub_rename;
  }
  file.workspaces[ws] = next;
  writeWorkspacesFile(file, by);
  if (!link) forgetLinkSeen(ws);
}

export interface HubRename {
  to: string;
  held: string;
  url?: string;
  askedAt: string;
}

export function parseHubRename(v: unknown): HubRename | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const to = plain(o.to, WORKSPACE_NAME_MAX);
  const held = plain(o.held, 100);
  if (!to || !held) return null;
  const url = plain(o.url, 2048);
  const at = typeof o.askedAt === "string" ? Date.parse(o.askedAt) : NaN;
  return {
    to,
    held,
    ...(/^https?:\/\//.test(url) ? { url } : {}),
    askedAt: new Date(Number.isNaN(at) ? 0 : at).toISOString(),
  };
}

export function hubRenameOf(
  ws: string,
  read: () => WorkspacesFile = readWorkspacesFile,
): HubRename | null {
  try {
    return parseHubRename(read().workspaces[ws]?.hub_rename);
  } catch {
    return null;
  }
}

export function setHubRename(
  ws: string,
  r: HubRename | null,
  by: string = callerName(),
): void {
  const file = readWorkspacesFile();
  const cfg = file.workspaces[ws];
  if (!cfg) throw new Error(`project "${ws}" does not exist`);
  const next = { ...cfg };
  const ok = r ? parseHubRename(r) : null;
  if (ok) next.hub_rename = ok;
  else delete next.hub_rename;
  file.workspaces[ws] = next;
  writeWorkspacesFile(file, by);
}

export function hubCreateOf(
  ws: string,
  read: () => WorkspacesFile = readWorkspacesFile,
): HubCreate | null {
  try {
    return parseHubCreate(read().workspaces[ws]?.hub_create);
  } catch {
    return null;
  }
}

export function setHubCreate(
  ws: string,
  c: HubCreate | null,
  by: string = callerName(),
): void {
  const file = readWorkspacesFile();
  const cfg = file.workspaces[ws];
  if (!cfg) throw new Error(`project "${ws}" does not exist`);
  const next = { ...cfg };
  const ok = c ? parseHubCreate(c) : null;
  if (ok) next.hub_create = ok;
  else if (!("hub_create" in next)) return;
  else delete next.hub_create;
  file.workspaces[ws] = next;
  writeWorkspacesFile(file, by);
}

export interface HubProjectChoice {
  id: string;
  slug: string;
  name: string;
  why?: "repo" | "name";
}

export function readHubProjectChoices(body: unknown): {
  suggestions: HubProjectChoice[];
  projects: HubProjectChoice[];
} {
  const list = (v: unknown, withWhy: boolean): HubProjectChoice[] =>
    (Array.isArray(v) ? v : []).flatMap((x) => {
      const o = (x ?? {}) as Record<string, unknown>;
      const link = parseHubProjectLink({
        id: o.project_id ?? o.id,
        slug: o.slug,
        name: o.name,
      });
      if (!link) return [];
      const why = o.why === "repo" || o.why === "name" ? o.why : undefined;
      return [withWhy && why ? { ...link, why } : link];
    });
  const b = (body ?? {}) as Record<string, unknown>;
  return {
    suggestions: list(b.suggestions, true),
    projects: list(b.projects, false),
  };
}

export function pickHubProject(
  typed: string,
  projects: HubProjectChoice[],
): HubProjectChoice | null {
  const t = typed.trim().toLowerCase();
  return (
    projects.find((p) => p.id === typed.trim()) ??
    projects.find((p) => p.slug.toLowerCase() === t) ??
    projects.find((p) => p.name.toLowerCase() === t) ??
    null
  );
}
