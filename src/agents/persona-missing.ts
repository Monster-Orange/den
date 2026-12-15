import { AgentError } from "./deps-cli.js";
import { missingPersonaCode } from "./persona-pin.js";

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
