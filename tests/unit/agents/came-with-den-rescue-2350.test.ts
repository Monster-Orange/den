import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { resolveAgentsDeps } from "../../../src/agents/agent-ops.js";
import { personas } from "../../../src/agents/personas-cli.js";
import { reconcileAgentPersonas } from "../../../src/agents/persona-reconcile.js";
import { syncHubPersonas } from "../../../src/hub-link/hub-personas.js";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

jest.setTimeout(60_000);
afterEach(cleanupRigs);

const HUB = { url: "https://hub.example.test", token: "t" };
const SHIPPED = path.join(
  process.cwd(),
  "tests/unit/agents/fixtures/shipped-starters",
);
const shipped = fs.readdirSync(SHIPPED).sort();

const hub = (async (input: string | URL) => {
  const u = new URL(String(input));
  const row = (slug: string) => ({
    slug,
    id: `id-${slug}`,
    version: 1,
    name: slug,
    summary: `About ${slug}`,
  });
  if (u.pathname === "/api/personas")
    return Response.json({ personas: [row("reviewer")], retired: [] });
  const slug = u.pathname.split("/").pop() ?? "";
  return Response.json({ ...row(slug), body: `${slug} from Hub` });
}) as unknown as typeof fetch;

const EDITED = "---\nname: reviewer\n---\nMy own rules.\n";

const carriedDir = (r: Rig) => path.join(r.stateDir, "came-with-den");
const ownDir = (r: Rig) => path.join(r.stateDir, "personas");

function put(dir: string, name: string, text: string): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), text);
}

const own = (r: Rig): Record<string, string> =>
  fs.existsSync(ownDir(r))
    ? Object.fromEntries(
        fs
          .readdirSync(ownDir(r))
          .map((n) => [n, fs.readFileSync(path.join(ownDir(r), n), "utf-8")]),
      )
    : {};

const repoPersonas = (r: Rig) =>
  path.join(r.wsDir("north"), "shop", ".den", "personas");

async function setup(): Promise<Rig> {
  let wsDir = (_: string) => "";
  const r = await rig({
    workspaceServices: (ws) =>
      ws === "north"
        ? [{ address: "shop", path: path.join(wsDir("north"), "shop") }]
        : [],
  });
  wsDir = r.wsDir;
  fs.mkdirSync(path.join(r.wsDir("north"), "shop"), { recursive: true });
  fs.rmSync(ownDir(r), { recursive: true });
  return r;
}

async function onBuiltin(r: Rig, persona: string, id: string): Promise<void> {
  put(ownDir(r), `${persona}.md`, `---\nname: ${persona}\n---\nx\n`);
  expect(
    await cmdAgents(
      ["start", "-w", "north", "--persona", persona, "--id", id],
      r.deps,
    ),
  ).toBe(0);
  fs.rmSync(ownDir(r), { recursive: true });
  writeRecord(r.stateDir, {
    ...readRecord(r.stateDir, id)!,
    personaOrigin: "builtin",
  });
}

const run = (r: Rig) => reconcileAgentPersonas(resolveAgentsDeps(r.deps));
const listed = (r: Rig) => personas(resolveAgentsDeps(r.deps), "north");
const renamed = (r: Rig) => !fs.existsSync(carriedDir(r));

describe("2350: a person's changes in came-with-den are kept", () => {
  it.each(shipped)("shipped text %s is not copied", async (file) => {
    const r = await setup();
    put(
      carriedDir(r),
      `${file.split(".")[0]}.md`,
      fs.readFileSync(path.join(SHIPPED, file), "utf-8"),
    );
    run(r);
    expect(own(r)).toEqual({});
    expect(renamed(r)).toBe(true);
  });

  it("covers every version of the eight starters", () => {
    expect(shipped).toHaveLength(19);
  });

  it("an edited starter becomes the person's own and its agent stays on it", async () => {
    const r = await setup();
    await onBuiltin(r, "reviewer", "a1");
    put(carriedDir(r), "reviewer.md", EDITED);
    await syncHubPersonas(r.stateDir, HUB, { fetch: hub });
    expect(run(r).moved).toEqual([]);
    expect(own(r)).toEqual({ "reviewer.md": EDITED });
    expect(readRecord(r.stateDir, "a1")).toMatchObject({
      persona: "reviewer",
      personaOrigin: "local",
    });
    expect(run(r).moved).toEqual([]);
    expect(listed(r).get("reviewer")?.origin).toBe("local");
  });

  it("an added persona is kept and listed", async () => {
    const r = await setup();
    put(carriedDir(r), "scribe.md", "---\nname: scribe\n---\nWrite.\n");
    run(r);
    expect(listed(r).get("scribe")?.origin).toBe("local");
  });

  it.each([
    ["a project's", repoPersonas],
    [
      "a pack's",
      (r: Rig) => {
        r.config.personaPacks = ["pack"];
        return path.join(r.dir, "pack");
      },
    ],
    ["the person's own", ownDir],
  ])("a name clash with %s id takes a free id", async (_, dirOf) => {
    const r = await setup();
    await onBuiltin(r, "reviewer", "a1");
    const other = "---\nname: reviewer\n---\nSomeone else's.\n";
    const dir = dirOf(r);
    put(dir, "reviewer.md", other);
    put(carriedDir(r), "reviewer.md", EDITED);
    run(r);
    expect(fs.readFileSync(path.join(dir, "reviewer.md"), "utf-8")).toBe(other);
    expect(own(r)["reviewer-2.md"]).toBe(
      "---\nid: reviewer-2\nname: reviewer\n---\nMy own rules.\n",
    );
    expect(listed(r).get("reviewer-2")?.origin).toBe("local");
    expect(listed(r).has("reviewer")).toBe(true);
    expect(readRecord(r.stateDir, "a1")).toMatchObject({
      persona: "reviewer-2",
      personaOrigin: "local",
    });
  });

  it("an id line in the header is the one that changes", async () => {
    const r = await setup();
    put(ownDir(r), "mine.md", "---\nid: scribe\n---\nOther.\n");
    put(carriedDir(r), "a.md", "---\nid: scribe\nname: S\n---\nWrite.\n");
    run(r);
    expect(own(r)["scribe-2.md"]).toBe(
      "---\nid: scribe-2\nname: S\n---\nWrite.\n",
    );
  });

  it("an agent on the project's persona is unchanged", async () => {
    const r = await setup();
    await onBuiltin(r, "reviewer", "a1");
    writeRecord(r.stateDir, {
      ...readRecord(r.stateDir, "a1")!,
      personaOrigin: "project",
    });
    const before = readRecord(r.stateDir, "a1");
    put(repoPersonas(r), "reviewer.md", EDITED);
    put(carriedDir(r), "reviewer.md", `${EDITED}More.\n`);
    run(r);
    expect(readRecord(r.stateDir, "a1")).toEqual(before);
  });

  it("a crash between the copy and the rename makes no second copy", async () => {
    const r = await setup();
    await onBuiltin(r, "reviewer", "a1");
    put(repoPersonas(r), "reviewer.md", "---\nname: reviewer\n---\nTheirs.\n");
    put(carriedDir(r), "reviewer.md", EDITED);
    run(r);
    const after = own(r);
    put(carriedDir(r), "reviewer.md", EDITED);
    run(r);
    run(r);
    expect(own(r)).toEqual(after);
    expect(Object.keys(after)).toEqual(["reviewer-2.md"]);
  });

  it("a failed copy renames nothing and moves no agent on that persona", async () => {
    const r = await setup();
    await onBuiltin(r, "reviewer", "a1");
    put(carriedDir(r), "reviewer.md", EDITED);
    fs.writeFileSync(ownDir(r), "not a folder");
    await syncHubPersonas(r.stateDir, HUB, { fetch: hub });
    const before = readRecord(r.stateDir, "a1");
    expect(run(r).moved).toEqual([]);
    expect(renamed(r)).toBe(false);
    expect(readRecord(r.stateDir, "a1")).toEqual(before);
    fs.rmSync(ownDir(r));
    run(r);
    expect(renamed(r)).toBe(true);
    expect(own(r)).toEqual({ "reviewer.md": EDITED });
  });

  describe("3278: a file there that cannot be read", () => {
    const said = (spy: ReturnType<typeof jest.spyOn>) =>
      spy.mock.calls.map((c: unknown[]) => String(c[0])).join("");

    it("holds the agent on that persona, names the file, and the next run copies it", async () => {
      const r = await setup();
      await onBuiltin(r, "reviewer", "a1");
      put(carriedDir(r), "reviewer.md", EDITED);
      put(carriedDir(r), "writer.md", "---\nname: writer\n---\nMine.\n");
      const bad = path.join(carriedDir(r), "reviewer.md");
      fs.chmodSync(bad, 0o000);
      await syncHubPersonas(r.stateDir, HUB, { fetch: hub });
      const before = readRecord(r.stateDir, "a1");
      const spy = jest.spyOn(process.stderr, "write");
      try {
        expect(run(r).moved).toEqual([]);
        expect(said(spy)).toContain(`came_with_den_unreadable file=${bad}`);
      } finally {
        spy.mockRestore();
      }
      expect(renamed(r)).toBe(false);
      expect(own(r)).toEqual({});
      expect(readRecord(r.stateDir, "a1")).toEqual(before);
      fs.chmodSync(bad, 0o644);
      run(r);
      expect(renamed(r)).toBe(true);
      expect(Object.keys(own(r)).sort()).toEqual(["reviewer.md", "writer.md"]);
      expect(readRecord(r.stateDir, "a1")).toMatchObject({
        persona: "reviewer",
        personaOrigin: "local",
      });
    });
  });
});
