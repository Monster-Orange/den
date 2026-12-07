import { createHash } from "crypto";
import * as fs from "fs";
import { DEFAULT_PACK_GUARDRAILS } from "../shared/agents/guardrails.js";
import { pinnedHubPersona } from "../shared/agents/hub-personas.js";
import type { Persona } from "../shared/agents/personas.js";
import type { AgentRecord } from "../shared/agents/records.js";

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
  "persona" | "personaOrigin" | "personaHash" | "personaPin"
> {
  const hash = personaHashOf(p);
  return {
    persona: p.id,
    personaOrigin: p.origin,
    ...(hash ? { personaHash: hash } : {}),
    ...(p.origin === "hub" ? { personaPin: Number(p.personaVersion) } : {}),
  };
}

export function pinnedPersona(
  stateDir: string,
  rec: AgentRecord | null | undefined,
): Persona | undefined {
  if (!rec?.personaPin || !rec.personaHash) return undefined;
  const kept = pinnedHubPersona(
    stateDir,
    rec.persona,
    rec.personaPin,
    rec.personaHash,
  );
  return kept
    ? { ...kept, guardrails: { ...DEFAULT_PACK_GUARDRAILS } }
    : undefined;
}

export function personaFor(
  d: { stateDir: () => string },
  rec: AgentRecord,
  all: Map<string, Persona>,
): Persona | undefined {
  return pinnedPersona(d.stateDir(), rec) ?? all.get(rec.persona);
}
