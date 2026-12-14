import { offeredHubPersonas } from "../shared/agents/hub-personas.js";
import {
  checkedOverride,
  readHubPolicy,
  writeHubOverride,
} from "../shared/agents/hub-persona-policy.js";
import type { AgentsResolved } from "./agent-ops.js";

export type HubOverrideRefusal =
  | "person_only"
  | "no_persona"
  | "strict_locked"
  | "invalid";

type Refused = { ok: false; code: HubOverrideRefusal; error: string };

const no = (code: HubOverrideRefusal, error: string): Refused => ({
  ok: false,
  code,
  error,
});

export function setHubPersonaOverride(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string } = {},
): { ok: true; id: string } | Refused {
  if (who.agent)
    return no(
      "person_only",
      "Only a person overrides a Hub persona's mode and commands, in Den.",
    );
  const id = typeof raw.id === "string" ? raw.id : "";
  const found = offeredHubPersonas(d.stateDir()).find(
    (o) => o.persona.id === id,
  );
  if (!found) return no("no_persona", `no Hub persona "${id}"`);
  if (readHubPolicy(d.stateDir()) === "strict")
    return no(
      "strict_locked",
      "The company's Hub setting is strict: Den cannot override this locally.",
    );
  try {
    writeHubOverride(
      d.stateDir(),
      found.offer.slug,
      raw.clear === true ? null : checkedOverride(raw),
    );
  } catch (e) {
    return no("invalid", (e as Error).message);
  }
  return { ok: true, id };
}
