import { afterEach, describe, expect, it } from "@jest/globals";
import {
  checkPersonaUpdate,
  createPersona,
  personaDetail,
  resolveAgentsDeps,
  runPersonaUpdate,
} from "../../../src/agents/agent-ops.js";
import { heldActions } from "../../../src/approvals/held-actions.js";
import { SERVER_SCOPE } from "../../../src/shared/agents/server-agent.js";
import { cleanupRigs, rig } from "../agents/helpers/rig.js";
import { closeHeld, held } from "./helpers/held-roundtrip.js";

afterEach(async () => {
  await closeHeld();
  await cleanupRigs();
});

const base = {
  displayName: "Copy checker",
  role: "reviewer",
  category: "marketing",
  description: "Checks copy.",
  instructions: "Read the changed copy.",
  runtime: "den-claude",
  model: "sonnet",
  version: "latest",
  permission: "ask",
  allowedCommands: [],
  subagentModel: "haiku",
};

describe("issue 2340: persona_update's second check keeps a cleared field cleared", () => {
  for (const [name, change] of [
    ["subagentModel alone", { subagentModel: null }],
    ["model with another change", { model: null, description: "New." }],
    ["displayName", { displayName: null }],
  ] as const)
    it(name, async () => {
      const r = await rig();
      const d = resolveAgentsDeps(r.deps);
      const { id } = createPersona(d, base);
      const den = await held(
        {
          persona_update: heldActions({
            personas: {
              checkUpdate: (a: Record<string, unknown>, who?: object) =>
                checkPersonaUpdate(d, a, who),
              update: async (a: Record<string, unknown>) => ({
                ok: true,
                persona: await runPersonaUpdate(d, a),
              }),
            },
          } as never).persona_update,
        },
        r.stateDir,
        SERVER_SCOPE,
      );
      const asked = await den.ask("lead", "persona_update", { id, ...change });
      if (asked.state === "pending") await den.allow(asked.id);
      expect(den.queue.get(asked.id)?.result).toMatchObject({ ok: true });
      const after = personaDetail(d, id) as unknown as Record<string, unknown>;
      for (const [k, v] of Object.entries(change))
        if (v === null) expect(after[k]).toBeFalsy();
        else expect(after[k]).toBe(v);
    });
});
