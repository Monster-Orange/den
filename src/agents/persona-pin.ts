import { createHash } from "crypto";
import * as fs from "fs";
import { DEFAULT_PACK_GUARDRAILS } from "../shared/agents/guardrails.js";
import {
  offeredByTheSameHub,
  pinnedHubPersona,
  readHubOffered,
  readHubStatus,
} from "../shared/agents/hub-personas.js";
import { AgentError } from "./deps-cli.js";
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
  );
  return kept
    ? { ...kept, guardrails: { ...DEFAULT_PACK_GUARDRAILS } }
    : undefined;
}

const movesWithHub = (p: Persona) => p.origin === "hub";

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

export function noPersonaError(
  d: { stateDir: () => string },
  personaId: string,
  who: string,
  gone: () => AgentError,
): AgentError {
  if (missingPersonaCode(d.stateDir(), personaId) === "persona_gone")
    return gone();
  return new AgentError(
    `${who} persona "${personaId}" comes from Hub and Den has not got its text yet (it can't reach Hub); it can start once Hub answers`,
    { status: 409, code: "persona_waiting_for_hub" },
  );
}

export function personaFor(
  d: { stateDir: () => string },
  rec: AgentRecord | null,
  all: Map<string, Persona>,
  asked = rec?.persona ?? "",
): Persona | undefined {
  const now = all.get(rec?.persona ?? asked);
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
  return moves ? now : kept;
}
