import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  resolveAgentsDeps,
  agentTools,
} from "../../../src/agents/agent-ops.js";
import { personaFor } from "../../../src/agents/persona-pin.js";
import { personas } from "../../../src/agents/personas-cli.js";
import { reconcileAgentPersonas } from "../../../src/agents/persona-reconcile.js";
import { syncHubPersonas } from "../../../src/hub-link/hub-personas.js";
import { personaUse } from "../../../src/hub-link/hub-persona-use.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import {
  listRecords,
  readRecord,
  writeRecord,
} from "../../../src/shared/agents/records.js";
import { SERVER_SCOPE } from "../../../src/shared/agents/server-agent.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

jest.setTimeout(60_000);
afterEach(cleanupRigs);

const HUB = { url: "https://hub.example.test", token: "t" };
const STARTERS = [
  "be-dev",
  "devops",
  "fe-dev",
  "orchestrator",
  "planner",
  "reviewer",
  "tester",
  "ux-designer",
];

const hubOf = (slugs: string[]) =>
  (async (input: string | URL) => {
    const u = new URL(String(input));
    const row = (slug: string) => ({
      slug,
      id: `id-${slug}`,
      version: 1,
      name: slug,
      summary: `About ${slug}`,
    });
    if (u.pathname === "/api/personas")
      return Response.json({ personas: slugs.map(row), retired: [] });
    const slug = u.pathname.split("/").pop() ?? "";
    return Response.json({ ...row(slug), body: `${slug} from Hub` });
  }) as unknown as typeof fetch;

const sync = (r: Rig, slugs: string[]) =>
  syncHubPersonas(r.stateDir, HUB, { fetch: hubOf(slugs) });

async function runningOn(r: Rig, persona: string, id: string): Promise<void> {
  expect(
    await cmdAgents(
      ["start", "-w", "north", "--persona", persona, "--id", id],
      r.deps,
    ),
  ).toBe(0);
}

function dropLocal(r: Rig): void {
  fs.rmSync(path.join(r.stateDir, "personas"), { recursive: true });
  for (const rec of listRecords(r.stateDir))
    writeRecord(r.stateDir, { ...rec, personaOrigin: "builtin" });
}

const carried = (r: Rig) => {
  const dir = path.join(r.stateDir, "came-with-den");
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(
    path.join(
      process.cwd(),
      "tests/unit/agents/fixtures/shipped-starters/planner.d393b12f.md",
    ),
    path.join(dir, "planner.md"),
  );
  fs.writeFileSync(path.join(r.stateDir, "came-with-den.json"), "{}\n");
};

const asides = (r: Rig) =>
  fs
    .readdirSync(r.stateDir)
    .filter((n) => n.includes(".bak-") && n.startsWith("came-with-den"))
    .sort();

const gone = (r: Rig) =>
  new NotificationStore(r.stateDir)
    .list()
    .filter((n) => n.msg?.key === "bell.m.personaGone");

describe("2350: a starter id moves to hub.<id>", () => {
  it.each(STARTERS)("%s moves to the Hub persona of that id", async (id) => {
    const r = await rig();
    await runningOn(r, id, "a1");
    dropLocal(r);
    await sync(r, STARTERS);
    const out = reconcileAgentPersonas(resolveAgentsDeps(r.deps));
    expect(out.moved).toEqual([{ agent: "a1", from: id, to: `hub.${id}` }]);
    expect(readRecord(r.stateDir, "a1")).toMatchObject({
      persona: `hub.${id}`,
      personaOrigin: "hub",
    });
  });

  it("a record with no recorded origin moves too", async () => {
    const r = await rig();
    await runningOn(r, "reviewer", "a1");
    dropLocal(r);
    const rec = readRecord(r.stateDir, "a1")!;
    delete rec.personaOrigin;
    writeRecord(r.stateDir, rec);
    await sync(r, STARTERS);
    const out = reconcileAgentPersonas(resolveAgentsDeps(r.deps));
    expect(out.moved).toEqual([
      { agent: "a1", from: "reviewer", to: "hub.reviewer" },
    ]);
  });

  it("a moved agent is counted as using the Hub version once it resumes", async () => {
    const r = await rig();
    await runningOn(r, "reviewer", "a1");
    dropLocal(r);
    await sync(r, STARTERS);
    const d = resolveAgentsDeps(r.deps);
    reconcileAgentPersonas(d);
    expect(personaUse(r.stateDir, HUB)).toEqual([]);
    expect(await cmdAgents(["stop", "a1"], r.deps)).toBe(0);
    r.made[0].exit(0);
    await settle(200);
    const code = await cmdAgents(["resume", "a1"], r.deps);
    expect([code, r.err]).toEqual([0, []]);
    expect(readRecord(r.stateDir, "a1")).toMatchObject({ personaPin: 1 });
    expect(personaUse(r.stateDir, HUB)).toEqual([
      { slug: "reviewer", version: 1, agents: 1 },
    ]);
  });

  it("the server agent's record is left alone", async () => {
    const r = await rig();
    await runningOn(r, "reviewer", "a1");
    dropLocal(r);
    writeRecord(r.stateDir, {
      ...readRecord(r.stateDir, "a1")!,
      workspace: SERVER_SCOPE,
    });
    const before = readRecord(r.stateDir, "a1");
    await sync(r, STARTERS);
    const out = reconcileAgentPersonas(resolveAgentsDeps(r.deps));
    expect(out).toEqual({ moved: [], flagged: [] });
    expect(readRecord(r.stateDir, "a1")).toEqual(before);
  });

  it("a record that still says reviewer resolves to the Hub persona until it moves", async () => {
    const r = await rig();
    await runningOn(r, "reviewer", "a1");
    dropLocal(r);
    await sync(r, STARTERS);
    const d = resolveAgentsDeps(r.deps);
    const rec = readRecord(r.stateDir, "a1")!;
    expect(personaFor(d, rec, personas(d, "north"))?.id).toBe("hub.reviewer");
  });
});

describe("2350: the carried folder goes aside, never deleted", () => {
  it("an agent on a carried copy moves where Hub has the id Approved", async () => {
    const r = await rig();
    await runningOn(r, "planner", "a1");
    dropLocal(r);
    carried(r);
    await sync(r, ["planner"]);
    const out = reconcileAgentPersonas(resolveAgentsDeps(r.deps));
    expect(out.moved).toEqual([
      { agent: "a1", from: "planner", to: "hub.planner" },
    ]);
    expect(fs.existsSync(path.join(r.stateDir, "came-with-den"))).toBe(false);
    expect(fs.existsSync(path.join(r.stateDir, "came-with-den.json"))).toBe(
      false,
    );
    const [folder] = asides(r).filter(
      (n) => !n.endsWith(".json") && !n.includes(".json."),
    );
    expect(folder).toMatch(/^came-with-den\.bak-\d{4}-\d{2}-\d{2}/);
    expect(fs.readdirSync(path.join(r.stateDir, folder))).toEqual([
      "planner.md",
    ]);
    expect(asides(r)).toHaveLength(2);
  });

  it("with no Approved id in Hub the agent stays, is flagged, and the folder is kept aside", async () => {
    const r = await rig();
    await runningOn(r, "planner", "a1");
    dropLocal(r);
    const before = readRecord(r.stateDir, "a1");
    carried(r);
    await sync(r, ["reviewer"]);
    reconcileAgentPersonas(resolveAgentsDeps(r.deps));
    const out = reconcileAgentPersonas(resolveAgentsDeps(r.deps));
    expect(out.moved).toEqual([]);
    expect(out.flagged).toEqual([
      { agent: "a1", persona: "planner", code: "persona_gone_everywhere" },
    ]);
    expect(readRecord(r.stateDir, "a1")).toEqual(before);
    expect(gone(r)).toHaveLength(1);
    expect(fs.existsSync(path.join(r.stateDir, "came-with-den"))).toBe(false);
    expect(asides(r)).toHaveLength(2);
  });

  it("is idempotent: a second run renames nothing more", async () => {
    const r = await rig();
    carried(r);
    await sync(r, []);
    reconcileAgentPersonas(resolveAgentsDeps(r.deps));
    const first = asides(r);
    expect(first).toHaveLength(2);
    reconcileAgentPersonas(resolveAgentsDeps(r.deps));
    expect(asides(r)).toEqual(first);
  });
});

describe("2350: an agent can read its own persona", () => {
  it("the details an agent reads carry persona and personaOrigin", async () => {
    const r = await rig();
    await runningOn(r, "planner", "a1");
    const t = await agentTools(resolveAgentsDeps(r.deps), "a1", "north");
    expect(t).toMatchObject({ persona: "planner", personaOrigin: "local" });
  });
});
