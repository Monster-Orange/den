import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { parsePersona, type Persona } from "./personas.js";
import {
  checkCommands,
  checkIntent,
  type PermissionIntent,
} from "./permissions.js";
import { writePrivate } from "./records.js";
import { REGISTRY_ID_RE } from "./roles.js";
import { getRuntime } from "./runtime.js";

export const HUB_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,55}$/;

export interface HubSettings {
  runtime?: string;
  model?: string;
  mode?: PermissionIntent;
  allowedCommands?: string[];
}

export interface HubPersonaMeta {
  id?: string;
  visibility?: "private" | "team" | "company";
  owner?: string;
  shared?: string[];
  you?: boolean;
  draft?: boolean;
}

export interface HubPersonaText extends HubPersonaMeta {
  settings?: HubSettings;
  slug: string;
  version: number;
  name: string;
  summary: string;
  role?: string;
  category?: string;
  instructions: string;
}

export interface HubOffer extends HubPersonaMeta {
  slug: string;
  version: number;
}

export const hubPersonaId = (slug: string) => `hub.${slug}`;

const dirOf = (stateDir: string) => path.join(stateDir, "hub-personas");
const offersFile = (stateDir: string) =>
  path.join(dirOf(stateDir), "offered.json");
const idTag = (o: { id?: string }) =>
  o.id
    ? `.${createHash("sha256").update(o.id).digest("hex").slice(0, 12)}`
    : "";
const textName = (o: HubOffer, tag = idTag(o)) =>
  `${o.slug}@${o.version}${tag}.md`;
const settingsName = (o: HubOffer, tag = idTag(o)) =>
  `${o.slug}@${o.version}${tag}.json`;
const keptTags = (dir: string, slug: string, version: number): string[] => {
  const re = new RegExp(`^${slug}@${version}(\\.[0-9a-f]{12})?\\.md$`);
  try {
    return fs.readdirSync(dir).flatMap((n) => {
      const m = re.exec(n);
      return m ? [m[1] ?? ""] : [];
    });
  } catch {
    return [];
  }
};
const grantsFile = (stateDir: string) =>
  path.join(dirOf(stateDir), "allowed.json");
const statusFile = (stateDir: string) =>
  path.join(dirOf(stateDir), "status.json");

export const hubKey = (hubUrl: string) =>
  createHash("sha256").update(hubUrl).digest("hex").slice(0, 16);

export function hasHubText(
  stateDir: string,
  key: string,
  offer: HubOffer,
): boolean {
  return fs.existsSync(path.join(dirOf(stateDir), key, textName(offer)));
}

export function keepHubText(
  stateDir: string,
  key: string,
  p: HubPersonaText,
): void {
  if (hasHubText(stateDir, key, p)) return;
  const fm = {
    id: hubPersonaId(p.slug),
    display_name: p.name,
    ...(p.role && REGISTRY_ID_RE.test(p.role) ? { role: p.role } : {}),
    ...(p.category && REGISTRY_ID_RE.test(p.category)
      ? { category: p.category }
      : {}),
    description: p.summary,
    persona_version: String(p.version),
  };
  writePrivate(
    path.join(dirOf(stateDir), key, textName(p)),
    `---\n${yaml.stringify(fm).trimEnd()}\n---\n\n${p.instructions}\n`,
  );
}

const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:@[\]-]{0,63}$/;

export function hubSettings(raw: Record<string, unknown>): HubSettings {
  const out: HubSettings = {};
  if (typeof raw.runtime === "string" && REGISTRY_ID_RE.test(raw.runtime))
    out.runtime = raw.runtime;
  if (typeof raw.model === "string" && MODEL_RE.test(raw.model))
    out.model = raw.model;
  try {
    out.mode = checkIntent(raw.mode, "mode");
  } catch {
    delete out.mode;
  }
  try {
    const commands = checkCommands(raw.allowed_commands, "allowed_commands");
    if (commands.length) out.allowedCommands = commands;
  } catch {
    delete out.allowedCommands;
  }
  return out;
}

export function keepHubSettings(
  stateDir: string,
  key: string,
  offer: HubOffer,
  settings: HubSettings,
): void {
  const file = path.join(dirOf(stateDir), key, settingsName(offer));
  const next = `${JSON.stringify({
    runtime: settings.runtime,
    model: settings.model,
    mode: settings.mode,
    allowed_commands: settings.allowedCommands,
  })}\n`;
  const was = readText(file);
  if (was === next || (was === null && !Object.keys(settings).length)) return;
  writePrivate(file, next);
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(readText(file) ?? "") as T;
  } catch {
    return fallback;
  }
}

export interface HubAsk {
  grant: string;
  mode?: PermissionIntent;
  allowedCommands: string[];
  runtime?: string;
  allowed: boolean;
}

function settled(
  stateDir: string,
  key: string,
  offer: HubOffer,
  p: Persona,
  tag = idTag(offer),
): { persona: Persona; ask?: HubAsk } {
  const s = hubSettings(
    readJson(path.join(dirOf(stateDir), key, settingsName(offer, tag)), {}),
  );
  const rt = s.runtime ? getRuntime(s.runtime) : undefined;
  const held = rt && !rt.permissions ? rt.id : undefined;
  const mode = s.mode && s.mode !== "ask" ? s.mode : undefined;
  const commands = s.allowedCommands ?? [];
  let persona: Persona = {
    ...p,
    ...(tag ? { hubTag: tag.slice(1) } : {}),
    ...(rt && !held ? { runtime: rt.id } : {}),
    ...(s.model && !held && (!s.runtime || rt) ? { model: s.model } : {}),
  };
  if (!mode && !commands.length && !held) return { persona };
  const grant = createHash("sha256")
    .update(JSON.stringify([key, p.id, p.hash, mode, commands, held]))
    .digest("hex");
  const allowed = readJson<string[]>(grantsFile(stateDir), []).includes(grant);
  if (allowed)
    persona = {
      ...persona,
      ...(held
        ? { runtime: held, ...(s.model ? { model: s.model } : {}) }
        : {}),
      ...(mode ? { permissionMode: mode } : {}),
      allowedCommands: commands,
    };
  return {
    persona,
    ask: {
      grant,
      ...(mode ? { mode } : {}),
      allowedCommands: commands,
      ...(held ? { runtime: held } : {}),
      allowed,
    },
  };
}

export const textGrantOf = (p: Persona): string =>
  createHash("sha256")
    .update(JSON.stringify(["text", p.id, p.hash]))
    .digest("hex");

export const hubGrantAllowed = (stateDir: string, grant: string): boolean =>
  readJson<string[]>(grantsFile(stateDir), []).includes(grant);

export function allowHubGrant(stateDir: string, grant: string): void {
  const had = readJson<string[]>(grantsFile(stateDir), []);
  if (had.includes(grant)) return;
  writePrivate(
    grantsFile(stateDir),
    `${JSON.stringify([...had, grant].slice(-500))}\n`,
  );
}

export interface HubReadStatus {
  state: "ok" | "none" | "rejected" | "unreachable";
  readAt?: string;
}

export function readHubOffered(stateDir: string): HubOffer[] {
  return (
    readJson<{ personas?: HubOffer[] } | null>(offersFile(stateDir), null)
      ?.personas ?? []
  );
}

export function readHubStatus(stateDir: string): HubReadStatus | null {
  return readJson<HubReadStatus | null>(statusFile(stateDir), null);
}

export function writeHubStatus(
  stateDir: string,
  state: HubReadStatus["state"],
  now: () => number = Date.now,
): void {
  const readAt =
    state === "ok" || state === "none"
      ? new Date(now()).toISOString()
      : readHubStatus(stateDir)?.readAt;
  writePrivate(
    statusFile(stateDir),
    `${JSON.stringify({ state, ...(readAt ? { readAt } : {}) })}\n`,
  );
}

export interface HubRetired {
  id: string;
  slug: string;
}

export const hubTagOf = (id: string): string => idTag({ id }).slice(1);

export const hubOffersKey = (stateDir: string): string | undefined =>
  readJson<{ hub?: string } | null>(offersFile(stateDir), null)?.hub;

export function isRetiredFromHub(
  stateDir: string,
  personaId: string,
  tag: string | undefined,
): boolean {
  const offered = readJson<{
    personas?: HubOffer[];
    retired?: HubRetired[];
  } | null>(offersFile(stateDir), null);
  const named = (offered?.retired ?? []).filter(
    (r) => hubPersonaId(r.slug) === personaId,
  );
  if (tag) return named.some((r) => idTag(r) === `.${tag}`);
  return (
    named.length > 0 &&
    !(offered?.personas ?? []).some((o) => hubPersonaId(o.slug) === personaId)
  );
}

export function writeHubOffers(
  stateDir: string,
  key: string,
  personas: readonly HubOffer[],
  retired: readonly HubRetired[] = [],
): void {
  const next = `${JSON.stringify({
    hub: key,
    personas: personas.map(
      ({ slug, version, id, visibility, owner, shared, you, draft }) => ({
        slug,
        version,
        id,
        visibility,
        owner,
        shared,
        you,
        draft,
      }),
    ),
    ...(retired.length ? { retired } : {}),
  })}\n`;
  if (readText(offersFile(stateDir)) !== next)
    writePrivate(offersFile(stateDir), next);
}

export function clearHubOffers(stateDir: string): void {
  if (fs.existsSync(offersFile(stateDir))) writeHubOffers(stateDir, "", []);
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf-8");
  } catch {
    return null;
  }
}

function readKept(file: string): Persona | null {
  const text = readText(file);
  if (text === null) return null;
  try {
    return parsePersona(text, file, "hub");
  } catch {
    return null;
  }
}

export interface OfferedHubPersona {
  offer: HubOffer;
  persona: Persona;
  ask?: HubAsk;
}

export function offeredHubPersonas(stateDir: string): OfferedHubPersona[] {
  const offered = readJson<{ hub: string; personas: HubOffer[] } | null>(
    offersFile(stateDir),
    null,
  );
  if (!offered) return [];
  return offered.personas.flatMap((offer) => {
    const p = readKept(
      path.join(dirOf(stateDir), offered.hub, textName(offer)),
    );
    return p ? [{ offer, ...settled(stateDir, offered.hub, offer, p) }] : [];
  });
}

export const isHubDraft = (stateDir: string, personaId: string): boolean =>
  offeredHubPersonas(stateDir).some(
    (o) => o.persona.id === personaId && o.offer.draft === true,
  );

export function loadHubPersonas(stateDir: string): Persona[] {
  return offeredHubPersonas(stateDir).map((o) => o.persona);
}

export function keptHubSlug(
  stateDir: string,
  hub: { url: string; company?: string },
  rec: { persona: string; personaPin?: number; personaHash?: string },
): string | null {
  const slug = rec.persona.replace(/^hub\./, "");
  if (slug === rec.persona || !HUB_SLUG_RE.test(slug)) return null;
  if (!rec.personaPin || !rec.personaHash) return null;
  const key = hubKey(`${hub.url.replace(/\/+$/, "")} ${hub.company ?? ""}`);
  const offer = { slug, version: rec.personaPin };
  const dir = path.join(dirOf(stateDir), key);
  const kept = keptTags(dir, slug, offer.version).some(
    (tag) =>
      readKept(path.join(dir, textName(offer, tag)))?.hash === rec.personaHash,
  );
  return kept ? slug : null;
}

export function offeredByTheSameHub(
  stateDir: string,
  id: string,
  version: number,
  hash: string,
): boolean {
  const offered = readJson<{
    hub: string;
    personas: { slug: string; id?: string }[];
  } | null>(offersFile(stateDir), null);
  if (!offered?.hub) return false;
  const slug = id.replace(/^hub\./, "");
  const now = offered.personas?.find((o) => o.slug === slug);
  if (!now) return false;
  return (
    readKept(
      path.join(
        dirOf(stateDir),
        offered.hub,
        textName({ slug, version }, idTag(now)),
      ),
    )?.hash === hash
  );
}

export function pinnedHubPersona(
  stateDir: string,
  id: string,
  version: number,
  hash: string,
  only?: string,
): Persona | null {
  const slug = id.replace(/^hub\./, "");
  if (!HUB_SLUG_RE.test(slug)) return null;
  let keys: string[];
  try {
    keys = fs.readdirSync(dirOf(stateDir));
  } catch {
    return null;
  }
  const offer = { slug, version };
  for (const key of keys) {
    const dir = path.join(dirOf(stateDir), key);
    for (const tag of only ? [`.${only}`] : keptTags(dir, slug, version)) {
      const p = readKept(path.join(dir, textName(offer, tag)));
      if (p?.hash === hash)
        return settled(stateDir, key, offer, p, tag).persona;
    }
  }
  return null;
}

export const followsToHub = (origin: string | undefined) =>
  !origin || origin === "builtin";
