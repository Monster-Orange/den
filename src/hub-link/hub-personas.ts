import * as yaml from "yaml";
import { hubCall, HubCallError } from "./hub.js";
import {
  clearHubOffers,
  hasHubText,
  HUB_SLUG_RE,
  hubKey,
  keepHubText,
  writeHubOffers,
  type HubOffer,
  type HubPersonaText,
} from "../shared/agents/hub-personas.js";
import { MAX_INSTRUCTIONS } from "../shared/agents/persona-store.js";

export const PERSONAS_PATH = "/api/personas";
const MAX_PERSONAS = 200;

export type HubPersonasSync =
  | { state: "ok"; count: number }
  | { state: "unlinked" | "none" | "rejected" | "unreachable" };

type Row = Omit<HubPersonaText, "instructions">;

const line = (v: unknown, max: number): string =>
  typeof v === "string"
    ? [...v.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim()]
        .slice(0, max)
        .join("")
    : "";

function parseRow(v: unknown): Row | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (typeof r.slug !== "string" || !HUB_SLUG_RE.test(r.slug)) return null;
  if (!Number.isSafeInteger(r.version) || (r.version as number) < 1)
    return null;
  const role = line(r.role, 64);
  const category = line(r.category, 64);
  return {
    slug: r.slug,
    version: r.version as number,
    name: line(r.name, 40) || r.slug.slice(0, 40),
    summary: line(r.summary, 200),
    ...(role ? { role } : {}),
    ...(category ? { category } : {}),
  };
}

function parseBody(row: Row, body: unknown): HubPersonaText | null {
  if (typeof body !== "string" || body.length > MAX_INSTRUCTIONS) return null;
  const text = body.replace(/\r\n?/g, "\n");
  const m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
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
    const listed = (await get(PERSONAS_PATH)).personas;
    if (!Array.isArray(listed)) return { state: "unreachable" };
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
        const text = parseBody(row, one.body);
        if (!text) continue;
        keepHubText(stateDir, key, text);
      }
      kept.push(row);
    }
    writeHubOffers(stateDir, key, kept);
    return { state: "ok", count: kept.length };
  } catch (e) {
    if (!(e instanceof HubCallError)) return { state: "unreachable" };
    if (e.kind === "rejected") return { state: "rejected" };
    if (e.kind === "forbidden" || e.status === 404 || e.status === 405) {
      clearHubOffers(stateDir);
      return { state: "none" };
    }
    return { state: "unreachable" };
  }
}
