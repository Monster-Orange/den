import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { reconcileAgentPersonas } from "../../../src/agents/persona-reconcile.js";
import {
  listPersonas,
  personaDetail,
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

const asBuiltin = (r: Rig, id: string) =>
  writeRecord(r.stateDir, {
    ...readRecord(r.stateDir, id)!,
    personaOrigin: "builtin",
  });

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
    asBuiltin(r, "rv");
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
    expect(reconcileAgentPersonas(resolveAgentsDeps(r.deps)).flagged).toEqual(
      [],
    );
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

describe("2350: agents.persona_packs still loads a listed pack (rules text appended to each file)", () => {
  const RULES =
    "## House rules\n\nThese apply to every agent here runs, whatever its persona.\n\nRULES-head-4b2d\n- RULES-body-9c1e\n";
  const BUILDER =
    "---\nname: den-builder\nrole: sde\ndescription: Implements back-end stories, test first.\nsubagent_model: opus\ncontext:\n  [\n    the story and its acceptance criteria,\n    the repo's conventions,\n  ]\n---\n\nBODY-den-builder-7f3a\n";
  const built = (src: string) =>
    `${src}\n<!-- generated by sync.sh from den-builder.md plus src/_rules.md. -->\n\n${RULES}`;

  function lairPack(r: Rig): string {
    const pack = path.join(r.dir, "personas");
    fs.mkdirSync(path.join(pack, "src"), { recursive: true });
    fs.writeFileSync(path.join(pack, "src", "_rules.md"), RULES);
    fs.writeFileSync(path.join(pack, "den-builder.md"), built(BUILDER));
    fs.writeFileSync(
      path.join(pack, "hub-builder.md"),
      built(BUILDER.replaceAll("den-builder", "hub-builder")),
    );
    return pack;
  }

  it("loads den-builder with its persona text and the appended rules intact", async () => {
    const r = await rig();
    r.config.personaPacks = [lairPack(r)];
    const d = resolveAgentsDeps(r.deps);
    const ids = listPersonas(d).map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(["den-builder", "hub-builder"]));
    const got = personaDetail(d, "den-builder");
    expect(got.origin).toBe("distribution");
    expect(got.instructions).toContain("BODY-den-builder-7f3a");
    expect(got.instructions).toContain("RULES-head-4b2d");
    expect(got.instructions).toContain("RULES-body-9c1e");
  });

  it("starts an agent on a pack persona", async () => {
    const r = await rig();
    r.config.personaPacks = [lairPack(r)];
    await startAs(r, "den-builder", "pack-1");
    expect(readRecord(r.stateDir, "pack-1")?.persona).toBe("den-builder");
  });

  it("a pack persona is not reported gone by the reconcile", async () => {
    const r = await rig();
    r.config.personaPacks = [lairPack(r)];
    await startAs(r, "den-builder", "pack-2");
    const out = reconcileAgentPersonas(resolveAgentsDeps(r.deps), {
      hubAnswered: true,
    });
    expect(out.flagged).toEqual([]);
    expect(notes(r)).toHaveLength(0);
  });

  it("says once, with a code, that persona_packs is deprecated", async () => {
    const r = await rig();
    r.config.personaPacks = [lairPack(r)];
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
      said.filter((l) => l.startsWith("persona_packs_deprecated")),
    ).toHaveLength(1);
    expect(said.some((l) => l.startsWith("persona_packs_ignored"))).toBe(false);
  });
});
