
import type {
  Environment,
  ServiceCatalog,
  ServiceManagementConfig,
} from "../../shared/types/index.js";
import { orgOfRepo, type WorkOrgsConfig } from "../org-sources.js";

export interface OpenLink {
  label: string;
  url: string;
}

function httpOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return `${u.origin}/`;
  } catch {
    return null;
  }
}

function httpUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

export function openUrlFor(
  svc: ServiceManagementConfig | undefined,
  env: Environment,
): string | null {
  if (!svc) return null;
  const declared = httpUrl(svc.urls?.[env]);
  if (declared) return declared;
  const health = svc.health?.[env];
  if (!health || !("url" in health)) return null;
  return httpOrigin((health as { url?: string }).url);
}

export function linksFor(
  svc: ServiceManagementConfig | undefined,
  env: Environment,
): OpenLink[] {
  const out: OpenLink[] = [];
  for (const l of svc?.links ?? []) {
    const url = httpUrl(l.urls?.[env]);
    if (url && l.label) out.push({ label: l.label, url });
  }
  return out;
}

export function orgOf(
  repo: string,
  catalog: ServiceCatalog,
  orgs: WorkOrgsConfig = {},
): string {
  return orgOfRepo(repo, catalog, orgs);
}

export interface OrgDisplay {
  label?: string;
  color?: string;
}

export function listOrgs(
  catalog: ServiceCatalog,
  configured: WorkOrgsConfig = {},
): Array<{ id: string; label: string; color?: string; configured: boolean }> {
  const ids = new Set<string>(Object.keys(configured));
  for (const repo of Object.keys(catalog)) {
    const o = orgOf(repo, catalog, configured);
    if (o) ids.add(o);
  }
  return [...ids].map((id) => ({
    id,
    label: configured[id]?.label ?? id,
    ...(configured[id]?.color ? { color: configured[id].color } : {}),
    configured: Object.prototype.hasOwnProperty.call(configured, id),
  }));
}
