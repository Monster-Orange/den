import { HubCallError, hubCall } from "../hub.js";

export const GROUPS_FEATURE = "groups.read";

export const GROUPS_PATH = "/api/groups";
export const GROUPS_NOT_IN_PLAN = "groups_not_in_plan";
export const INSTALL_REFUSED = "install_refused";

export type GroupLead =
  | {
      name: string;
      kind: "agent";
      of?: string;
      install?: string;
      agentId?: string;
    }
  | { name: string; kind: "person"; login?: string };

export interface GroupMember {
  role: string;
  address: string;
  name: string;
  kind: "agent" | "person";
  of?: string;
  install?: string;
  agentId?: string;
}

export interface HubGroup {
  name: string;
  slug: string;
  all: string;
  address: string;
  lead: GroupLead | null;
  escalatesTo?: string;
  members: GroupMember[];
}

export interface HubGroups {
  team: string;
  rule: string;
  groups: HubGroup[];
}

export type GroupsRead =
  | { state: "ok"; groups: HubGroups }
  | { state: "none" }
  | { state: "unavailable" }
  | { state: "refused" }
  | { state: "rejected" }
  | { state: "unreachable" }
  | { state: "absent"; noFeature?: true };

const MAX_GROUPS = 200;
const MAX_MEMBERS = 200;
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ROLE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

const text = (v: unknown, max = 200): string | undefined => {
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  // eslint-disable-next-line no-control-regex
  return s && s.length <= max && !/[\u0000-\u001f\u007f]/.test(s)
    ? s
    : undefined;
};

export const isGroupSlug = (s: unknown): s is string =>
  typeof s === "string" && SLUG.test(s);

function parseLead(v: unknown): GroupLead | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const name = text(r.name);
  if (!name) return null;
  if (r.kind === "person")
    return {
      name,
      kind: "person",
      ...(text(r.login) ? { login: text(r.login)! } : {}),
    };
  if (r.kind !== "agent") return null;
  return {
    name,
    kind: "agent",
    ...(text(r.of) ? { of: text(r.of)! } : {}),
    ...(text(r.install) ? { install: text(r.install)! } : {}),
    ...(text(r.agent_id, 128) ? { agentId: text(r.agent_id, 128)! } : {}),
  };
}

function parseMember(v: unknown): GroupMember | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const name = text(r.name);
  const role = text(r.role, 64);
  const address = text(r.address, 130);
  if (!name || !role || !ROLE.test(role) || !address) return null;
  if (r.kind !== "agent" && r.kind !== "person") return null;
  return {
    role,
    address,
    name,
    kind: r.kind,
    ...(text(r.of) ? { of: text(r.of)! } : {}),
    ...(text(r.install) ? { install: text(r.install)! } : {}),
    ...(r.kind === "agent" && text(r.agent_id, 128)
      ? { agentId: text(r.agent_id, 128)! }
      : {}),
  };
}

export function parseGroups(v: unknown): HubGroups | null {
  if (!v || typeof v !== "object") return null;
  const b = v as Record<string, unknown>;
  if (!Array.isArray(b.groups)) return null;
  const groups: HubGroup[] = [];
  for (const g of b.groups.slice(0, MAX_GROUPS)) {
    if (!g || typeof g !== "object") continue;
    const r = g as Record<string, unknown>;
    const name = text(r.name);
    if (!name || !isGroupSlug(r.slug)) continue;
    const slug = r.slug;
    const members = Array.isArray(r.members)
      ? r.members
          .slice(0, MAX_MEMBERS)
          .map(parseMember)
          .filter((m): m is GroupMember => m !== null)
      : [];
    groups.push({
      name,
      slug,
      all: `${slug}/all`,
      address: `${slug}/lead`,
      lead: parseLead(r.lead),
      ...(text(r.escalates_to) ? { escalatesTo: text(r.escalates_to)! } : {}),
      members,
    });
  }
  return {
    team: text(b.team, 64) ?? "",
    rule: b.rule === "enforce" ? "enforce" : "advise",
    groups,
  };
}

function hubBase(hubUrl: string): string | null {
  try {
    const u = new URL(hubUrl);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

export function groupHubUrl(
  hubUrl: string,
  company: string,
  slug: string,
): string | null {
  const base = hubBase(hubUrl);
  if (!base || !isGroupSlug(company) || !isGroupSlug(slug)) return null;
  return `${base}/${company}/groups/${slug}`;
}

export function groupComposeUrl(
  hubUrl: string,
  company: string,
  slug: string,
  to?: string,
): string | null {
  const page = groupHubUrl(hubUrl, company, slug);
  if (!page) return null;
  const own =
    typeof to === "string" &&
    to.startsWith(`${slug}/`) &&
    ROLE.test(to.slice(slug.length + 1)) &&
    to !== `${slug}/all`;
  return `${page}?compose=1${own ? `&to=${encodeURIComponent(to.slice(slug.length + 1))}` : ""}`;
}

export function isOwnAgent(
  m: { kind: string; agentId?: string; install?: string; of?: string },
  self: { install?: string; login?: string },
): boolean {
  if (m.kind !== "agent" || !m.agentId) return false;
  if (m.install && self.install && m.install !== self.install) return false;
  if (m.of && self.login && m.of !== self.login) return false;
  return true;
}

export async function fetchHubGroups(
  hubUrl: string,
  token: string,
  opts: { timeoutMs?: number; fetch?: typeof fetch } = {},
): Promise<GroupsRead> {
  const base = hubBase(hubUrl);
  if (!base) return { state: "unreachable" };
  try {
    const b = await hubCall(
      `${base}${GROUPS_PATH}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
      },
      { timeoutMs: 10_000, ...opts },
    );
    const groups = parseGroups(b);
    return groups ? { state: "ok", groups } : { state: "unreachable" };
  } catch (e) {
    if (!(e instanceof HubCallError)) return { state: "unreachable" };
    if (e.kind === "rejected") return { state: "rejected" };
    if (e.kind === "forbidden") {
      const code = (e.body as Record<string, unknown> | undefined)?.code;
      if (code === GROUPS_NOT_IN_PLAN) return { state: "unavailable" };
      if (code === INSTALL_REFUSED) return { state: "refused" };
      return { state: "unreachable" };
    }
    if (e.status === 404 || e.status === 405) return { state: "absent" };
    return { state: "unreachable" };
  }
}
