import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { resolveAgentsDeps } from "../../../src/agents/deps-cli.js";
import {
  restartAgent,
  resumeAgent,
} from "../../../src/agents/lifecycle-cli.js";
import { changePersona } from "../../../src/agents/lifecycle-cli.js";
import { relaunchAgent } from "../../../src/agents/relaunch-cli.js";
import {
  agentFilesDir,
  readRecord,
  writeRecord,
} from "../../../src/shared/agents/records.js";
import { syncHubPersonas } from "../../../src/hub-link/hub-personas.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

jest.setTimeout(30_000);
afterEach(cleanupRigs);

const HUB = { url: "https://hub.example.test", token: "t" };
const RETIRED = { code: "persona_retired", status: 409 };
const ROW = {
  slug: "scribe",
  id: "id-scribe",
  version: 1,
  name: "scribe",
  summary: "About scribe",
};
const GONE = {
  id: "id-scribe",
  slug: "scribe",
  retired_on: "2026-12-23T00:00:00Z",
};

const hub = (answer: Record<string, unknown>) =>
  (async (input: string | URL) => {
    const u = new URL(String(input));
    if (u.pathname === "/api/personas") return Response.json(answer);
    return Response.json({ ...ROW, body: "SCRIBE-ONE" });
  }) as unknown as typeof fetch;

const sync = (r: Rig, answer: Record<string, unknown>) =>
  syncHubPersonas(r.stateDir, HUB, { fetch: hub(answer) });

async function started(): Promise<Rig> {
  const r = await rig();
  r.deps.stopWaitMs = 3_000;
  await sync(r, { personas: [ROW] });
  const push = r.made.push.bind(r.made);
  r.made.push = (...ps) => {
    for (const p of ps) {
      const kill = p.kill.bind(p);
      p.kill = (sig: string) => {
        kill(sig);
        setTimeout(() => p.exit(143), 5);
      };
    }
    return push(...ps);
  };
  const claude = path.join(r.dir, "claude-config");
  fs.mkdirSync(path.join(claude, "projects"), { recursive: true });
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: claude };
  expect(
    await cmdAgents(
      ["start", "-w", "north", "--persona", "hub.scribe"],
      r.deps,
    ),
  ).toBe(0);
  return r;
}
const stop = (r: Rig) => cmdAgents(["stop", "hub.scribe"], r.deps);

describe("2764: a retired Hub persona", () => {
  it("holds the resume of an agent that used it", async () => {
    const r = await started();
    expect(await stop(r)).toBe(0);
    await sync(r, { personas: [], retired: [GONE] });
    await expect(
      resumeAgent(resolveAgentsDeps(r.deps), "hub.scribe"),
    ).rejects.toMatchObject(RETIRED);
    expect(r.made.length).toBe(1);
  });

  it("refuses a restart before the running agent is stopped", async () => {
    const r = await started();
    await sync(r, { personas: [], retired: [GONE] });
    const killed = jest.spyOn(r.made[0], "kill");
    await expect(
      restartAgent(resolveAgentsDeps(r.deps), "hub.scribe", "north", "now"),
    ).rejects.toMatchObject(RETIRED);
    expect(killed).not.toHaveBeenCalled();
  });

  it("refuses a relaunch from handoff before anything stops", async () => {
    const r = await started();
    const files = agentFilesDir(r.stateDir, "hub.scribe");
    fs.mkdirSync(files, { recursive: true });
    const parts = [
      "Objective",
      "State",
      "Open items",
      "How to QA",
      "Next step",
    ];
    fs.writeFileSync(
      path.join(files, "handoff.md"),
      parts.map((h) => `## ${h}\nx\n`).join(""),
    );
    await sync(r, { personas: [], retired: [GONE] });
    const killed = jest.spyOn(r.made[0], "kill");
    await expect(
      relaunchAgent(resolveAgentsDeps(r.deps), "hub.scribe", "north", {
        fromHandoff: {},
      }),
    ).rejects.toMatchObject(RETIRED);
    expect(killed).not.toHaveBeenCalled();
  });

  it("starts a held agent again once it is switched to another persona", async () => {
    const r = await started();
    expect(await stop(r)).toBe(0);
    await sync(r, { personas: [], retired: [GONE] });
    const d = resolveAgentsDeps(r.deps);
    await changePersona(d, "hub.scribe", "north", { persona: "reviewer" });
    const rec = readRecord(r.stateDir, "hub.scribe")!;
    expect(rec.persona).toBe("reviewer");
    expect(rec.personaHubTag).toBeUndefined();
    expect(r.made.length).toBe(2);
  });

  it("restarts with the text it has when no version is approved, not retired", async () => {
    const r = await started();
    expect(await stop(r)).toBe(0);
    await sync(r, { personas: [], retired: [] });
    await resumeAgent(resolveAgentsDeps(r.deps), "hub.scribe");
    const args = r.made[1].args;
    const said = args[args.indexOf("--append-system-prompt") + 1];
    expect(said.includes("SCRIBE-ONE")).toBe(true);
  });

  it("holds an agent saved before Den recorded the Hub id", async () => {
    const r = await started();
    expect(await stop(r)).toBe(0);
    const { personaHubTag: _t, ...old } = readRecord(r.stateDir, "hub.scribe")!;
    writeRecord(r.stateDir, old);
    await sync(r, { personas: [], retired: [GONE] });
    await expect(
      resumeAgent(resolveAgentsDeps(r.deps), "hub.scribe"),
    ).rejects.toMatchObject(RETIRED);
  });

  it("does not hold an older agent while another persona is offered under the name", async () => {
    const r = await started();
    expect(await stop(r)).toBe(0);
    const { personaHubTag: _t, ...old } = readRecord(r.stateDir, "hub.scribe")!;
    writeRecord(r.stateDir, old);
    await sync(r, { personas: [ROW], retired: [{ ...GONE, id: "id-other" }] });
    await resumeAgent(resolveAgentsDeps(r.deps), "hub.scribe");
    expect(r.made.length).toBe(2);
  });

  it("does nothing different when Hub sends no retired list", async () => {
    const r = await started();
    expect(await stop(r)).toBe(0);
    await sync(r, { personas: [] });
    await resumeAgent(resolveAgentsDeps(r.deps), "hub.scribe");
    expect(r.made.length).toBe(2);
  });

  it("does not hold an agent for another persona that had the name", async () => {
    const r = await started();
    expect(await stop(r)).toBe(0);
    await sync(r, {
      personas: [],
      retired: [{ ...GONE, id: "id-other" }],
    });
    await resumeAgent(resolveAgentsDeps(r.deps), "hub.scribe");
    expect(r.made.length).toBe(2);
  });
});
