import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
} from "@jest/globals";
import { execFileSync } from "node:child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";

let tmp: string;
let ws: typeof import("../../../src/projects/environment-manager/workspaces.js");
let seed: typeof import("../../../src/projects/environment-manager/default-workspace.js");
let legacy: typeof import("../../../src/projects/legacy-default.js");

const file = () => path.join(tmp, "config", "local", "workspaces.yml");
const write = (data: unknown) => fs.writeFileSync(file(), yaml.stringify(data));
const services = { web: { mode: "managed", branch: "main" } };
const none = () => [];

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-nodef-"));
  fs.mkdirSync(path.join(tmp, "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(tmp, "config", "den.yml"),
    "github_org: TestOrg\norg:\n  id: acme\n  title: Acme\ndefaults:\n  workspace:\n    repos: [shop]\n",
  );
  process.env.DEN_ROOT = tmp;
  delete process.env.DEN_WORKSPACE_OVERRIDE;
  ws = await import("../../../src/projects/environment-manager/workspaces.js");
  seed =
    await import("../../../src/projects/environment-manager/default-workspace.js");
  legacy = await import("../../../src/projects/legacy-default.js");
});

afterAll(() => {
  delete process.env.DEN_ROOT;
  fs.rmSync(tmp, { recursive: true, force: true });
});

beforeEach(() => fs.rmSync(file(), { force: true }));

describe("2729: a new Den has no project", () => {
  it("starts with no projects, nothing active and no default", () => {
    const f = ws.readWorkspacesFile();
    expect(f.workspaces).toEqual({});
    expect(f.active).toEqual([]);
    expect(f.focus).toBeUndefined();
  });

  it("seeds the blueprint into a project named after the Den", () => {
    seed.seedDefaultWorkspace();
    const f = ws.readWorkspacesFile();
    expect(Object.keys(f.workspaces)).toEqual(["acme"]);
    expect(f.focus).toBe("acme");
  });

  it("declining the blueprint creates no project and is remembered", () => {
    seed.markDefaultWorkspaceDeclined();
    expect(ws.readWorkspacesFile().workspaces).toEqual({});
    expect(seed.isFreshWorkspaceSetup()).toBe(false);
    expect(seed.defaultWorkspaceNeedsSeeding()).toBe(false);
  });

  it("refuses to make or rename a project to the old name", () => {
    expect(() => ws.createWorkspace("default", { services: {} })).toThrow();
    ws.createWorkspace("work", { services: {} });
    expect(() => ws.renameWorkspace("work", "Default")).toThrow();
  });

  it("the default follows a delete, and goes when no project is left", () => {
    ws.createWorkspace("work", { services: {} });
    ws.createWorkspace("side", { services: {} });
    ws.setActiveWorkspace("work");
    ws.activateWorkspace("side");
    ws.deleteWorkspaceConfig("work");
    expect(ws.readWorkspacesFile().focus).toBe("side");
    ws.deleteWorkspaceConfig("side");
    expect(ws.readWorkspacesFile().focus).toBeUndefined();
  });
});

describe("2729: an old install's default project, once on update", () => {
  const old = (def: object) => ({
    active: ["default", "work"],
    focus: "default",
    workspaces: { default: def, work: { services: {} } },
  });

  it("removes an empty one, moves the default on, and can be undone", () => {
    write(old({ services: {} }));
    legacy.migrateLegacyDefault(none);
    let f = ws.readWorkspacesFile();
    expect(Object.keys(f.workspaces)).toEqual(["work"]);
    expect(f.focus).toBe("work");
    expect(legacy.legacyDefaultState()).toBe("removed");
    legacy.answerLegacyDefault("undo");
    f = ws.readWorkspacesFile();
    expect(Object.keys(f.workspaces).sort()).toEqual(["default", "work"]);
    legacy.migrateLegacyDefault(none);
    expect(ws.readWorkspacesFile().workspaces.default).toBeDefined();
    expect(legacy.legacyDefaultState()).toBeNull();
  });

  it.each([
    ["services", { services }],
    ["repos", { services: {}, repos: { app: {} } }],
  ])("never removes one with %s: asks, until answered", (_what, def) => {
    write(old(def));
    legacy.migrateLegacyDefault(none);
    expect(ws.readWorkspacesFile().workspaces.default).toBeDefined();
    expect(legacy.legacyDefaultState()).toBe("ask");
    expect(legacy.suggestedProjectName()).toBe("acme");
    legacy.answerLegacyDefault("keep");
    expect(legacy.legacyDefaultState()).toBeNull();
  });

  it("never removes one with agents", () => {
    write(old({ services: {} }));
    legacy.migrateLegacyDefault(() => [{ workspace: "default" }]);
    expect(legacy.legacyDefaultState()).toBe("ask");
  });

  it("renaming keeps what it holds, and the default still points at it", () => {
    write(old({ services }));
    legacy.answerLegacyDefault("rename", "Shop");
    const f = ws.readWorkspacesFile();
    expect(f.workspaces.default.name).toBe("Shop");
    expect(f.workspaces.default.services).toEqual(services);
    expect(f.focus).toBe("default");
    expect(legacy.legacyDefaultState()).toBeNull();
  });
});

describe("2729: the old name lives in one module", () => {
  it('no other source file treats "default" as a project\'s name', () => {
    let hits = "";
    try {
      hits = execFileSync("git", [
        "grep",
        "-nE",
        String.raw`workspaces\??(\.default\b|\[["']default["']\])|(\bws|name|project|workspace|wsName|focus|\bn)\s*[!=]==?\s*["']default["']|\[\{?\s*(name:\s*)?["']default["']|focus(:| =)\s*["']default["']`,
        "--",
        "src",
        ":!src/projects/legacy-default.ts",
      ]).toString();
    } catch (err) {
      if ((err as { status?: number }).status !== 1) throw err;
    }
    expect(hits.split("\n").filter(Boolean)).toEqual([]);
  });
});
