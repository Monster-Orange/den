import { isRetiredFromHub } from "../shared/agents/hub-personas.js";
import type { AgentRecord } from "../shared/agents/records.js";
import { AgentError } from "./agent-error.js";
import { missingPersonaCode } from "./persona-pin.js";

export function noPersonaError(
  stateDir: string,
  personaId: string,
  who: string,
  gone: AgentError,
): AgentError {
  if (missingPersonaCode(stateDir, personaId) === "persona_gone") return gone;
  return new AgentError(
    `${who} persona "${personaId}" comes from Hub and Den has not got its text yet (it can't reach Hub); it can start once Hub answers`,
    { status: 409, code: "persona_waiting_for_hub" },
  );
}

export const noPersonaMessage = (
  stateDir: string,
  personaId: string | undefined,
  where: string,
  all: Map<string, unknown>,
): AgentError =>
  noPersonaError(
    stateDir,
    personaId ?? "",
    where,
    new AgentError(
      `${where}: no persona "${personaId}" (personas: ${[...all.keys()].sort().join(", ")})`,
      { usage: true },
    ),
  );

export function refuseRetired(
  d: { stateDir: () => string },
  rec: AgentRecord,
): AgentRecord {
  if (!isRetiredFromHub(d.stateDir(), rec.persona, rec.personaHubTag))
    return rec;
  throw new AgentError(
    `agent ${rec.id}'s persona "${rec.persona}" is no longer available in your company. Pick another persona.`,
    { status: 409, code: "persona_retired" },
  );
}
