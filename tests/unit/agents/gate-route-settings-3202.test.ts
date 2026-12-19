import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import "../../../src/shared/agents/den-claude.js";
import { CAME_WITH_DEN_SOURCE } from "../../../src/shared/agents/came-with-den.js";
import { loadPersonas } from "../../../src/shared/agents/personas.js";
import { getRuntime } from "../../../src/shared/agents/runtimes.js";

const HOOK = path.resolve("src/shared/agents/guardrails/pretooluse.mjs");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "den-3202-"));
const home = path.join(root, "home");
const project = path.join(root, "work", "repo");
const cwd = path.join(project, "packages", "a");
const managed = path.join(root, "managed");
const launch = path.join(root, "launch.json");
const preferences = path.join(root, "preferences");
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
beforeEach(() => {
  for (const d of [home, path.join(root, "work"), managed, launch, preferences])
    fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(cwd, { recursive: true });
  put(launch, {});
});

function put(file: string, value: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    typeof value === "string" ? value : JSON.stringify(value),
  );
}

interface How {
  noLaunch?: boolean;
  at?: string;
}

function gated(
  command = "npx jest a.test.ts",
  env = {},
  how: How = {},
): boolean {
  const r = spawnSync(
    process.execPath,
    [
      HOOK,
      "--gate",
      "/opt/den/bin/den",
      "--gate-settings",
      path.join(root, "gate.json"),
      ...(how.noLaunch ? [] : ["--launch-settings", launch]),
      "--managed-dir",
      managed,
      "--preferences-dir",
      preferences,
    ],
    {
      timeout: 90_000,
      killSignal: "SIGKILL",
      input: JSON.stringify({
        tool_name: "Bash",
        tool_input: { command },
        cwd: how.at ?? cwd,
      }),
      encoding: "utf-8",
      env: { PATH: process.env.PATH ?? "", HOME: home, ...env },
    },
  );
  expect(r.status).toBe(0);
  return r.stdout.includes("updatedInput");
}

const places: [string, () => string][] = [
  ["user", () => path.join(home, ".claude", "settings.json")],
  ["project", () => path.join(cwd, ".claude", "settings.json")],
  ["local", () => path.join(cwd, ".claude", "settings.local.json")],
  ["parent folder", () => path.join(project, ".claude", "settings.json")],
  ["server-sent", () => path.join(home, ".claude", "remote-settings.json")],
  ["managed", () => path.join(managed, "managed-settings.json")],
  ["managed drop-in", () => path.join(managed, "managed-settings.d", "x.json")],
  ["launch", () => launch],
];

describe("issue 3202: what the gate leaves as the agent wrote it", () => {
  it("routes when no settings file says anything about it", () => {
    expect(gated()).toBe(true);
    put(path.join(home, ".claude", "settings.json"), {
      permissions: {
        allow: ["Bash(npx jest *)"],
        deny: ["Bash(npm publish *)", "Read(./.env)"],
        ask: ["Bash(git push *)"],
      },
    });
    expect(gated()).toBe(true);
  });

  it.each(places.flatMap(([n, f]) => ["deny", "ask"].map((k) => [n, k, f])))(
    "a %s settings file with a %s rule for it",
    (_name, key, file) => {
      put((file as () => string)(), {
        permissions: { [key as string]: ["Bash(npx jest *)"] },
      });
      expect(gated()).toBe(false);
    },
  );

  it.each([
    "Bash",
    "Bash(*)",
    "Bash(npx *)",
    "Bash(npx jest:*)",
    "Bash(npx jest a.test.ts)",
    "Bash(* a.test.ts)",
    "Bash(npx*test.ts)",
  ])("the rule %s", (rule) => {
    put(launch, { permissions: { deny: [rule] } });
    expect(gated()).toBe(false);
  });

  it("a rule for the unquoted or unredirected command", () => {
    put(launch, { permissions: { deny: ["Bash(npx jest a.test.ts)"] } });
    expect(gated("npx jest 'a.test.ts'")).toBe(false);
    expect(gated("npx jest a.test.ts > out.log 2>&1")).toBe(false);
  });

  it.each([
    ["not JSON", "{ nope"],
    ["permissions of the wrong shape", { permissions: "no" }],
    ["a list that is not a list", { permissions: { deny: "Bash(x)" } }],
    ["an entry that is not text", { permissions: { ask: [7] } }],
    ["an unclosed rule", { permissions: { deny: ["Bash(npm"] } }],
  ])("a settings file Den cannot read: %s", (_name, value) => {
    put(path.join(cwd, ".claude", "settings.json"), value);
    expect(gated()).toBe(false);
  });

  it("a launch settings file that is missing", () => {
    fs.rmSync(launch);
    expect(gated()).toBe(false);
  });

  it("settings in CLAUDE_CONFIG_DIR and in the project Claude Code names", () => {
    const rule = { permissions: { deny: ["Bash(npx jest *)"] } };
    const conf = path.join(root, "work", "conf");
    put(path.join(conf, "settings.json"), rule);
    expect(gated(undefined, { CLAUDE_CONFIG_DIR: conf })).toBe(false);
    const other = path.join(root, "work", "other");
    put(path.join(other, ".claude", "settings.json"), rule);
    expect(gated(undefined, { CLAUDE_PROJECT_DIR: other })).toBe(false);
  });

  it("local settings of the main checkout, from one of its worktrees", () => {
    const main = path.join(root, "work", "main");
    put(path.join(project, ".git"), `gitdir: ${main}/.git/worktrees/repo\n`);
    put(path.join(main, ".claude", "settings.local.json"), {
      permissions: { ask: ["Bash(npx jest *)"] },
    });
    expect(gated()).toBe(false);
  });

  it("a hook started with no launch settings leaves the command alone", () => {
    expect(gated(undefined, {}, { noLaunch: true })).toBe(false);
  });

  it.each(["managed-settings.json", "managed-settings.d/x.json", "remote"])(
    "a policy program named in %s leaves every command alone",
    (name) => {
      const file =
        name === "remote"
          ? path.join(home, ".claude", "remote-settings.json")
          : path.join(managed, name);
      put(file, { policyHelper: { path: "/usr/local/bin/policy" } });
      expect(gated()).toBe(false);
    },
  );

  it.each([
    ["kept", "Bash(npx jest a\\*)", "npx jest a\\b.test.ts"],
    ["dropped", "Bash(npx jest a\\ b)", "npx jest a b"],
    ["a starred", "Bash(npx \\*)", "npx jest a.test.ts"],
  ])("a rule with a backslash, read with it %s", (_name, rule, command) => {
    put(launch, { permissions: { deny: [rule] } });
    expect(gated(command)).toBe(false);
  });

  it("the launch file Den builds for a folder with a space still routes", () => {
    const spaced = path.join(root, "work", "My Projects", "repo");
    const files = path.join(spaced, "files");
    fs.mkdirSync(files, { recursive: true });
    const persona = loadPersonas([], CAME_WITH_DEN_SOURCE).get("planner")!;
    const out = getRuntime("den-claude")!.launch({
      persona,
      workspace: { name: "north", dir: spaced },
      agentId: persona.id,
      worktree: spaced,
      mcp: { name: "acme", command: ["/x/a", "mcp"], env: {}, scope: "north" },
      filesDir: files,
      stateDir: path.join(spaced, "state"),
      env: {},
      bin: "/nowhere/claude",
    });
    const built = out.files![path.join(files, "settings.json")]!;
    expect(built).toContain("My\\\\ Projects");
    put(launch, built);
    expect(gated()).toBe(true);
  });

  it.each([
    ["a submodule's worktree", ".git/modules/x/worktrees/repo"],
    ["a bare layout", ".bare/worktrees/repo"],
  ])("a .git file pointing into %s", (_name, into) => {
    const main = path.join(root, "work", "main");
    put(path.join(project, ".git"), `gitdir: ${main}/${into}\n`);
    expect(gated()).toBe(false);
  });

  it("a .git that cannot be read", () => {
    fs.symlinkSync(".git", path.join(project, ".git"));
    expect(gated()).toBe(false);
  });

  it("rules in the folders a linked cwd really is in", () => {
    put(path.join(project, ".claude", "settings.json"), {
      permissions: { deny: ["Bash(npx jest *)"] },
    });
    const link = path.join(root, "work", "link");
    fs.symlinkSync(cwd, link);
    expect(gated(undefined, {}, { at: link })).toBe(false);
  });

  it("a tool name pattern with a specifier", () => {
    put(launch, { permissions: { deny: ["B*(npm publish)"] } });
    expect(gated()).toBe(false);
  });

  it.each([
    ["two spaces", "Bash(npx  jest a)", "npx  jest a"],
    ["a <> redirect", "Bash(npx jest a)", "npx jest a <> f"],
  ])("an exact rule and %s", (_name, rule, command) => {
    put(launch, { permissions: { deny: [rule] } });
    expect(gated(command)).toBe(false);
  });

  it.each([".", "someone"])(
    "a device policy in %s of the preferences folder",
    (dir) => {
      put(path.join(preferences, dir, "com.anthropic.claudecode.plist"), "x");
      expect(gated()).toBe(false);
    },
  );

  it("a rule that only matches with its backslash kept", () => {
    put(launch, { permissions: { deny: ["Bash(npx jest 'a\\.b')"] } });
    expect(gated("npx jest 'a\\.b'")).toBe(false);
  });
});
