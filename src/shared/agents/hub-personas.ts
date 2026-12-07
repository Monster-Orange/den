import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { parsePersona, type Persona } from "./personas.js";
import { writePrivate } from "./records.js";
import { REGISTRY_ID_RE } from "./roles.js";

export const HUB_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,55}$/;

export interface HubPersonaText {
  slug: string;
  version: number;
  name: string;
  summary: string;
  role?: string;
  category?: string;
  instructions: string;
}

export interface HubOffer {
  slug: string;
  version: number;
}

export const hubPersonaId = (slug: string) => `hub.${slug}`;

const dirOf = (stateDir: string) => path.join(stateDir, "hub-personas");
const offersFile = (stateDir: string) =>
  path.join(dirOf(stateDir), "offered.json");
const textName = (o: HubOffer) => `${o.slug}@${o.version}.md`;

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

export function writeHubOffers(
  stateDir: string,
  key: string,
  personas: readonly HubOffer[],
): void {
  const next = `${JSON.stringify({
    hub: key,
    personas: personas.map(({ slug, version }) => ({ slug, version })),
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

export function loadHubPersonas(stateDir: string): Persona[] {
  let offered: { hub: string; personas: HubOffer[] };
  try {
    offered = JSON.parse(readText(offersFile(stateDir)) ?? "");
  } catch {
    return [];
  }
  return offered.personas.flatMap(
    (o) => readKept(path.join(dirOf(stateDir), offered.hub, textName(o))) ?? [],
  );
}

export function pinnedHubPersona(
  stateDir: string,
  id: string,
  version: number,
  hash: string,
): Persona | null {
  const slug = id.replace(/^hub\./, "");
  if (!HUB_SLUG_RE.test(slug)) return null;
  let keys: string[];
  try {
    keys = fs.readdirSync(dirOf(stateDir));
  } catch {
    return null;
  }
  for (const key of keys) {
    const p = readKept(
      path.join(dirOf(stateDir), key, textName({ slug, version })),
    );
    if (p?.hash === hash) return p;
  }
  return null;
}
