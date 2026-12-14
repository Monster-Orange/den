import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import { readRecord } from "../../../src/shared/agents/records.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  resolveAgentsDeps,
  startAgent,
} from "../../../src/agents/agent-ops.js";
import {
  checkHubPersonaAllow,
  runHubPersonaAllow,
} from "../../../src/agents/hub-persona-allow.js";
import { syncHubPersonas } from "../../../src/hub-link/hub-personas.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

jest.setTimeout(30_000);
afterEach(cleanupRigs);

const HUB = { url: "https://hub.example.test", token: "t" };
const WIDE = { mode: "all", allowed_commands: ["npm test"] };

function hub(row: Record<string, unknown>, permissions: string) {
  return (async (input: string | URL) => {
    const u = new URL(String(input));
    const p = { slug: "scribe", version: 1, name: "Scribe", ...row };
    return Response.json(
      u.pathname === "/api/personas"
        ? { personas: [p], permissions }
        : { ...p, body: "SCRIBE", permissions },
    );
  }) as unknown as typeof fetch;
}

const sync = (r: Rig, row: Record<string, unknown>, permissions: string) =>
  syncHubPersonas(r.stateDir, HUB, { fetch: hub(row, permissions) });

async function allow(r: Rig) {
  const d = resolveAgentsDeps(r.deps);
  const c = checkHubPersonaAllow(d, { id: "hub.scribe" });
  if (!c.ok) throw new Error(c.error);
  await runHubPersonaAllow(d, { ...c.args });
}

const run = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);
const start = (r: Rig, more: { permission?: string; allow?: string[] } = {}) =>
  startAgent(resolveAgentsDeps(r.deps), {
    workspace: "north",
    persona: "hub.scribe",
    name: "s1",
    ...more,
  });
const argAfter = (args: string[], flag: string) => args[args.indexOf(flag) + 1];
const last = (r: Rig) => r.made[r.made.length - 1].args;
const modeOfLast = (r: Rig) => argAfter(last(r), "--permission-mode");
const commandsOfLast = (r: Rig): string[] =>
  (
    JSON.parse(fs.readFileSync(argAfter(last(r), "--settings"), "utf-8")) as {
      permissions: { allow?: string[] };
    }
  ).permissions.allow ?? [];

describe("2437: strict holds on every way to change a mode or commands", () => {
  it.each([
    ["a mode", { permission: "edits" }],
    ["commands", { allow: ["git"] }],
  ])("a start that asks for %s of its own is refused", async (_, more) => {
    const r = await rig();
    await sync(r, WIDE, "strict");
    await allow(r);
    await expect(start(r, more)).rejects.toMatchObject({
      code: "strict_locked",
    });
    expect(r.made).toHaveLength(0);
  });

  it("the agent's own mode can't be chosen", async () => {
    const r = await rig();
    await sync(r, WIDE, "strict");
    await allow(r);
    await start(r);
    expect(await run(r, "permission", "s1", "edits")).not.toBe(0);
    expect(readRecord(r.stateDir, "s1")?.overrides ?? []).not.toContain(
      "permission",
    );
    expect(await run(r, "permission", "s1", "--clear")).toBe(0);
  });

  it.each([
    [
      "a looser Hub mode leaves a stricter project mode",
      "all",
      "ask",
      "default",
    ],
    [
      "a stricter Hub mode wins over the project's",
      "edits",
      "all",
      "acceptEdits",
    ],
  ])("after the Allow, %s", async (_, hubMode, projectMode, launched) => {
    const r = await rig();
    await sync(r, { ...WIDE, mode: hubMode }, "strict");
    await allow(r);
    expect(await run(r, "permission", "-w", "north", projectMode)).toBe(0);
    await start(r);
    expect(modeOfLast(r)).toBe(launched);
    expect(commandsOfLast(r)).toContain("Bash(npm test)");
  });

  it("a mode and commands chosen before strict are replaced at restart", async () => {
    const r = await rig();
    await sync(r, WIDE, "default");
    await allow(r);
    await start(r, { allow: ["git"] });
    expect(await run(r, "permission", "s1", "edits")).toBe(0);
    await sync(r, WIDE, "strict");
    expect(await run(r, "stop", "s1")).toBe(0);
    r.made.at(-1)!.exit(0);
    await settle();
    expect(await run(r, "resume", "s1")).toBe(0);
    expect(modeOfLast(r)).toBe("bypassPermissions");
    expect(commandsOfLast(r)).toContain("Bash(npm test)");
    expect(commandsOfLast(r)).not.toContain("Bash(git)");
  });

  it.each([
    [
      "a wider Hub mode never applies before the Allow",
      "all",
      "ask",
      "default",
    ],
    ["a narrower Hub mode applies at once", "edits", "all", "acceptEdits"],
  ])("%s", async (_, hubMode, projectMode, launched) => {
    const r = await rig();
    await sync(r, { ...WIDE, mode: hubMode }, "strict");
    expect(await run(r, "permission", "-w", "north", projectMode)).toBe(0);
    await start(r);
    expect(modeOfLast(r)).toBe(launched);
    expect(commandsOfLast(r)).not.toContain("Bash(npm test)");
  });

  it("leaves the choice open under the default setting", async () => {
    const r = await rig();
    await sync(r, WIDE, "default");
    await allow(r);
    await start(r, { permission: "edits" });
    expect(modeOfLast(r)).toBe("acceptEdits");
  });
});
