import { createHash } from "crypto";
import * as fs from "fs";
import { DEFAULT_PACK_GUARDRAILS } from "../shared/agents/guardrails.js";
import {
  followsToHub,
  hubGrantAllowed,
  hubPersonaId,
  isHubDraft,
  offeredByTheSameHub,
  offeredHubPersonas,
  pinnedHubPersona,
  textGrantOf,
  readHubOffered,
  readHubStatus,
} from "../shared/agents/hub-personas.js";
import {
  DEFAULT_INTENT,
  PERMISSION_INTENTS,
} from "../shared/agents/permissions.js";
import type { Persona } from "../shared/agents/personas.js";
import type { AgentRecord } from "../shared/agents/records.js";
import {
  asksFirst,
  type TextVersionCfg,
} from "../shared/agents/hub-text-waits.js";

export function personaHashOf(p: Persona): string | undefined {
  try {
    return createHash("sha256").update(fs.readFileSync(p.source)).digest("hex");
  } catch {
    return undefined;
  }
}

export function recordedPersonaFields(
  p: Persona,
): Pick<
  AgentRecord,
  "persona" | "personaOrigin" | "personaHash" | "personaPin" | "personaHubTag"
> {
  const hash = personaHashOf(p);
  return {
    persona: p.id,
    personaOrigin: p.origin,
    ...(hash ? { personaHash: hash } : {}),
    ...(p.origin === "hub" ? { personaPin: Number(p.personaVersion) } : {}),
    ...(p.origin === "hub" && p.hubTag ? { personaHubTag: p.hubTag } : {}),
  };
}

function pinnedPersona(
  stateDir: string,
  rec: AgentRecord | null | undefined,
): Persona | undefined {
  if (!rec?.personaPin || !rec.personaHash) return undefined;
  const kept = pinnedHubPersona(
    stateDir,
    rec.persona,
    rec.personaPin,
    rec.personaHash,
    rec.personaHubTag,
  );
  return kept
    ? { ...kept, guardrails: { ...DEFAULT_PACK_GUARDRAILS } }
    : undefined;
}

const hubOnly = (stateDir: string, p: Persona | undefined) =>
  p?.origin === "hub" && !isHubDraft(stateDir, p.id) ? p : undefined;

const movesWithHub = (p: Persona) => p.origin === "hub";

const rank = (m: string | undefined) =>
  PERMISSION_INTENTS.indexOf((m ?? DEFAULT_INTENT) as never);

function waitsForThePerson(
  stateDir: string,
  now: Persona,
  kept: Persona,
): boolean {
  const ask = offeredHubPersonas(stateDir).find(
    (o) => o.persona.id === now.id,
  )?.ask;
  if (!ask || ask.allowed) return false;
  const had = new Set(kept.allowedCommands ?? []);
  return (
    rank(ask.mode) > rank(kept.permissionMode) ||
    ask.allowedCommands.some((c) => !had.has(c))
  );
}

export function missingPersonaCode(
  stateDir: string,
  personaId: string,
): "persona_waiting_for_hub" | "persona_gone" {
  if (!personaId.startsWith("hub.")) return "persona_gone";
  const slug = personaId.slice(4);
  const offered = readHubOffered(stateDir).some((o) => o.slug === slug);
  return offered || readHubStatus(stateDir)?.state === "unreachable"
    ? "persona_waiting_for_hub"
    : "persona_gone";
}

export function personaFor(
  d: { stateDir: () => string },
  rec: AgentRecord | null,
  all: Map<string, Persona>,
  asked = rec?.persona ?? "",
  cfg?: TextVersionCfg,
): Persona | undefined {
  const id = rec?.persona ?? asked;
  const now =
    all.get(id) ??
    (id.startsWith("hub.") || !followsToHub(rec?.personaOrigin)
      ? undefined
      : hubOnly(d.stateDir(), all.get(hubPersonaId(id))));
  const kept = pinnedPersona(d.stateDir(), rec);
  if (!rec || !kept) return now;
  const moves =
    now &&
    movesWithHub(now) &&
    (!rec.personaHubTag || now.hubTag === rec.personaHubTag) &&
    offeredByTheSameHub(
      d.stateDir(),
      rec.persona,
      rec.personaPin!,
      rec.personaHash!,
    );
  const held =
    moves &&
    (waitsForThePerson(d.stateDir(), now, kept) ||
      (asksFirst(cfg) &&
        now.hash !== kept.hash &&
        !hubGrantAllowed(d.stateDir(), textGrantOf(now))));
  return moves && !held ? now : kept;
}
