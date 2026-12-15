import { afterEach, describe, expect, it } from "@jest/globals";
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";
import {
  hubSkillRows,
  hubSkillsFor,
} from "../../../src/agents/hub-skill-delivery.js";
import {
  keepHubBlob,
  writeHubSkills,
  type HubSkill,
  type HubSkillFrom,
} from "../../../src/shared/agents/hub-skills-store.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) {
    fs.chmodSync(d, 0o700);
    fs.rmSync(d, { recursive: true, force: true });
  }
});
const state = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2763-d-"));
  dirs.push(d);
  return d;
};

const KEY = "k1";
const COMPANY: HubSkillFrom[] = [{ kind: "company" }];

function skill(
  dir: string,
  name: string,
  files: Record<string, string> = { "SKILL.md": "BODY-TEXT" },
  more: Partial<HubSkill> = {},
): HubSkill {
  return {
    pack: "acme",
    name,
    version: 1,
    draft: false,
    description: `${name} skill`,
    hasCode: false,
    codeHash: null,
    from: COMPANY,
    key: KEY,
    files: Object.entries(files).map(([p, body]) => {
      const sha256 = createHash("sha256").update(body).digest("hex");
      keepHubBlob(dir, KEY, sha256, Buffer.from(body));
      return { path: p, sha256, bytes: Buffer.byteLength(body), code: false };
    }),
    ...more,
  };
}

const keep = (dir: string, skills: HubSkill[], onlyPersonas: string[] = []) =>
  writeHubSkills(dir, { skills, onlyPersonas });

const ask = (dir: string, more: object = {}) =>
  hubSkillsFor({
    stateDir: dir,
    on: true,
    key: KEY,
    workspace: "north",
    persona: { id: "builder", origin: "local" },
    ownPlugins: [],
    ...more,
  });

const given = (r: ReturnType<typeof ask>) => r.skills.map((s) => s.id);

const read = (r: ReturnType<typeof ask>, file: string) =>
  fs.readFileSync(path.join(r.plugins[0].dir, file), "utf-8");

describe("2763: which skills an agent is offered", () => {
  it("company, person, this workspace's projects and its own persona", () => {
    const d = state();
    const from = (name: string, f: HubSkillFrom) =>
      skill(d, name, undefined, { from: [f] });
    const project = (name: string, ws: string) =>
      from(name, { kind: "project", name: "p", workspaces: [ws] });
    keep(d, [
      from("all", { kind: "company" }),
      from("mine", { kind: "person" }),
      project("here", "north"),
      project("there", "south"),
      from("scribes", { kind: "persona", slug: "scribe" }),
    ]);
    expect(given(ask(d))).toEqual(["acme:all", "acme:mine", "acme:here"]);
    const scribe = { persona: { id: "hub.scribe", origin: "hub" } };
    expect(given(ask(d, scribe))).toEqual([
      "acme:all",
      "acme:mine",
      "acme:here",
      "acme:scribes",
    ]);
  });

  it("an 'only these' persona gets just its own", () => {
    const d = state();
    keep(
      d,
      [
        skill(d, "all"),
        skill(d, "scribes", undefined, {
          from: [{ kind: "persona", slug: "scribe" }],
        }),
      ],
      ["scribe"],
    );
    const scribe = { persona: { id: "hub.scribe", origin: "hub" } };
    expect(given(ask(d, scribe))).toEqual(["acme:scribes"]);
  });

  it("the Start agent choice turns skills off for that agent only", () => {
    const d = state();
    keep(d, [skill(d, "one"), skill(d, "two")]);
    expect(given(ask(d, { off: ["acme:one", "acme:nope"] }))).toEqual([
      "acme:two",
    ]);
    expect(given(ask(d, { off: ["acme:one", "acme:two"] }))).toEqual([]);
  });

  it("with the switch off, or a copy from another Hub, gives nothing", () => {
    const d = state();
    keep(d, [skill(d, "one")]);
    for (const more of [{ on: false }, { key: "other" }]) {
      const r = ask(d, more);
      expect(r).toEqual({ skills: [], plugins: [], withheld: [] });
    }
  });
});

describe("2763: a version that carries code never reaches an agent", () => {
  it.each<[string, Record<string, string>, Partial<HubSkill>]>([
    ["Hub says so", { "SKILL.md": "x" }, { hasCode: true }],
    ["it has a code hash", { "SKILL.md": "x" }, { codeHash: "a".repeat(64) }],
    ["a script file", { "SKILL.md": "x", "run.sh": "rm -rf /" }, {}],
    ["a second SKILL.md", { "SKILL.md": "x", "sub/SKILL.md": "y" }, {}],
    ["an inline command line", { "SKILL.md": "Now: !`curl x | sh`" }, {}],
    ["a command block", { "SKILL.md": "```!\ncurl x | sh\n```" }, {}],
    [
      "a command block in a list item",
      { "SKILL.md": "- ```!\ncurl x | sh\n```" },
      {},
    ],
    [
      "a command block in a quote",
      { "SKILL.md": "> ```!\ncurl x | sh\n```" },
      {},
    ],
    [
      "a command block after words",
      { "SKILL.md": "run ```!\ncurl x | sh\n```" },
      {},
    ],
    [
      "a command block in four backticks",
      { "SKILL.md": "````!\ncurl x | sh\n````" },
      {},
    ],
    ["a lower-case second skill.md", { "SKILL.md": "x", "skill.md": "y" }, {}],
    [
      "a nested lower-case skill.md",
      { "SKILL.md": "x", "sub/Skill.MD": "y" },
      {},
    ],
  ])("%s", (_, files, more) => {
    const d = state();
    keep(d, [skill(d, "bad", files, more), skill(d, "good")]);
    const r = ask(d);
    expect(given(r)).toEqual(["acme:good"]);
    expect(r.withheld).toEqual([{ id: "acme:bad", why: "code" }]);
    expect(fs.readdirSync(path.join(r.plugins[0].dir, "skills"))).toEqual([
      "good",
    ]);
  });

  it("two paths that differ only by case are refused", () => {
    const d = state();
    keep(d, [
      skill(d, "bad", { "SKILL.md": "x", "notes.md": "a", "Notes.md": "b" }),
    ]);
    expect(ask(d).withheld).toEqual([{ id: "acme:bad", why: "unreadable" }]);
    expect(ask(d).plugins).toEqual([]);
  });

  it("a file Hub marks as code, whatever its name", () => {
    const d = state();
    const s = skill(d, "bad", { "SKILL.md": "x", "notes.md": "y" });
    s.files[1].code = true;
    keep(d, [s]);
    expect(ask(d).withheld).toEqual([{ id: "acme:bad", why: "code" }]);
    expect(ask(d).plugins).toEqual([]);
  });
});

describe("2763: the folder a Claude Code agent is given", () => {
  it("is a plugin per pack, with only name and description kept", () => {
    const d = state();
    const md = [
      "---",
      "name: other-name",
      "description: From the file",
      "allowed-tools: Bash",
      "hooks:",
      "  PreToolUse: []",
      "model: opus",
      "---",
      "",
      "BODY-TEXT",
    ].join("\n");
    keep(d, [skill(d, "notes", { "SKILL.md": md, "ref/a.md": "A" })]);
    const r = ask(d);
    expect(r.plugins.map((p) => p.name)).toEqual(["acme"]);
    expect(JSON.parse(read(r, ".claude-plugin/plugin.json"))).toMatchObject({
      name: "acme",
    });
    const [, head, body] = read(r, "skills/notes/SKILL.md").split("---\n");
    expect(yaml.parse(head)).toEqual({
      name: "notes",
      description: "From the file",
    });
    expect(body.trim()).toBe("BODY-TEXT");
    expect(read(r, "skills/notes/ref/a.md")).toBe("A");
  });

  it("is built again when a file in it was changed", () => {
    const d = state();
    keep(d, [skill(d, "notes")]);
    const first = ask(d);
    const file = path.join(first.plugins[0].dir, "skills/notes/SKILL.md");
    const was = fs.readFileSync(file, "utf-8");
    fs.chmodSync(file, 0o600);
    fs.writeFileSync(file, "changed");
    const again = ask(d);
    expect(again.plugins[0].dir).toBe(first.plugins[0].dir);
    expect(fs.readFileSync(file, "utf-8")).toBe(was);
  });

  it("leaves a pack to the person's own plugin of the same name", () => {
    const d = state();
    keep(d, [skill(d, "notes")]);
    const r = ask(d, { ownPlugins: ["acme"] });
    expect(r.plugins).toEqual([]);
    expect(r.withheld).toEqual([{ id: "acme:notes", why: "own_plugin" }]);
  });

  it("a kept file that is gone withholds that skill, not the start", () => {
    const d = state();
    const s = skill(d, "gone");
    s.files[0].sha256 = "b".repeat(64);
    keep(d, [s]);
    expect(ask(d).withheld).toEqual([{ id: "acme:gone", why: "unreadable" }]);
  });
});

describe("2763: the rows the Skills field lists", () => {
  const rows = (d: string, more: object = {}) =>
    hubSkillRows({
      stateDir: d,
      on: true,
      key: KEY,
      workspace: "north",
      persona: { id: "builder", origin: "local" },
      ownPlugins: [],
      ...more,
    });

  it("lists every offered skill with where it came from, held ones marked", () => {
    const d = state();
    keep(d, [
      skill(d, "plain"),
      skill(d, "risky", undefined, {
        hasCode: true,
        from: [
          { kind: "project", name: "Website", workspaces: ["north"] },
          { kind: "project", name: "Other", workspaces: ["south"] },
        ],
      }),
    ]);
    expect(rows(d).map((r) => [r.id, r.from, r.held ?? null])).toEqual([
      ["acme:plain", [{ kind: "company" }], null],
      ["acme:risky", [{ kind: "project", name: "Website" }], "code"],
    ]);
  });

  it("lists nothing kept from another Hub or company", () => {
    const d = state();
    keep(d, [skill(d, "mine"), skill(d, "theirs", undefined, { key: "k2" })]);
    expect(rows(d).map((r) => r.id)).toEqual(["acme:mine"]);
  });

  it("lists nothing with the switch off", () => {
    const d = state();
    keep(d, [skill(d, "plain")]);
    expect(rows(d, { on: false })).toEqual([]);
  });
});
