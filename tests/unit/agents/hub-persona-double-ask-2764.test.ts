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
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

jest.setTimeout(30_000);
afterEach(cleanupRigs);

const HUB = { url: "https://hub.example.test", token: "t" };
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
    await cmdAgents(
      ["start", "-w", "north", "--persona", `hub.${first.slug}`],
      r.deps,
    ),
  ).toBe(0);
}

const restart = async (r: Rig, id: string) => {
  expect(await cmdAgents(["stop", id], r.deps)).toBe(0);
  return cmdAgents(["resume", id], r.deps);
};
const said = (r: Rig, i: number) =>
  argAfter(r.made[i].args, "--append-system-prompt");

describe("2764: a version with wider permission and new text asks once", () => {
  it("one Allow of the permission also lets the new text in, with Ask me first on", async () => {
    const r = await rig();
    r.config.skillPacks = {
      den: undefined,
      user: undefined,
      hub: [null, { new_text_versions: "ask" }],
    } as typeof r.config.skillPacks;
    await startedOn(r, { slug: "scribe", version: 3, body: "SCRIBE-THREE" });
    await sync(r, () => [
      {
        slug: "scribe",
        version: 4,
        body: "SCRIBE-FOUR",
        mode: "auto",
        allowed_commands: ["git push"],
      },
    ]);
    const d = resolveAgentsDeps(r.deps);
    const c = checkHubPersonaAllow(d, { id: "hub.scribe" });
    if (!c.ok) throw new Error(c.error);
    expect((await runHubPersonaAllow(d, { ...c.args })).ok).toBe(true);

    expect(checkHubPersonaAllow(d, { id: "hub.scribe" })).toMatchObject({
      ok: false,
      code: "already_allowed",
    });
    expect(
      hubPane(r.stateDir, { url: HUB.url }, r.config).personas["hub.scribe"]
        .waits,
    ).toBeUndefined();
    expect(await restart(r, "hub.scribe")).toBe(0);
    expect(said(r, 1).includes("SCRIBE-FOUR")).toBe(true);
    expect(readRecord(r.stateDir, "hub.scribe")).toMatchObject({
      personaPin: 4,
    });
  });
});
