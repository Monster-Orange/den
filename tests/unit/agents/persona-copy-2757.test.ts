import { afterEach, describe, expect, it } from "@jest/globals";
import {
  checkPersonaUpdate,
  listPersonas,
  personaDetail,
  resolveAgentsDeps,
  runPersonaUpdate,
} from "../../../src/agents/agent-ops.js";
import { hubOffers } from "./helpers/hub-offers.js";
import { cleanupRigs, rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

async function shipped() {
  const r = await rig();
  await hubOffers(r, ["reviewer"]);
  const d = resolveAgentsDeps(r.deps);
  const p = listPersonas(d).find((x) => x.origin !== "local")!;
  const was = personaDetail(d, p.id);
  return { d, id: p.id, instructions: `${was.instructions}\n\nMore.` };
}

describe("persona_update with copy: a shipped persona gets your own copy", () => {
  it("is refused without copy, as before", async () => {
    const { d, id, instructions } = await shipped();
    expect(checkPersonaUpdate(d, { id, instructions }).ok).toBe(false);
  });

  it("saves a local persona with the same id that takes its place", async () => {
    const { d, id, instructions } = await shipped();
    const c = checkPersonaUpdate(d, { id, instructions, copy: true });
    if (!c.ok) throw new Error(c.error);
    expect(
      c.detailKeys.map((k) => (k as { key?: string })?.key ?? k),
    ).toContain("ap.det.persona.copy");
    await runPersonaUpdate(d, c.args);
    const now = personaDetail(d, id);
    expect(now.origin).toBe("local");
    expect(now.instructions).toBe(instructions);
  });

  it("is never offered to a project's agent", async () => {
    const { d, id, instructions } = await shipped();
    const c = checkPersonaUpdate(
      d,
      { id, instructions, copy: true },
      { agent: "worker", project: "shop" },
    );
    expect(c.ok).toBe(false);
  });
});
