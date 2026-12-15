import { createHash } from "crypto";
import * as fs from "fs";
import { DEFAULT_PACK_GUARDRAILS } from "../shared/agents/guardrails.js";
import {
  offeredByTheSameHub,
  pinnedHubPersona,
} from "../shared/agents/hub-personas.js";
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
  );
  return kept
    ? { ...kept, guardrails: { ...DEFAULT_PACK_GUARDRAILS } }
    : undefined;
}

/** The origins whose newer text an existing agent takes on its next start. */
const movesWithHub = (p: Persona) => p.origin === "hub";

export function personaFor(
  d: { stateDir: () => string },
  rec: AgentRecord,
  all: Map<string, Persona>,
): Persona | undefined {
  const now = all.get(rec.persona);
  const kept = pinnedPersona(d.stateDir(), rec);
  if (!kept) return now;
  const moves =
    now &&
    movesWithHub(now) &&
    offeredByTheSameHub(
      d.stateDir(),
      rec.persona,
      rec.personaPin!,
      rec.personaHash!,
    );
  return moves ? now : kept;
}
