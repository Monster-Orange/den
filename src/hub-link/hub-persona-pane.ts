import {
  HUB_SLUG_RE,
  offeredHubPersonas,
  readHubStatus,
  type HubAsk,
  type HubReadStatus,
} from "../shared/agents/hub-personas.js";
import {
  textWait,
  type TextVersionCfg,
} from "../shared/agents/hub-text-waits.js";
import { getStateDir } from "../shared/paths.js";
import { readUserConfig } from "../shared/den-config.js";
import { clearHubSkills } from "../shared/agents/hub-skills-store.js";
import { newTextVersionsMode, skillsFromHubOn } from "./hub-loop.js";
import {
  hubCall,
  HubCallError,
  readHubConfig,
  readHubToken,
  type HubConfig,
  hubWhoami,
} from "./hub.js";
import { readHubBinding } from "./hub-binding.js";
import {
  PERSONAS_PATH,
  syncHubPersonas,
  type HubPersonasSync,
} from "./hub-personas.js";
import { noteUnapproved } from "./hub-persona-notes.js";
import { reportPersonaUse, type LinkedHub } from "./hub-persona-use.js";
import { syncHubSkills, type HubSkillsSync } from "./hub-skills.js";

export interface HubPanePersona {
  version: number;
  visibility?: "private" | "team" | "company";
  owner?: string;
  you?: boolean;
  shared?: string[];
  url?: string;
  ask?: Omit<HubAsk, "grant">;
  waits?: { version: number; on: number; agents: string[] };
}

export interface HubPane {
  state: HubReadStatus["state"] | "unlinked" | "never";
  readAt?: string;
  company?: string;
  newUrl?: string;
  personas: Record<string, HubPanePersona>;
}

const trimmed = (url: string) => url.replace(/\/+$/, "");

export function hubPane(
  stateDir: string,
  link: { url: string; company?: string } | null,
  cfg?: TextVersionCfg,
): HubPane {
  if (!link) return { state: "unlinked", personas: {} };
  const status = readHubStatus(stateDir);
  const company = link.company;
  const base = company
    ? `${trimmed(link.url)}/${encodeURIComponent(company)}/personas`
    : null;
  const personas: HubPane["personas"] = {};
  for (const { offer, persona, ask } of offeredHubPersonas(stateDir)) {
    const { slug: _slug, id, ...meta } = offer;
    const { grant: _grant, ...asked } = ask ?? { grant: "" };
    const wait = textWait(stateDir, cfg, persona);
    const { added: _added, ...waits } = wait ?? { added: "" };
    personas[persona.id] = {
      ...(wait ? { waits: waits as HubPanePersona["waits"] } : {}),
      ...meta,
      ...(base && id ? { url: `${base}/${id}` } : {}),
      ...(ask ? { ask: asked as Omit<HubAsk, "grant"> } : {}),
    };
  }
  return {
    state: status?.state ?? "never",
    ...(status?.readAt ? { readAt: status.readAt } : {}),
    ...(company ? { company } : {}),
    ...(base ? { newUrl: `${base}/new` } : {}),
    personas,
  };
}

const takenOut = (c: HubConfig) => !c.tokenRef && !c.tokenSource;

export function currentHubPane(
  stateDir: string,
  cfg?: TextVersionCfg,
): HubPane {
  const hub = readHubConfig();
  if (!hub || takenOut(hub)) return hubPane(stateDir, null);
  const company = readHubBinding(stateDir)?.company;
  return hubPane(
    stateDir,
    { url: hub.url, ...(company ? { company } : {}) },
    cfg,
  );
}

export async function linkedHub(): Promise<{
  url: string;
  token: string;
} | null> {
  const cfg = readHubConfig();
  if (!cfg) return null;
  const token = await readHubToken(cfg);
  return token ? { url: cfg.url, token } : null;
}

async function onLinkedHub<T>(
  sync: (stateDir: string, hub: LinkedHub | null) => Promise<T>,
  opts: { disconnected?: "clear" } = {},
): Promise<T | undefined> {
  const at = await linkedHub();
  const cfg = at ? null : readHubConfig();
  if (cfg && !(opts.disconnected && takenOut(cfg))) return undefined;
  const company = readHubBinding(getStateDir())?.company;
  return sync(
    getStateDir(),
    at ? { ...at, ...(company ? { company } : {}) } : null,
  );
}

export async function syncAndReport(
  stateDir: string,
  hub: LinkedHub | null,
  opts: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<HubPersonasSync> {
  const got = await syncHubPersonas(stateDir, hub, opts);
  await reportPersonaUse(stateDir, hub, opts);
  return got;
}

export async function refreshHubPersonas(): Promise<void> {
  const got = await onLinkedHub(syncAndReport, { disconnected: "clear" });
  if (got) noteUnapproved(getStateDir(), got);
}
export async function refreshHubSkills(): Promise<HubSkillsSync | undefined> {
  const user = readUserConfig();
  if (!skillsFromHubOn(user)) {
    clearHubSkills(getStateDir());
    return undefined;
  }
  const askFirst = newTextVersionsMode(user) === "ask";
  return onLinkedHub((dir, hub) => syncHubSkills(dir, hub, { askFirst }));
}

export async function linkedHubAdmin(): Promise<boolean> {
  const role = await onLinkedHub(async (_dir, hub) =>
    hub ? (await hubWhoami(hub.url, hub.token)).role : undefined,
  ).catch(() => undefined);
  return role === "owner" || role === "admin";
}

export interface CopySource {
  id: string;
  displayName?: string;
  description: string;
  role?: string;
  category?: string;
  prompt: string;
}

export type CopyCode =
  | "hub_unlinked"
  | "hub_rejected"
  | "hub_unreachable"
  | "hub_no_personas"
  | "persona_exists"
  | "persona_forbidden"
  | "persona_invalid";

export type CopyResult =
  | { ok: true; slug: string }
  | { ok: false; code: CopyCode; field?: string };

const cut = (v: string, max: number) => [...v].slice(0, max).join("");

export function hubSlugOf(id: string): string {
  const slug = id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 56)
    .replace(/-+$/, "");
  return HUB_SLUG_RE.test(slug) ? slug : "persona";
}

export function copyFailure(e: unknown): CopyResult & { ok: false } {
  const no = (code: CopyCode) => ({ ok: false as const, code });
  if (!(e instanceof HubCallError)) return no("hub_unreachable");
  if (e.kind === "rejected") return no("hub_rejected");
  if (e.status === 403) return no("persona_forbidden");
  if (e.status === 409) return no("persona_exists");
  if (e.status === 404 || e.status === 405) return no("hub_no_personas");
  if (e.status === 400) {
    const field = e.body?.field;
    return {
      ok: false,
      code: "persona_invalid",
      ...(typeof field === "string" && /^[a-z]{1,20}$/.test(field)
        ? { field }
        : {}),
    };
  }
  return no("hub_unreachable");
}

export async function copyPersonaToHub(
  p: CopySource,
  hub: { url: string; token: string } | null,
  opts: { fetch?: typeof fetch; timeoutMs?: number; slug?: string } = {},
): Promise<CopyResult> {
  if (!hub) return { ok: false, code: "hub_unlinked" };
  const slug = opts.slug ?? hubSlugOf(p.id);
  try {
    await hubCall(
      `${trimmed(hub.url)}${PERSONAS_PATH}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${hub.token}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          slug,
          name: cut(p.displayName || p.id, 80),
          ...(p.description ? { summary: cut(p.description, 300) } : {}),
          ...(p.role ? { role: cut(p.role, 40) } : {}),
          ...(p.category ? { category: cut(p.category, 40) } : {}),
          body: p.prompt,
        }),
      },
      opts,
    );
    return { ok: true, slug };
  } catch (e) {
    return copyFailure(e);
  }
}

export async function copyToLinkedHub(p: CopySource): Promise<CopyResult> {
  const result = await copyPersonaToHub(p, await linkedHub());
  if (result.ok) await refreshHubPersonas().catch(() => undefined);
  return result;
}
