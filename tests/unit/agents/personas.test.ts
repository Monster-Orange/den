import { afterEach, describe, expect, it } from "@jest/globals";
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  loadPersonas,
  parsePersona,
  readPack,
} from "../../../src/shared/agents/personas.js";
import { readAgentsConfig } from "../../../src/shared/den-config.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function pack(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-pack-"));
  tmps.push(dir);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

const CLAUDE_CODE_AGENT = [
  "---",
  "name: code-reviewer",
  "description: Reviews code for quality and security. Use after every change.",
  "tools: Read, Grep, Glob, Bash",
  "model: sonnet",
  "color: red",
  "---",
  "",
  "You are a senior code reviewer.",
  "",
  "Check every change for correctness.",
  "",
].join("\n");

describe("parsePersona", () => {
  it("reads a Claude Code agent file as it is", () => {
    const p = parsePersona(CLAUDE_CODE_AGENT, "/pack/code-reviewer.md");
    expect(p).toEqual({
      id: "code-reviewer",
      hash: createHash("sha256").update(CLAUDE_CODE_AGENT).digest("hex"),
      description:
        "Reviews code for quality and security. Use after every change.",
      category: "engineering",
      allowedCommands: [],
      origin: "builtin",
      prompt:
        "You are a senior code reviewer.\n\nCheck every change for correctness.",
      model: "sonnet",
      standing: false,
      tools: ["Read", "Grep", "Glob", "Bash"],
      context: [],
      source: "/pack/code-reviewer.md",
    });
  });

  it("reads Den's own keys: id, role, runtime, model, standing, context, argv", () => {
    const p = parsePersona(
      [
        "---",
        "id: planner",
        "name: Planner",
        "role: Writes stories and acceptance criteria.",
        "runtime: generic",
        "model: some-model",
        "standing: true",
        "tools: [read, search]",
        "context: [docs/specs, the design system]",
        'argv: ["aider", "--model", "{model}"]',
        "---",
        "Plan the work.",
      ].join("\n"),
      "/pack/x.md",
    );
    expect(p).toMatchObject({
      id: "planner",
      description: "Writes stories and acceptance criteria.",
      runtime: "generic",
      model: "some-model",
      standing: true,
      tools: ["read", "search"],
      context: ["docs/specs", "the design system"],
      argv: ["aider", "--model", "{model}"],
      prompt: "Plan the work.",
    });
  });

  it("model: inherit means no model of its own (Claude Code's default)", () => {
    const p = parsePersona(
      "---\nname: a\ndescription: d\nmodel: inherit\n---\nbody\n",
      "/p/a.md",
    );
    expect(p?.model).toBeUndefined();
  });

  it("the file name is the id when the front matter names none", () => {
    const p = parsePersona("---\ndescription: d\n---\nbody\n", "/p/fe-dev.md");
    expect(p?.id).toBe("fe-dev");
  });

  it("a file without front matter is not a persona (a pack's README)", () => {
    expect(parsePersona("# About this pack\n", "/p/README.md")).toBeNull();
  });

  it("bad front matter is an error naming the file and the key", () => {
    expect(() =>
      parsePersona("---\nname: a\nstanding: yes please\n---\nb", "/p/a.md"),
    ).toThrow(/\/p\/a\.md: standing must be true or false/);
    expect(() => parsePersona("---\nname: a b\n---\nb", "/p/a.md")).toThrow(
      /\/p\/a\.md: id "a b" must be letters, digits/,
    );
    expect(() =>
      parsePersona("---\nname: [unclosed\n---\nb", "/p/a.md"),
    ).toThrow(/\/p\/a\.md: front matter is not YAML/);
    expect(() =>
      parsePersona("---\nname: a\nargv: aider\n---\nb", "/p/a.md"),
    ).toThrow(/\/p\/a\.md: argv must be a list of strings/);
  });
});

describe("packs", () => {
  it("a pack pointing at a Claude Code plugin reads its agents/ directory", () => {
    const dir = pack({
      "agents/code-reviewer.md": CLAUDE_CODE_AGENT,
      ".claude-plugin/plugin.json": "{}",
      "README.md": "# plugin\n",
    });
    expect(readPack(dir).map((p) => p.id)).toEqual(["code-reviewer"]);
  });

  it("two files with one id in a pack is an error naming both", () => {
    const dir = pack({
      "a.md": "---\nname: twin\n---\nx\n",
      "b.md": "---\nid: twin\n---\ny\n",
    });
    expect(() => readPack(dir)).toThrow(/a\.md and .*b\.md both define "twin"/);
  });

  it("a project's folder adds its own personas, with its origin", () => {
    const dir = pack({
      "planner.md": "---\nname: planner\ndescription: Ours.\n---\nOur plan.\n",
      "code-reviewer.md": CLAUDE_CODE_AGENT,
    });
    const all = loadPersonas(undefined, [dir]);
    expect(all.get("planner")?.prompt).toBe("Our plan.");
    expect(all.get("planner")?.source).toBe(path.join(dir, "planner.md"));
    expect(all.get("planner")?.origin).toBe("project");
    expect(all.get("code-reviewer")?.model).toBe("sonnet");
  });
});

describe("agents.persona_packs", () => {
  it("must be a list of paths, naming the key", () => {
    const cfg = (v: unknown) => ({
      environments: [],
      agents: { persona_packs: v as string[] },
    });
    expect(readAgentsConfig(cfg(["a", "b"])).personaPacks).toEqual(["a", "b"]);
    expect(readAgentsConfig({ environments: [] }).personaPacks).toEqual([]);
    expect(() => readAgentsConfig(cfg("a"))).toThrow(
      /agents\.persona_packs: must be a list of paths/,
    );
    expect(() => readAgentsConfig(cfg(["a", 3]))).toThrow(
      /agents\.persona_packs\[1\]: must be a non-empty path/,
    );
  });

  it("agents.<id>.grants is a list of workspace names, naming the key", () => {
    const cfg = (agents: unknown) => ({
      environments: [],
      agents: agents as Record<string, never>,
    });
    const org = readAgentsConfig(cfg({ planner: { grants: ["south"] } }));
    expect(org.agents).toEqual({});
    expect(org.notReadFromOrg).toEqual(["agents.planner.grants"]);
    expect(() =>
      readAgentsConfig(cfg({ planner: { grants: "south" } })),
    ).toThrow(/agents\.planner\.grants: must be a list of project names/);
    expect(() =>
      readAgentsConfig(cfg({ planner: { grants: ["../x"] } })),
    ).toThrow(/agents\.planner\.grants\[0\]: "\.\.\/x" is not a project name/);
    expect(() => readAgentsConfig(cfg({ planner: { grant: ["x"] } }))).toThrow(
      /agents\.planner\.grant: unknown key \(an agent takes grants\)/,
    );
    expect(() => readAgentsConfig(cfg({ "a b": { grants: [] } }))).toThrow(
      /agents\.a b: unknown key/,
    );
  });
});
