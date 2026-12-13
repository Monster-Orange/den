import { afterEach, describe, expect, it, jest } from "@jest/globals";
import {
  resolveAgentsDeps,
  startAgent,
} from "../../../src/agents/agent-ops.js";
import {
  checkHubPersonaAllow,
  runHubPersonaAllow,
} from "../../../src/agents/hub-persona-allow.js";
import { agentDetailsWithSources } from "../../../src/agents/hub-permission-sources.js";
import { setHubPersonaOverride } from "../../../src/agents/hub-persona-override.js";
import { syncHubPersonas } from "../../../src/hub-link/hub-personas.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

jest.setTimeout(30_000);
afterEach(cleanupRigs);

const HUB = { url: "https://hub.example.test", token: "t" };
const WIDE = { mode: "all", allowed_commands: ["npm test"] };

function hub(permissions: string) {
  return (async (input: string | URL) => {
    const u = new URL(String(input));
    const p = { slug: "scribe", version: 1, name: "Scribe", ...WIDE };
    return Response.json(
      u.pathname === "/api/personas"
        ? { personas: [p], permissions }
        : { ...p, body: "SCRIBE", permissions },
    );
  }) as unknown as typeof fetch;
}

const sync = (r: Rig, permissions: string) =>
  syncHubPersonas(r.stateDir, HUB, { fetch: hub(permissions) });
const d = (r: Rig) => resolveAgentsDeps(r.deps);

async function ready(r: Rig, permissions: string) {
  await sync(r, permissions);
  const c = checkHubPersonaAllow(d(r), { id: "hub.scribe" });
  if (!c.ok) throw new Error(c.error);
  await runHubPersonaAllow(d(r), { ...c.args });
}

const start = (r: Rig, persona = "hub.scribe") =>
  startAgent(d(r), { workspace: "north", persona, name: "s1" });
const sources = async (r: Rig) =>
  (await agentDetailsWithSources(d(r), "s1", "north")).hubPermissions;

describe("2437: an agent's details say where its mode and commands came from", () => {
  it("Hub default", async () => {
    const r = await rig();
    await ready(r, "default");
    await start(r);
    expect(await sources(r)).toEqual({
      mode: { value: "all", from: "hub_default" },
      commands: { value: ["npm test"], from: "hub_default" },
    });
  });

  it("a local change made to the persona", async () => {
    const r = await rig();
    await ready(r, "default");
    setHubPersonaOverride(d(r), { id: "hub.scribe", permission: "edits" });
    await start(r);
    expect(await sources(r)).toMatchObject({
      mode: { value: "edits", from: "local" },
      commands: { from: "hub_default" },
    });
  });

  it("a local change made to the agent", async () => {
    const r = await rig();
    await ready(r, "default");
    await start(r);
    expect(await cmdAgents(["permission", "s1", "edits"], r.deps)).toBe(0);
    expect(await sources(r)).toMatchObject({
      mode: { value: "edits", from: "local" },
    });
  });

  it("Hub strict", async () => {
    const r = await rig();
    await ready(r, "strict");
    await start(r);
    expect(await sources(r)).toEqual({
      mode: { value: "all", from: "hub_strict" },
      commands: { value: ["npm test"], from: "hub_strict" },
    });
  });

  it("Hub strict never loosens the project's mode, and says Hub asked for more", async () => {
    const r = await rig();
    await ready(r, "strict");
    expect(await cmdAgents(["permission", "-w", "north", "ask"], r.deps)).toBe(
      0,
    );
    await start(r);
    expect((await sources(r))?.mode).toEqual({
      value: "ask",
      from: "local",
      hubAsked: "all",
    });
  });

  it("says nothing for a persona that is not from Hub", async () => {
    const r = await rig();
    await start(r, "planner");
    expect(await sources(r)).toBeUndefined();
  });
});
