import {
  allowHubGrant,
  offeredHubPersonas,
} from "../shared/agents/hub-personas.js";
import {
  line as rl,
  reviewLines as review,
} from "../approvals/review-lines.js";
import type { AgentsResolved } from "./agent-ops.js";
import type { HeldOpCheck } from "./held-ops-cli.js";

export interface HubPersonaAllowArgs {
  id: string;
  grant: string;
}

export type HubAllowRefusal =
  | "person_only"
  | "no_persona"
  | "nothing_to_allow"
  | "already_allowed"
  | "persona_changed";

type Refused = { ok: false; error: string; code: HubAllowRefusal };

const no = (code: HubAllowRefusal, error: string): Refused => ({
  ok: false,
  code,
  error,
});

export function checkHubPersonaAllow(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string } = {},
): HeldOpCheck<HubPersonaAllowArgs> | Refused {
  if (who.agent)
    return no(
      "person_only",
      "Only a person allows a Hub persona's mode and commands, in Den.",
    );
  const id = typeof raw.id === "string" ? raw.id : "";
  const found = offeredHubPersonas(d.stateDir()).find(
    (o) => o.persona.id === id,
  );
  if (!found) return no("no_persona", `no Hub persona "${id}"`);
  const { ask, persona } = found;
  if (!ask)
    return no(
      "nothing_to_allow",
      `${id} asks for no mode or commands of its own`,
    );
  if (ask.allowed) return no("already_allowed", `${id} is allowed already`);
  const name = persona.displayName ?? id;
  const version = persona.personaVersion ?? "";
  const commands = ask.allowedCommands.join(", ");
  return {
    ok: true,
    personOnly: true,
    summary: `Let the Hub persona ${name} (v${version}) use its own mode and commands`,
    params: { name, version },
    ...review([
      rl(
        `Persona: ${name}, version ${version}, from Hub`,
        "ap.det.persona_hub_allow.persona",
        { name, version },
      ),
      ...(ask.mode
        ? [
            rl(`Mode: ${ask.mode}`, "ap.det.persona_hub_allow.mode", {
              mode: ask.mode,
            }),
          ]
        : []),
      ...(commands
        ? [
            rl(
              `Commands it runs without asking: ${commands}`,
              "ap.det.persona_hub_allow.commands",
              { commands },
            ),
          ]
        : []),
      ...(ask.runtime
        ? [
            rl(
              `Runtime Den can't hold to a mode: ${ask.runtime}`,
              "ap.det.persona_hub_allow.runtime",
              { runtime: ask.runtime },
            ),
          ]
        : []),
      rl(
        "Agents on this version get them at their next start or restart. A new version asks again.",
        "ap.det.persona_hub_allow.then",
        {},
      ),
    ]),
    args: { id, grant: ask.grant },
  };
}

export async function runHubPersonaAllow(
  d: AgentsResolved,
  args: Record<string, unknown>,
): Promise<{ ok: true; id: string } | Refused> {
  const c = checkHubPersonaAllow(d, args);
  if (!c.ok) return c as Refused;
  if (c.args.grant !== args.grant)
    return no(
      "persona_changed",
      "Hub changed this persona since the request: nothing was allowed. Ask again.",
    );
  allowHubGrant(d.stateDir(), c.args.grant);
  return { ok: true, id: c.args.id };
}
