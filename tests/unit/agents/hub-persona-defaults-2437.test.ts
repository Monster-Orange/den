import { afterEach, describe, expect, it, jest } from "@jest/globals";
import {
  personaDetail,
  resolveAgentsDeps,
} from "../../../src/agents/agent-ops.js";
import {
  checkHubPersonaAllow,
  runHubPersonaAllow,
} from "../../../src/agents/hub-persona-allow.js";
import { setHubPersonaOverride } from "../../../src/agents/hub-persona-override.js";
import { syncHubPersonas } from "../../../src/hub-link/hub-personas.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

jest.setTimeout(30_000);
afterEach(cleanupRigs);

const HUB = { url: "https://hub.example.test", token: "t" };
const WIDE = { mode: "all", allowed_commands: ["npm test"] };

function hub(row: Record<string, unknown>, top: Record<string, unknown> = {}) {
  return (async (input: string | URL) => {
    const u = new URL(String(input));
    const p = { slug: "scribe", version: 1, name: "Scribe", ...row };
    return Response.json(
      u.pathname === "/api/personas"
        ? { personas: [p], ...top }
        : { ...p, body: "SCRIBE", ...top },
    );
  }) as unknown as typeof fetch;
}

const sync = (
  r: Rig,
  row: Record<string, unknown>,
  top: Record<string, unknown> = {},
) => syncHubPersonas(r.stateDir, HUB, { fetch: hub(row, top) });

const d = (r: Rig) => resolveAgentsDeps(r.deps);
const detail = (r: Rig) => personaDetail(d(r), "hub.scribe");
const set = (r: Rig, args: Record<string, unknown>) =>
  setHubPersonaOverride(d(r), { id: "hub.scribe", ...args });

async function allow(r: Rig) {
  const c = checkHubPersonaAllow(d(r), { id: "hub.scribe" });
  if (!c.ok) throw new Error(c.error);
  return runHubPersonaAllow(d(r), { ...c.args });
}

describe("2437: a Hub persona's mode and commands are defaults", () => {
  it("apply as the persona's defaults once allowed, and say they come from Hub", async () => {
    const r = await rig();
    await sync(r, WIDE, { permissions: "default" });
    await allow(r);
    expect(detail(r)).toMatchObject({
      permission: "all",
      allowedCommands: ["npm test"],
      permissionFrom: "hub_default",
      permissionLocked: false,
    });
  });

  it("let a person override them locally when the setting is default", async () => {
    const r = await rig();
    await sync(r, WIDE, { permissions: "default" });
    await allow(r);
    expect(set(r, { permission: "edits", allowedCommands: ["git"] })).toEqual({
      ok: true,
      id: "hub.scribe",
    });
    expect(detail(r)).toMatchObject({
      permission: "edits",
      allowedCommands: ["git"],
      permissionFrom: "override",
      permissionLocked: false,
    });
  });

  it("let a local override stand without an Allow of the Hub's values", async () => {
    const r = await rig();
    await sync(r, WIDE, { permissions: "default" });
    expect(set(r, { permission: "edits" })).toMatchObject({ ok: true });
    expect(detail(r)).toMatchObject({
      permission: "edits",
      permissionFrom: "override",
    });
  });

  it("keep the override through a Hub update of the persona", async () => {
    const r = await rig();
    await sync(r, WIDE, { permissions: "default" });
    set(r, { permission: "edits", allowedCommands: ["git"] });
    await sync(r, { ...WIDE, version: 2, mode: "edits" }, { permissions: "default" });
    expect(detail(r)).toMatchObject({
      permission: "edits",
      allowedCommands: ["git"],
      permissionFrom: "override",
    });
  });

  it("refuse a local override when the setting is strict, and show the lock", async () => {
    const r = await rig();
    await sync(r, WIDE, { permissions: "strict" });
    expect(set(r, { permission: "edits" })).toMatchObject({
      ok: false,
      code: "strict_locked",
    });
    await allow(r);
    expect(detail(r)).toMatchObject({
      permission: "all",
      permissionFrom: "hub_strict",
      permissionLocked: true,
    });
  });

  it("replace an old local value with the Hub's when the setting turns strict", async () => {
    const r = await rig();
    await sync(r, WIDE, { permissions: "default" });
    set(r, { permission: "edits", allowedCommands: ["git"] });
    await sync(r, WIDE, { permissions: "strict" });
    await allow(r);
    expect(detail(r)).toMatchObject({
      permission: "all",
      allowedCommands: ["npm test"],
      permissionFrom: "hub_strict",
      permissionLocked: true,
    });
    await sync(r, WIDE, { permissions: "default" });
    expect(detail(r)).toMatchObject({
      permission: "all",
      permissionFrom: "hub_default",
    });
  });

  it.each([
    ["no field", {}],
    ["an unknown value", { permissions: "paranoid" }],
  ])("treat an older Hub with %s as default", async (_, top) => {
    const r = await rig();
    await sync(r, WIDE, top);
    expect(set(r, { permission: "edits" })).toMatchObject({ ok: true });
    expect(detail(r)).toMatchObject({
      permissionFrom: "override",
      permissionLocked: false,
    });
  });

  it("still ask for an Allow when Hub widens beyond what the person allowed", async () => {
    const r = await rig();
    await sync(r, { mode: "edits", allowed_commands: ["git"] }, { permissions: "default" });
    await allow(r);
    await sync(r, WIDE, { permissions: "default" });
    expect(detail(r)).toMatchObject({ permission: "ask", allowedCommands: [] });
    const c = checkHubPersonaAllow(d(r), { id: "hub.scribe" });
    expect(c).toMatchObject({ ok: true, personOnly: true });
  });

  it("keeps an agent from setting an override", async () => {
    const r = await rig();
    await sync(r, WIDE, { permissions: "default" });
    expect(
      setHubPersonaOverride(
        d(r),
        { id: "hub.scribe", permission: "all" },
        { agent: "builder", project: "north" },
      ),
    ).toMatchObject({ ok: false, code: "person_only" });
  });

  it("refuses a value that is not a mode", async () => {
    const r = await rig();
    await sync(r, WIDE, { permissions: "default" });
    expect(set(r, { permission: "yolo" })).toMatchObject({
      ok: false,
      code: "invalid",
    });
  });

  it("clears the override with an empty request, back to the Hub's default", async () => {
    const r = await rig();
    await sync(r, WIDE, { permissions: "default" });
    await allow(r);
    set(r, { permission: "edits" });
    expect(set(r, { clear: true })).toMatchObject({ ok: true });
    expect(detail(r)).toMatchObject({
      permission: "all",
      permissionFrom: "hub_default",
    });
  });
});
