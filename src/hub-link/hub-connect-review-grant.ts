import { createHash } from "crypto";
import { isCatchAllProject } from "../projects/catch-all-project.js";

export const REVIEW_MAX_PROJECTS = 50;
export const REVIEW_MAX_BYTES = 6144;
const KEY = /^[a-z0-9-]{1,64}$/;
const TEXT_MAX = 200;

export interface ReviewProject {
  key: string;
  name: string;
  repos: string[];
  empty?: boolean;
}

export type FallbackCode =
  | "empty"
  | "too-many"
  | "too-big"
  | "bad-key"
  | "twice"
  | "old-hub"
  | "other-list"
  | "bad-answer"
  | "rebind";

export type ReviewParam =
  | { ok: true; param: string; hash: string; keys: string[] }
  | { ok: false; why: string; code: FallbackCode };

export function reviewParam(projects: ReviewProject[]): ReviewParam {
  const list = projects.filter((p) => !isCatchAllProject(p.key) && !p.empty);
  if (!list.length)
    return { ok: false, why: "no projects to link", code: "empty" };
  if (list.length > REVIEW_MAX_PROJECTS)
    return {
      ok: false,
      why: `more than ${REVIEW_MAX_PROJECTS} projects`,
      code: "too-many",
    };
  const seen = new Set<string>();
  for (const p of list) {
    if (!KEY.test(p.key))
      return {
        ok: false,
        why: `project "${p.key.slice(0, 64)}" has a name Hub can't match (a-z, 0-9 and -, at most 64)`,
        code: "bad-key",
      };
    if (seen.has(p.key))
      return {
        ok: false,
        why: `project "${p.key}" is listed twice`,
        code: "twice",
      };
    seen.add(p.key);
  }
  const body = list.map((p) => ({
    key: p.key,
    name: p.name.slice(0, TEXT_MAX),
    repos: p.repos,
  }));
  const param = Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
  if (param.length > REVIEW_MAX_BYTES)
    return { ok: false, why: "the list is over 6 KB", code: "too-big" };
  return {
    ok: true,
    param,
    hash: createHash("sha256").update(param).digest("hex"),
    keys: [...seen],
  };
}

export interface GrantLink {
  key: string;
  project: { id: string; slug: string; name: string };
  how: "linked" | "created";
}
export interface GrantSkip {
  key: string;
  why: "person" | "failed" | "permission";
  detail?: string;
}

export type GrantReview =
  | { ok: true; links: GrantLink[]; skipped: GrantSkip[] }
  | { ok: false; why: string; code: FallbackCode };

const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim() && v.length <= TEXT_MAX ? v : null;
const bad = (
  why = "Hub's answer about the projects isn't one Den reads",
  code: FallbackCode = "bad-answer",
) => ({ ok: false, why, code }) as const;

export function parseGrantReview(
  raw: unknown,
  sent: { hash: string; keys: string[] },
): GrantReview {
  if (raw === undefined || raw === null)
    return bad("this Hub doesn't link projects in Connect yet", "old-hub");
  if (typeof raw !== "object") return bad();
  const r = raw as Record<string, unknown>;
  if (r.version !== 1) return bad();
  if (r.projects_hash !== sent.hash)
    return bad("Hub's answer is for another list of projects", "other-list");
  if (!Array.isArray(r.links) || !Array.isArray(r.skipped)) return bad();
  const want = new Set(sent.keys);
  const got = new Set<string>();
  const take = (k: unknown): string | null => {
    if (typeof k !== "string" || !want.has(k) || got.has(k)) return null;
    got.add(k);
    return k;
  };
  const links: GrantLink[] = [];
  for (const l of r.links as unknown[]) {
    const o = (l ?? {}) as Record<string, unknown>;
    const key = take(o.key);
    const p = (o.project ?? {}) as Record<string, unknown>;
    const id = text(p.id);
    const slug = text(p.slug);
    const name = text(p.name);
    if (!key || !id || !slug || !name) return bad();
    if (o.how !== "linked" && o.how !== "created") return bad();
    links.push({ key, project: { id, slug, name }, how: o.how });
  }
  const skipped: GrantSkip[] = [];
  for (const s of r.skipped as unknown[]) {
    const o = (s ?? {}) as Record<string, unknown>;
    const key = take(o.key);
    if (!key) return bad();
    if (o.why !== "person" && o.why !== "failed" && o.why !== "permission")
      return bad();
    const detail = text(o.detail);
    skipped.push({ key, why: o.why, ...(detail ? { detail } : {}) });
  }
  if (got.size !== want.size) return bad();
  return { ok: true, links, skipped };
}
