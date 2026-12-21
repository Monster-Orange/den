import { afterEach, describe, expect, it } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { catalogRuntime } from "../../../src/shared/agents/catalog-runtime";
import { BUILTIN_CATALOG } from "../../../src/shared/agents/catalog";
import {
  buildSkillsHome,
  removeSkillsHome,
} from "../../../src/shared/agents/skills-home";

const roots: string[] = [];
afterEach(() => {
  for (const d of roots.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-codex-home-"));
  roots.push(d);
  return d;
};
const write = (file: string, text = "x") => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const skill = (dir: string, name: string) =>
  write(path.join(dir, name, "SKILL.md"), `---\nname: ${name}\n---\n`);
const isLink = (p: string) => fs.lstatSync(p).isSymbolicLink();

interface Rig {
  person: string;
  packs: string;
  home: string;
}
function rig(): Rig {
  const root = tmp();
  const person = path.join(root, "person-codex");
  const packs = path.join(root, "packs");
  write(path.join(person, "auth.json"), "SECRET");
  write(path.join(person, "config.toml"), "model='m'");
  write(path.join(person, "history.jsonl"), "h");
  write(path.join(person, "sessions", "2026", "a.jsonl"), "S");
  skill(path.join(person, "skills"), "mine");
  skill(path.join(person, "skills"), "shared");
  skill(packs, "tdd");
  skill(packs, "shared");
  return {
    person,
    packs,
    home: path.join(root, "agent-files", "a1", "codex-home"),
  };
}
const build = (r: Rig) =>
  buildSkillsHome({
    home: r.home,
    personDir: r.person,
    packDirs: [r.packs],
  });

describe("issue 2974: a per-agent skills home", () => {
  it("links every entry of the person's folder except skills/, so sign-in, config, history and sessions behave as today", () => {
    const r = rig();
    expect(build(r)).toBe(r.home);
    for (const name of [
      "auth.json",
      "config.toml",
      "history.jsonl",
      "sessions",
    ]) {
      expect(isLink(path.join(r.home, name))).toBe(true);
      expect(fs.readlinkSync(path.join(r.home, name))).toBe(
        path.join(r.person, name),
      );
    }
    expect(fs.readFileSync(path.join(r.home, "auth.json"), "utf8")).toBe(
      "SECRET",
    );
  });

  it("writes skills/ as a real folder: the pack's skills and the person's own, theirs winning a clash", () => {
    const r = rig();
    build(r);
    const skills = path.join(r.home, "skills");
    expect(isLink(skills)).toBe(false);
    expect(fs.readdirSync(skills).sort()).toEqual(["mine", "shared", "tdd"]);
    for (const n of ["mine", "shared", "tdd"])
      expect(isLink(path.join(skills, n))).toBe(true);
    expect(fs.readlinkSync(path.join(skills, "shared"))).toBe(
      path.join(r.person, "skills", "shared"),
    );
    expect(fs.readlinkSync(path.join(skills, "tdd"))).toBe(
      path.join(r.packs, "tdd"),
    );
  });

  it("is per agent: a second build keeps what Codex wrote in the home and refreshes only the skills", () => {
    const r = rig();
    build(r);
    write(path.join(r.home, "installation_id"), "kept-by-codex");
    fs.rmSync(path.join(r.packs, "tdd"), { recursive: true });
    skill(r.packs, "why");
    build(r);
    expect(fs.readFileSync(path.join(r.home, "installation_id"), "utf8")).toBe(
      "kept-by-codex",
    );
    expect(fs.readdirSync(path.join(r.home, "skills")).sort()).toEqual([
      "mine",
      "shared",
      "why",
    ]);
  });

  it("with no folder of the person's, it builds nothing", () => {
    const r = rig();
    expect(
      buildSkillsHome({
        home: r.home,
        personDir: path.join(r.person, "nope"),
        packDirs: [r.packs],
      }),
    ).toBeUndefined();
    expect(fs.existsSync(r.home)).toBe(false);
  });

  it("when the person's folder is the home itself, it builds nothing and touches nothing", () => {
    const r = rig();
    expect(
      buildSkillsHome({
        home: r.person,
        personDir: r.person,
        packDirs: [r.packs],
      }),
    ).toBeUndefined();
    expect(fs.readFileSync(path.join(r.person, "auth.json"), "utf8")).toBe(
      "SECRET",
    );
    expect(fs.readdirSync(path.join(r.person, "skills")).sort()).toEqual([
      "mine",
      "shared",
    ]);
  });

  it("an entry the person removed is dropped from the home at the next build", () => {
    const r = rig();
    build(r);
    expect(isLink(path.join(r.home, "history.jsonl"))).toBe(true);
    fs.rmSync(path.join(r.person, "history.jsonl"));
    build(r);
    expect(() => fs.lstatSync(path.join(r.home, "history.jsonl"))).toThrow();
    expect(isLink(path.join(r.home, "auth.json"))).toBe(true);
  });

  it("cleanup removes the per-agent folder and never reaches through a link: the person's files survive", () => {
    const r = rig();
    build(r);
    removeSkillsHome(r.home);
    expect(fs.existsSync(r.home)).toBe(false);
    expect(fs.readFileSync(path.join(r.person, "auth.json"), "utf8")).toBe(
      "SECRET",
    );
    expect(fs.readFileSync(path.join(r.person, "config.toml"), "utf8")).toBe(
      "model='m'",
    );
    expect(
      fs.readFileSync(
        path.join(r.person, "sessions", "2026", "a.jsonl"),
        "utf8",
      ),
    ).toBe("S");
    expect(
      fs.existsSync(path.join(r.person, "skills", "mine", "SKILL.md")),
    ).toBe(true);
    expect(fs.existsSync(path.join(r.packs, "tdd", "SKILL.md"))).toBe(true);
  });
});

describe("issue 2974: the Codex runtime's launch", () => {
  const entry = BUILTIN_CATALOG.find((e) => e.id === "codex")!;
  const launch = (r: Rig, over: Record<string, unknown>) =>
    catalogRuntime(entry).launch({
      bin: "/bin/codex",
      persona: {} as never,
      workspace: { name: "w", dir: r.packs },
      agentId: "a1",
      worktree: r.packs,
      mcp: {} as never,
      filesDir: path.dirname(r.home),
      env: { CODEX_HOME: r.person },
      ...over,
    } as never);

  it("with packs and a person folder, sets CODEX_HOME to the agent's own home", () => {
    const r = rig();
    const out = launch(r, { skillPacks: [{ name: "pstack", dir: r.packs }] });
    expect(out.env).toEqual({ CODEX_HOME: r.home });
    expect(fs.existsSync(path.join(r.home, "skills", "tdd", "SKILL.md"))).toBe(
      true,
    );
  });

  it("with no packs, launches as today: no CODEX_HOME", () => {
    const r = rig();
    expect(launch(r, {}).env).toEqual({});
    expect(fs.existsSync(r.home)).toBe(false);
  });

  it("a runtime that is not Codex never gets CODEX_HOME, even with packs and a folder", () => {
    const r = rig();
    for (const id of ["gemini", "grok"]) {
      const other = BUILTIN_CATALOG.find((e) => e.id === id)!;
      const out = catalogRuntime(other).launch({
        bin: `/bin/${id}`,
        persona: {} as never,
        workspace: { name: "w", dir: r.packs },
        agentId: "a1",
        worktree: r.packs,
        mcp: {} as never,
        filesDir: path.dirname(r.home),
        env: { CODEX_HOME: r.person },
        skillPacks: [{ name: "pstack", dir: r.packs }],
      } as never);
      expect(out.env).toEqual({});
    }
    expect(fs.existsSync(r.home)).toBe(false);
  });

  it("with no folder of the person's, launches as today: no CODEX_HOME", () => {
    const r = rig();
    const out = launch(r, {
      skillPacks: [{ name: "pstack", dir: r.packs }],
      env: { CODEX_HOME: path.join(r.person, "nope") },
    });
    expect(out.env).toEqual({});
  });
});

describe("issue 2974: the Gemini runtime's launch", () => {
  const entry = BUILTIN_CATALOG.find((e) => e.id === "gemini")!;
  const launch = (r: Rig, over: Record<string, unknown>) =>
    catalogRuntime(entry).launch({
      bin: "/bin/gemini",
      persona: {} as never,
      workspace: { name: "w", dir: r.packs },
      agentId: "a1",
      worktree: r.packs,
      mcp: {} as never,
      filesDir: path.dirname(r.home),
      env: { GEMINI_CLI_HOME: path.dirname(r.person) },
      ...over,
    } as never);
  const geminiRig = () => {
    const r = rig();
    const dot = path.join(path.dirname(r.person), ".gemini");
    fs.renameSync(r.person, dot);
    return { ...r, person: dot };
  };

  it("with packs and the person's .gemini, sets GEMINI_CLI_HOME to the agent's own root, with .gemini linked inside it", () => {
    const r = geminiRig();
    const out = launch(r, { skillPacks: [{ name: "pstack", dir: r.packs }] });
    const root = path.join(path.dirname(r.home), "gemini-home");
    expect(out.env).toEqual({ GEMINI_CLI_HOME: root });
    const dot = path.join(root, ".gemini");
    expect(isLink(path.join(dot, "auth.json"))).toBe(true);
    expect(isLink(path.join(dot, "skills"))).toBe(false);
    expect(fs.readdirSync(path.join(dot, "skills")).sort()).toEqual([
      "mine",
      "shared",
      "tdd",
    ]);
  });

  it("the person's root comes from HOME when GEMINI_CLI_HOME is not set", () => {
    const r = geminiRig();
    const out = launch(r, {
      skillPacks: [{ name: "pstack", dir: r.packs }],
      env: { HOME: path.dirname(r.person) },
    });
    expect(Object.keys(out.env)).toEqual(["GEMINI_CLI_HOME"]);
  });

  it("with no .gemini of the person's, or no packs, launches as today: no GEMINI_CLI_HOME", () => {
    const r = geminiRig();
    expect(launch(r, {}).env).toEqual({});
    const out = launch(r, {
      skillPacks: [{ name: "pstack", dir: r.packs }],
      env: { GEMINI_CLI_HOME: path.join(path.dirname(r.person), "nope") },
    });
    expect(out.env).toEqual({});
  });
});
