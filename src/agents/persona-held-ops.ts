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

export const personaHeldOps = (
  deps: () => AgentsResolved,
): Pick<HeldActionDeps, "personas" | "hubPersonaAllow"> => ({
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
