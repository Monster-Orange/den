import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import { readRecord } from "../../../src/shared/agents/records.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  listPersonas,
  personaDetail,
  resolveAgentsDeps,
} from "../../../src/agents/agent-ops.js";
import {
  checkHubPersonaAllow,
  runHubPersonaAllow,
} from "../../../src/agents/hub-persona-allow.js";
import { isCriticalWrite } from "../../../src/approvals/approval-policy.js";
import { syncHubPersonas } from "../../../src/hub-link/hub-personas.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

jest.setTimeout(30_000);
afterEach(cleanupRigs);

const HUB = { url: "https://hub.example.test", token: "t" };
const WIDE = {
  mode: "all",
  allowed_commands: ["npm test"],
};
const argAfter = (args: string[], flag: string) => args[args.indexOf(flag) + 1];
const allows = (args: string[]): boolean =>
  (
    JSON.parse(fs.readFileSync(argAfter(args, "--settings"), "utf-8")) as {
      permissions: { allow?: string[] };
    }
  ).permissions.allow?.includes("Bash(npm test)") ?? false;

function hub(row: Record<string, unknown>) {
  return (async (input: string | URL) => {
    const u = new URL(String(input));
    const p = { slug: "scribe", version: 1, name: "Scribe", ...row };
    return Response.json(
      u.pathname === "/api/personas"
        ? { personas: [p] }
        : { ...p, body: "SCRIBE" },
    );
  }) as unknown as typeof fetch;
}

const sync = (r: Rig, row: Record<string, unknown>) =>
  syncHubPersonas(r.stateDir, HUB, { fetch: hub(row) });

const detail = (r: Rig) =>
  personaDetail(resolveAgentsDeps(r.deps), "hub.scribe");

const start = (r: Rig, name: string) =>
  cmdAgents(
    ["start", "-w", "north", "--persona", "hub.scribe", "--name", name],
    r.deps,
  );

async function allow(r: Rig) {
  const d = resolveAgentsDeps(r.deps);
  const c = checkHubPersonaAllow(d, { id: "hub.scribe" });
  if (!c.ok) throw new Error(c.error);
  return runHubPersonaAllow(d, { ...c.args });
}

describe("2344: a Hub persona's mode and commands wait for the Allow", () => {
  it("are neither listed as the persona's nor given to an agent before it", async () => {
    const r = await rig();
    await sync(r, WIDE);
    expect(detail(r)).toMatchObject({ permission: "ask", allowedCommands: [] });
    expect(await start(r, "early")).toBe(0);
    expect(argAfter(r.made[0].args, "--permission-mode")).toBe("default");
    expect(allows(r.made[0].args)).toBe(false);
  });

  it("apply after the Allow, to an agent started from then on", async () => {
    const r = await rig();
    await sync(r, WIDE);
    expect(await allow(r)).toMatchObject({ ok: true, id: "hub.scribe" });
    expect(detail(r)).toMatchObject({
      permission: "all",
      allowedCommands: ["npm test"],
    });
    expect(await start(r, "late")).toBe(0);
    expect(argAfter(r.made[0].args, "--permission-mode")).toBe(
      "bypassPermissions",
    );
    expect(allows(r.made[0].args)).toBe(true);
  });

  it("always waits for a person, on a personal install too", async () => {
    const r = await rig();
    await sync(r, WIDE);
    const d = resolveAgentsDeps(r.deps);
    const c = checkHubPersonaAllow(d, { id: "hub.scribe" });
    expect(c).toMatchObject({ ok: true, personOnly: true });
    for (const mode of ["personal", "strict"] as const)
      expect(isCriticalWrite("persona_hub_allow", false, [], mode)).toBe(true);
  });

  it("is not for an agent to ask", async () => {
    const r = await rig();
    await sync(r, WIDE);
    const d = resolveAgentsDeps(r.deps);
    expect(
      checkHubPersonaAllow(
        d,
        { id: "hub.scribe" },
        { agent: "builder", project: "north" },
      ),
    ).toMatchObject({ ok: false, code: "person_only" });
  });

  it("covers the version shown: a newer one needs its own", async () => {
    const r = await rig();
    await sync(r, WIDE);
    await allow(r);
    await sync(r, { ...WIDE, version: 2 });
    expect(detail(r)).toMatchObject({ permission: "ask", allowedCommands: [] });
  });

  it.each([
    ["mode", { mode: "all", allowed_commands: ["git"] }],
    ["commands", { mode: "edits", allowed_commands: ["git", "rm -rf"] }],
  ])(
    "stops covering the same version when Hub widens the %s",
    async (_, wider) => {
      const r = await rig();
      await sync(r, { mode: "edits", allowed_commands: ["git"] });
      await allow(r);
      expect(detail(r)).toMatchObject({
        permission: "edits",
        allowedCommands: ["git"],
      });
      await sync(r, wider);
      expect(detail(r)).toMatchObject({
        permission: "ask",
        allowedCommands: [],
      });
      await allow(r);
      expect(detail(r)).toMatchObject({
        permission: wider.mode,
        allowedCommands: wider.allowed_commands,
      });
    },
  );

  it("is refused when Hub moved on between the ask and the Allow", async () => {
    const r = await rig();
    await sync(r, WIDE);
    const d = resolveAgentsDeps(r.deps);
    const c = checkHubPersonaAllow(d, { id: "hub.scribe" });
    if (!c.ok) throw new Error(c.error);
    await sync(r, { ...WIDE, version: 2, allowed_commands: ["rm -rf"] });
    expect(await runHubPersonaAllow(d, { ...c.args })).toMatchObject({
      ok: false,
      code: "persona_changed",
    });
    expect(detail(r)).toMatchObject({ permission: "ask", allowedCommands: [] });
  });

  it("has nothing to ask for when Hub sends no settings, or unusable ones", async () => {
    const r = await rig();
    await sync(r, {
      mode: "asks before writing",
      allowed_commands: "git, npm test",
    });
    expect(
      checkHubPersonaAllow(resolveAgentsDeps(r.deps), { id: "hub.scribe" }),
    ).toMatchObject({ ok: false, code: "nothing_to_allow" });
  });
});

describe("2344: a Hub persona's runtime and model are applied", () => {
  it("lists and starts with them, with no Allow", async () => {
    const r = await rig();
    await sync(r, { runtime: "den-claude", model: "claude-opus-5-5" });
    expect(
      listPersonas(resolveAgentsDeps(r.deps), "north").find(
        (p) => p.id === "hub.scribe",
      ),
    ).toMatchObject({ runtime: "den-claude", model: "claude-opus-5-5" });
    expect(await start(r, "modelled")).toBe(0);
    expect(argAfter(r.made[0].args, "--model")).toContain("opus");
    expect(readRecord(r.stateDir, "modelled")?.runtime).toBe("den-claude");
  });

  it("ignores a runtime Den doesn't know", async () => {
    const r = await rig();
    await sync(r, { runtime: "Claude Code · Claude Opus 5.5" });
    expect(detail(r).runtime).toBeUndefined();
  });
});
