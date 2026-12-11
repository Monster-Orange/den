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

export const personaHeldOps = (
  deps: () => AgentsResolved,
  machine?: () => string,
): Pick<HeldActionDeps, "personas" | "hubPersonaAllow" | "personaCopyAll"> => ({
  personaCopyAll: {
    check: (a) => checkPersonaCopyAll(deps(), a, { from: machine?.() }),
    run: (a, asked) =>
      runPersonaCopyAll(deps(), a, asked, { from: machine?.() }),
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
