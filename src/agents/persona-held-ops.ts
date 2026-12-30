import type { HeldActionDeps } from "../approvals/held-actions.js";
import {
  checkPersonaCreate,
  checkPersonaUpdate,
  runPersonaCreate,
  runPersonaUpdate,
  type AgentsResolved,
} from "./agent-ops.js";
import {
  checkHubPersonaAllow,
  runHubPersonaAllow,
} from "./hub-persona-allow.js";
import {
  checkPersonaCopyAll,
  runPersonaCopyAll,
} from "./hub-persona-copy-all.js";
import { checkHubSkillAllow, runHubSkillAllow } from "./hub-skill-waits.js";

export const personaHeldOps = (
  deps: () => AgentsResolved,
): Pick<
  HeldActionDeps,
  "personas" | "hubPersonaAllow" | "hubSkillAllow" | "personaCopyAll"
> => ({
  hubSkillAllow: {
    check: (a, who) => checkHubSkillAllow(deps(), a, who),
    run: (a) => runHubSkillAllow(deps(), a),
  },
  personaCopyAll: {
    check: (a, _who, o) => checkPersonaCopyAll(deps(), a, {}, o?.again),
    run: (a, asked) => runPersonaCopyAll(deps(), a, asked),
  },
  personas: {
    checkCreate: (a, who) => checkPersonaCreate(deps(), a, who),
    create: async (a) => ({
      ok: true,
      persona: await runPersonaCreate(deps(), a),
    }),
    checkUpdate: (a, who) => checkPersonaUpdate(deps(), a, who),
    update: async (a) => ({
      ok: true,
      persona: await runPersonaUpdate(deps(), a),
    }),
  },
  hubPersonaAllow: {
    check: (a, who) => checkHubPersonaAllow(deps(), a, who),
    run: (a) => runHubPersonaAllow(deps(), a),
  },
});
