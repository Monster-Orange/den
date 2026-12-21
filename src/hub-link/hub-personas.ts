import * as yaml from "yaml";
import { hubCall, HubCallError } from "./hub.js";
import {
  clearHubOffers,
  hasHubText,
  HUB_SLUG_RE,
  hubKey,
  hubOffersKey,
  hubSettings,
  offeredHubPersonas,
  keepHubSettings,
  keepHubText,
  writeHubOffers,
  writeHubStatus,
  type HubOffer,
  type HubPersonaMeta,
  type HubPersonaText,
  type HubRetired,
} from "../shared/agents/hub-personas.js";
import { MAX_INSTRUCTIONS } from "../shared/agents/persona-store.js";

export const PERSONAS_PATH = "/api/personas";
const MAX_PERSONAS = 200;

export interface UnapprovedHubPersona {
  id: string;
  slug: string;
  name: string;
}

export type HubPersonasSync =
  | { state: "ok"; count: number; unapproved?: UnapprovedHubPersona[] }
  | { state: "unlinked" | "none" | "rejected" | "unreachable" };

type Row = Omit<HubPersonaText, "instructions">;

const line = (v: unknown, max: number): string =>
  typeof v === "string"
    ? [...v.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim()]
        .slice(0, max)
        .join("")
    : "";

const VISIBILITY = ["private", "team", "company"] as const;

function metaOf(r: Record<string, unknown>): HubPersonaMeta {
  const share = (r.share ?? {}) as Record<string, unknown>;
  const by = (r.by ?? {}) as Record<string, unknown>;
  const visibility = VISIBILITY.find((v) => v === r.visibility);
  const id = line(r.id, 80);
  const owner = line(by.name, 60) || line(r.owner, 60);
  const shared = Array.isArray(share.names)
    ? share.names
        .map((n) => line(n, 60))
        .filter(Boolean)
        .slice(0, 20)
    : [];
  return {
    ...(/^[A-Za-z0-9_-]+$/.test(id) ? { id } : {}),
    ...(visibility ? { visibility } : {}),
    ...(owner ? { owner } : {}),
    ...(shared.length ? { shared } : {}),
    ...(by.you === true ? { you: true } : {}),
    ...(r.draft === true ? { draft: true } : {}),
  };
}

function parseRow(v: unknown): Row | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (typeof r.slug !== "string" || !HUB_SLUG_RE.test(r.slug)) return null;
  if (!Number.isSafeInteger(r.version) || (r.version as number) < 1)
    return null;
  const role = line(r.role, 64);
  const category = line(r.category, 64);
  return {
    ...metaOf(r),
    settings: hubSettings(r),
    slug: r.slug,
    version: r.version as number,
    name: line(r.name, 40) || r.slug.slice(0, 40),
    summary: line(r.summary, 200),
    ...(role ? { role } : {}),
    ...(category ? { category } : {}),
  };
}

const FRONT_MATTER = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;

export function instructionsOf(body: string): string {
  return body.replace(/\r\n?/g, "\n").replace(FRONT_MATTER, "").trim();
}

function parseBody(row: Row, body: unknown): HubPersonaText | null {
  if (typeof body !== "string" || body.length > MAX_INSTRUCTIONS) return null;
  const text = body.replace(/\r\n?/g, "\n");
  const m = FRONT_MATTER.exec(text);
  let fm: Record<string, unknown> = {};
  try {
    const v = m ? (yaml.parse(m[1]) as unknown) : null;
    if (v && typeof v === "object") fm = v as Record<string, unknown>;
  } catch {
    return null;
  }
  const instructions = text.slice(m ? m[0].length : 0).trim();
  // eslint-disable-next-line no-control-regex
  if (!instructions || /[\x00-\x08\x0b-\x1f\x7f-\x9f‪-‮⁦-⁩]/.test(instructions))
    return null;
  const role = row.role ?? line(fm.role, 64);
  const category = row.category ?? line(fm.category, 64);
  return {
    ...row,
    ...(role ? { role } : {}),
    ...(category ? { category } : {}),
    instructions,
  };
}

function parseRetired(v: unknown): HubRetired | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const { id } = metaOf(r);
  if (!id || typeof r.slug !== "string" || !HUB_SLUG_RE.test(r.slug))
    return null;
  return { id, slug: r.slug };
}

function lostApproval(
  stateDir: string,
  key: string,
  listed: readonly unknown[],
  retired: readonly HubRetired[],
): UnapprovedHubPersona[] {
  if (hubOffersKey(stateDir) !== key || !listed.every(parseRow)) return [];
  const still = new Set([
    ...listed.map((r) => (r as { id?: unknown } | null)?.id),
    ...retired.map((r) => r.id),
  ]);
  return offeredHubPersonas(stateDir).flatMap(({ offer, persona }) =>
    offer.id && !still.has(offer.id)
      ? [
          {
            id: offer.id,
            slug: offer.slug,
            name: persona.displayName ?? offer.slug,
          },
        ]
      : [],
  );
}

export async function syncHubPersonas(
  stateDir: string,
  hub: { url: string; token: string; company?: string } | null,
  opts: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<HubPersonasSync> {
  if (!hub) {
    clearHubOffers(stateDir);
    return { state: "unlinked" };
  }
  const base = hub.url.replace(/\/+$/, "");
  const key = hubKey(`${base} ${hub.company ?? ""}`);
  const get = (path: string) =>
    hubCall(
      `${base}${path}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${hub.token}`,
          Accept: "application/json",
        },
      },
      opts,
    );
  try {
    const answer = await get(PERSONAS_PATH);
    const listed = answer.personas;
    const retired = Array.isArray(answer.retired)
      ? answer.retired
          .slice(0, MAX_PERSONAS)
          .map(parseRetired)
          .filter((r): r is HubRetired => r !== null)
      : [];
    if (!Array.isArray(listed)) {
      writeHubStatus(stateDir, "unreachable");
      return { state: "unreachable" };
    }
    const kept: HubOffer[] = [];
    for (const row of listed.slice(0, MAX_PERSONAS).map(parseRow)) {
      if (!row) continue;
      if (!hasHubText(stateDir, key, row)) {
        let one: Record<string, unknown>;
        try {
          one = await get(
            `${PERSONAS_PATH}/${row.slug}?version=${row.version}`,
          );
        } catch (e) {
          if (e instanceof HubCallError && e.status === 404) continue;
          throw e;
        }
        if (metaOf(one).id !== row.id || one.version !== row.version) continue;
        const text = parseBody(row, one.body);
        if (!text) continue;
        keepHubText(stateDir, key, text);
      }
      keepHubSettings(stateDir, key, row, row.settings ?? {});
      kept.push(row);
    }
    const unapproved = Array.isArray(answer.retired)
      ? lostApproval(stateDir, key, listed, retired)
      : [];
    writeHubOffers(stateDir, key, kept, retired);
    writeHubStatus(stateDir, "ok");
    return {
      state: "ok",
      count: kept.length,
      ...(unapproved.length ? { unapproved } : {}),
    };
  } catch (e) {
    const failed = (state: "none" | "rejected" | "unreachable") => {
      writeHubStatus(stateDir, state);
      return { state };
    };
    if (!(e instanceof HubCallError)) return failed("unreachable");
    if (e.kind === "rejected") return failed("rejected");
    if (e.kind === "forbidden" || e.status === 404 || e.status === 405) {
      clearHubOffers(stateDir);
      return failed("none");
    }
    return failed("unreachable");
  }
}
