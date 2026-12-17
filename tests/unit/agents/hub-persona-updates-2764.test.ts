import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { readRecord } from "../../../src/shared/agents/records.js";
import { resolveAgentsDeps } from "../../../src/agents/deps-cli.js";
import {
  checkHubPersonaAllow,
  runHubPersonaAllow,
} from "../../../src/agents/hub-persona-allow.js";
import { hubPane } from "../../../src/hub-link/hub-persona-pane.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { syncHubPersonas } from "../../../src/hub-link/hub-personas.js";
import {
  allowHubGrant,
  offeredHubPersonas,
  textGrantOf,
} from "../../../src/shared/agents/hub-personas.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

jest.setTimeout(30_000);
afterEach(cleanupRigs);

const HUB = { url: "https://hub.example.test", token: "t" };
const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);
const argAfter = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

interface Offered {
  slug: string;
  version: number;
  body: string;
  mode?: string;
  allowed_commands?: string[];
}

function hub(offered: () => Offered[]) {
  return (async (input: string | URL) => {
    const o = offered();
    const u = new URL(String(input));
    const row = ({ body: _b, ...p }: Offered) => ({
      name: p.slug,
      summary: `About ${p.slug}`,
      id: `id-${p.slug}`,
      ...p,
    });
    if (u.pathname === "/api/personas")
      return Response.json({ personas: o.map(row) });
    const one = o.find((p) => u.pathname === `/api/personas/${p.slug}`);
    if (!one) return new Response("{}", { status: 404 });
    return Response.json({ ...row(one), body: one.body });
  }) as unknown as typeof fetch;
}

const sync = (r: Rig, offered: () => Offered[]) =>
  syncHubPersonas(r.stateDir, HUB, { fetch: hub(offered) });

async function startedOn(r: Rig, first: Offered) {
  r.deps.stopWaitMs = 3_000;
  await sync(r, () => [first]);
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
    await agents(r, "start", "-w", "north", "--persona", `hub.${first.slug}`),
  ).toBe(0);
}

const restart = async (r: Rig, id: string) => {
  expect(await agents(r, "stop", id)).toBe(0);
  return agents(r, "resume", id);
};
const said = (r: Rig, i: number) =>
  argAfter(r.made[i].args, "--append-system-prompt");

describe("2764: a version asking for more permission waits for the person", () => {
  it("the agent restarts on the version before until the person allows it", async () => {
    const r = await rig();
    await startedOn(r, { slug: "scribe", version: 3, body: "SCRIBE-THREE" });
    const wider = {
      slug: "scribe",
      version: 4,
      body: "SCRIBE-FOUR",
      mode: "auto",
      allowed_commands: ["git push"],
    };
    await sync(r, () => [wider]);
    expect(await restart(r, "hub.scribe")).toBe(0);
    expect(said(r, 1).includes("SCRIBE-THREE")).toBe(true);
    expect(said(r, 1).includes("SCRIBE-FOUR")).toBe(false);
    expect(readRecord(r.stateDir, "hub.scribe")).toMatchObject({
      personaPin: 3,
    });

    const ask = offeredHubPersonas(r.stateDir)[0].ask!;
    allowHubGrant(r.stateDir, ask.grant);
    expect(await restart(r, "hub.scribe")).toBe(0);
    expect(said(r, 2).includes("SCRIBE-FOUR")).toBe(true);
    expect(readRecord(r.stateDir, "hub.scribe")).toMatchObject({
      personaPin: 4,
    });
  });

  it("a version that asks for no more than the one before is not held", async () => {
    const r = await rig();
    await startedOn(r, { slug: "scribe", version: 3, body: "SCRIBE-THREE" });
    await sync(r, () => [
      { slug: "scribe", version: 4, body: "SCRIBE-FOUR", mode: "ask" },
    ]);
    expect(await restart(r, "hub.scribe")).toBe(0);
    expect(said(r, 1).includes("SCRIBE-FOUR")).toBe(true);
  });
});

describe("2764: Ask me first holds a text-only version", () => {
  const askFirst = (r: Rig, on: boolean) => {
    r.config.skillPacks = {
      den: undefined,
      user: undefined,
      hub: [null, on ? { new_text_versions: "ask" } : {}],
    } as typeof r.config.skillPacks;
  };

  it("keeps the version before until the person allows the new text", async () => {
    const r = await rig();
    askFirst(r, true);
    await startedOn(r, { slug: "scribe", version: 3, body: "SCRIBE-THREE" });
    await sync(r, () => [{ slug: "scribe", version: 4, body: "SCRIBE-FOUR" }]);
    expect(await restart(r, "hub.scribe")).toBe(0);
    expect(said(r, 1).includes("SCRIBE-THREE")).toBe(true);
    expect(readRecord(r.stateDir, "hub.scribe")).toMatchObject({
      personaPin: 3,
    });

    const waiting = offeredHubPersonas(r.stateDir)[0].persona;
    allowHubGrant(r.stateDir, textGrantOf(waiting));
    expect(await restart(r, "hub.scribe")).toBe(0);
    expect(said(r, 2).includes("SCRIBE-FOUR")).toBe(true);
    expect(readRecord(r.stateDir, "hub.scribe")).toMatchObject({
      personaPin: 4,
    });
  });

  it("takes the new text at once when the setting is auto", async () => {
    const r = await rig();
    askFirst(r, false);
    await startedOn(r, { slug: "scribe", version: 3, body: "SCRIBE-THREE" });
    await sync(r, () => [{ slug: "scribe", version: 4, body: "SCRIBE-FOUR" }]);
    expect(await restart(r, "hub.scribe")).toBe(0);
    expect(said(r, 1).includes("SCRIBE-FOUR")).toBe(true);
  });
});

describe("2764: a version that is withdrawn stops reaching agents", () => {
  it("the agent restarts on the newest approved version", async () => {
    const r = await rig();
    await startedOn(r, { slug: "scribe", version: 3, body: "SCRIBE-THREE" });
    await sync(r, () => [{ slug: "scribe", version: 4, body: "SCRIBE-FOUR" }]);
    expect(await restart(r, "hub.scribe")).toBe(0);
    await sync(r, () => [{ slug: "scribe", version: 3, body: "SCRIBE-THREE" }]);
    expect(await restart(r, "hub.scribe")).toBe(0);
    expect(said(r, 2).includes("SCRIBE-THREE")).toBe(true);
    expect(said(r, 2).includes("SCRIBE-FOUR")).toBe(false);
    expect(readRecord(r.stateDir, "hub.scribe")).toMatchObject({
      personaPin: 3,
    });
  });

  it("with no approved version left, the agent keeps what it has", async () => {
    const r = await rig();
    await startedOn(r, { slug: "scribe", version: 3, body: "SCRIBE-THREE" });
    await sync(r, () => []);
    expect(await restart(r, "hub.scribe")).toBe(0);
    expect(said(r, 1).includes("SCRIBE-THREE")).toBe(true);
  });
});

describe("2764: the person allows a text-only version", () => {
  const askFirst = (r: Rig) => {
    r.config.skillPacks = {
      den: undefined,
      user: undefined,
      hub: [null, { new_text_versions: "ask" }],
    } as typeof r.config.skillPacks;
  };
  const ADDED = "mark-added-2764";
  const waiting = async (): Promise<Rig> => {
    const r = await rig();
    askFirst(r);
    await startedOn(r, { slug: "scribe", version: 3, body: "SCRIBE" });
    await sync(r, () => [
      { slug: "scribe", version: 4, body: `SCRIBE\n${ADDED}` },
    ]);
    return r;
  };
  const pane = (r: Rig) =>
    hubPane(r.stateDir, { url: HUB.url }, r.config).personas["hub.scribe"];

  it("shows what waits, and on which version the agents stay", async () => {
    const r = await waiting();
    expect(pane(r).waits).toEqual({
      version: 4,
      on: 3,
      agents: ["hub.scribe"],
    });
  });

  it("asks with the new text and the agents, and allowing gives them it", async () => {
    const r = await waiting();
    const d = resolveAgentsDeps(r.deps);
    const c = checkHubPersonaAllow(d, { id: "hub.scribe" });
    if (!c.ok) throw new Error(c.error);
    expect(c.params).toMatchObject({ version: "4", newText: "1" });
    expect(c.detailKeys?.map((k) => k?.key)).toEqual([
      "ap.det.persona_text_allow.added",
      "ap.det.persona_text_allow.only",
      "ap.det.persona_text_allow.until",
      "ap.det.persona_text_allow.here",
    ]);
    expect(c.detailKeys?.[0]?.vars).toEqual({ text: ADDED });
    expect(c.detailKeys?.[2]?.vars).toEqual({
      agents: "hub.scribe",
      on: "3",
    });
    expect((await runHubPersonaAllow(d, { ...c.args })).ok).toBe(true);
    expect(pane(r).waits).toBeUndefined();
    expect(await restart(r, "hub.scribe")).toBe(0);
    expect(said(r, 1).includes(ADDED)).toBe(true);
  });

  it("has nothing to allow when the setting is auto", async () => {
    const r = await waiting();
    r.config.skillPacks = undefined;
    expect(pane(r).waits).toBeUndefined();
    expect(
      checkHubPersonaAllow(resolveAgentsDeps(r.deps), { id: "hub.scribe" }),
    ).toMatchObject({ ok: false, code: "nothing_to_allow" });
  });
});
