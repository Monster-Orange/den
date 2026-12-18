import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { reconcileAgentPersonas } from "../../../src/agents/persona-reconcile.js";
import {
  listPersonas,
  resolveAgentsDeps,
} from "../../../src/agents/agent-ops.js";
import { syncHubPersonas } from "../../../src/hub-link/hub-personas.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

jest.setTimeout(60_000);
afterEach(cleanupRigs);

const ROOT = path.resolve(__dirname, "../../..");
const HUB = { url: "https://hub.example.test", token: "t" };
const ROW = (slug: string) => ({
  slug,
  id: `id-${slug}`,
  version: 1,
  name: slug,
  summary: `About ${slug}`,
});

const hub = (slugs: string[]) =>
  (async (input: string | URL) => {
    const u = new URL(String(input));
    if (u.pathname === "/api/personas")
      return Response.json({ personas: slugs.map(ROW), retired: [] });
    const slug = u.pathname.split("/").pop() ?? "";
    return Response.json({ ...ROW(slug), body: `${slug} from Hub` });
  }) as unknown as typeof fetch;

const sync = (r: Rig, slugs: string[]) =>
  syncHubPersonas(r.stateDir, HUB, { fetch: hub(slugs) });

const own = (id: string) =>
  `---\nname: ${id}\nrole: reviewer\ndescription: mine\n---\n\nMine.\n`;

function putLocal(r: Rig, id: string): string {
  const file = path.join(r.stateDir, "personas", `${id}.md`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, own(id));
  return file;
}

const startAs = async (r: Rig, persona: string, id: string) =>
  expect(
    await cmdAgents(
      ["start", "-w", "north", "--persona", persona, "--id", id],
      r.deps,
    ),
  ).toBe(0);

const notes = (r: Rig) =>
  new NotificationStore(r.stateDir)
    .list()
    .filter((n) => n.msg?.key === "bell.m.personaGone");

describe("2350: the npm package carries no persona", () => {
  it("lists no persona file but server.md", () => {
    const out = spawnSync(
      "npm",
      ["pack", "--dry-run", "--json", "--ignore-scripts"],
      { cwd: ROOT, encoding: "utf-8", timeout: 120_000 },
    );
    const json = out.stdout.slice(out.stdout.search(/^\[$/m));
    const files: string[] = JSON.parse(json)[0].files.map(
      (f: { path: string }) => f.path,
    );
    expect(
      files
        .filter((f) => /^src\/shared\/agents\/(?!guardrails\/).*\.md$/.test(f))
        .sort(),
    ).toEqual(["src/shared/agents/server-pack/server.md"]);
    expect(files.some((f) => f.includes("came-with-den"))).toBe(false);
  });
});

describe("2350: an agent whose persona is in Hub moves to the Hub version", () => {
  it("a plain id moves to hub.<slug> and its record says so", async () => {
    const r = await rig();
    const file = putLocal(r, "reviewer");
    await startAs(r, "reviewer", "rv");
    fs.rmSync(file);
    await sync(r, ["reviewer"]);
    const out = reconcileAgentPersonas(resolveAgentsDeps(r.deps));
    expect(out.moved).toEqual([
      { agent: "rv", from: "reviewer", to: "hub.reviewer" },
    ]);
    expect(readRecord(r.stateDir, "rv")).toMatchObject({
      persona: "hub.reviewer",
      personaOrigin: "hub",
    });
    expect(readRecord(r.stateDir, "rv")?.personaPin).toBeUndefined();
    expect(readRecord(r.stateDir, "rv")?.stoppedAt).toBeUndefined();
  });

  it("a project or local copy with the same id keeps the agent where it is", async () => {
    const r = await rig();
    putLocal(r, "reviewer");
    await startAs(r, "reviewer", "rv");
    await sync(r, ["reviewer"]);
    const out = reconcileAgentPersonas(resolveAgentsDeps(r.deps));
    expect(out.moved).toEqual([]);
    expect(readRecord(r.stateDir, "rv")).toMatchObject({
      persona: "reviewer",
      personaOrigin: "local",
    });
  });
});

describe("2350: an agent whose persona is in neither place is flagged", () => {
  it("keeps its record and keeps running, with a log code and a bell note", async () => {
    const r = await rig();
    putLocal(r, "ghost");
    await startAs(r, "ghost", "gh");
    const before = readRecord(r.stateDir, "gh");
    fs.rmSync(path.join(r.stateDir, "personas", "ghost.md"));
    await sync(r, ["reviewer"]);
    const out = reconcileAgentPersonas(resolveAgentsDeps(r.deps));
    expect(out.flagged).toEqual([
      { agent: "gh", persona: "ghost", code: "persona_gone_everywhere" },
    ]);
    expect(out.moved).toEqual([]);
    expect(readRecord(r.stateDir, "gh")).toEqual(before);
    expect(notes(r)).toHaveLength(1);
    expect(notes(r)[0]).toMatchObject({
      msg: { key: "bell.m.personaGone", vars: { name: "ghost" } },
    });
    reconcileAgentPersonas(resolveAgentsDeps(r.deps));
    expect(notes(r)).toHaveLength(1);
  });

  it("is never flagged while Den has not yet read an answer from a linked Hub", async () => {
    const r = await rig();
    putLocal(r, "ghost");
    await startAs(r, "ghost", "gh");
    fs.rmSync(path.join(r.stateDir, "personas", "ghost.md"));
    const rec = readRecord(r.stateDir, "gh")!;
    writeRecord(r.stateDir, rec);
    const out = reconcileAgentPersonas(resolveAgentsDeps(r.deps), {
      hubAnswered: false,
    });
    expect(out.flagged).toEqual([]);
    expect(notes(r)).toHaveLength(0);
  });
});

describe("2350: agents.persona_packs is read and ignored", () => {
  it("says so once with a code, and lists none of the pack", async () => {
    const r = await rig();
    const pack = path.join(r.dir, "pack");
    fs.mkdirSync(pack);
    fs.writeFileSync(path.join(pack, "extra.md"), own("extra"));
    r.config.personaPacks = [pack];
    const said: string[] = [];
    const spy = jest
      .spyOn(process.stderr, "write")
      .mockImplementation((c: string | Uint8Array) => {
        said.push(String(c));
        return true;
      });
    try {
      reconcileAgentPersonas(resolveAgentsDeps(r.deps));
      reconcileAgentPersonas(resolveAgentsDeps(r.deps));
    } finally {
      spy.mockRestore();
    }
    expect(
      said.filter((l) => l.startsWith("persona_packs_ignored")),
    ).toHaveLength(1);
    expect(
      listPersonas(resolveAgentsDeps(r.deps)).map((p) => p.id),
    ).not.toContain("extra");
  });
});
