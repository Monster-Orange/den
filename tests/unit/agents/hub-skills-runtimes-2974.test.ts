import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "@jest/globals";
import { BUILTIN_CATALOG } from "../../../src/shared/agents/catalog";
import { catalogRuntime } from "../../../src/shared/agents/catalog-runtime";

const roots: string[] = [];
afterEach(() => {
  for (const d of roots.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-hubskills-"));
  roots.push(d);
  return d;
};
const skill = (dir: string, name: string) => {
  fs.mkdirSync(path.join(dir, name), { recursive: true });
  fs.writeFileSync(path.join(dir, name, "SKILL.md"), `# ${name}`);
};

function rig() {
  const root = tmp();
  const person = path.join(root, "person");
  fs.mkdirSync(person, { recursive: true });
  fs.writeFileSync(path.join(person, "auth.json"), "S");
  const hubPlugin = path.join(root, "hub-plugin");
  skill(path.join(hubPlugin, "skills"), "from-hub");
  skill(path.join(hubPlugin, "skills"), "shared");
  const pack = path.join(root, "pack");
  skill(pack, "from-pack");
  skill(pack, "shared");
  return { root, person, hubPlugin, pack, filesDir: path.join(root, "files") };
}

const launch = (id: string, r: ReturnType<typeof rig>, over: object) =>
  catalogRuntime(BUILTIN_CATALOG.find((e) => e.id === id)!).launch({
    bin: `/bin/${id}`,
    persona: {} as never,
    workspace: { name: "w", dir: r.root },
    agentId: "a1",
    worktree: r.root,
    mcp: {} as never,
    filesDir: r.filesDir,
    env: {},
    ...over,
  } as never);

const skillsOf = (home: string) =>
  fs.readdirSync(path.join(home, "skills")).sort();

describe("issue 2974: Hub skills reach Codex and Gemini through the per-agent home", () => {
  it("Codex: Hub skills alone (no pack) build the home and are linked in", () => {
    const r = rig();
    const out = launch("codex", r, {
      env: { CODEX_HOME: r.person },
      hubSkills: {
        plugins: [{ name: "hub-a", dir: r.hubPlugin }],
        withheld: [],
      },
    });
    const home = out.env.CODEX_HOME;
    expect(home).toBe(path.join(r.filesDir, "codex-home"));
    expect(skillsOf(home)).toEqual(["from-hub", "shared"]);
  });

  it("Gemini: Hub skills alone build GEMINI_CLI_HOME with the skills inside .gemini", () => {
    const r = rig();
    const dot = path.join(r.root, "home", ".gemini");
    fs.mkdirSync(dot, { recursive: true });
    const out = launch("gemini", r, {
      env: { HOME: path.join(r.root, "home") },
      hubSkills: {
        plugins: [{ name: "hub-a", dir: r.hubPlugin }],
        withheld: [],
      },
    });
    const root = out.env.GEMINI_CLI_HOME;
    expect(root).toBe(path.join(r.filesDir, "gemini-home"));
    expect(skillsOf(path.join(root, ".gemini"))).toEqual([
      "from-hub",
      "shared",
    ]);
  });

  it("a pack and a Hub skill with the same name: the pack's wins", () => {
    const r = rig();
    const out = launch("codex", r, {
      env: { CODEX_HOME: r.person },
      skillPacks: [{ name: "pstack", dir: r.pack }],
      hubSkills: {
        plugins: [{ name: "hub-a", dir: r.hubPlugin }],
        withheld: [],
      },
    });
    const skills = path.join(out.env.CODEX_HOME, "skills");
    expect(skillsOf(out.env.CODEX_HOME)).toEqual([
      "from-hub",
      "from-pack",
      "shared",
    ]);
    expect(fs.readlinkSync(path.join(skills, "shared"))).toBe(
      path.join(r.pack, "shared"),
    );
  });

  it("with neither packs nor Hub skills, no home and no env", () => {
    const r = rig();
    expect(launch("codex", r, { env: { CODEX_HOME: r.person } }).env).toEqual(
      {},
    );
  });

  it("a held-back Hub skill is named in the launch warnings by its id", () => {
    const r = rig();
    const out = launch("codex", r, {
      env: { CODEX_HOME: r.person },
      hubSkills: {
        plugins: [{ name: "hub-a", dir: r.hubPlugin }],
        withheld: [{ id: "acme:risky", why: "code" }],
      },
    });
    expect(out.warnings?.some((w) => w.includes("acme:risky"))).toBe(true);
  });
});
