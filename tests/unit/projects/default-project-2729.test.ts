import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterAll,
} from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { parse } from "yaml";

let tmp: string;
let ws: typeof import("../../../src/projects/environment-manager/workspaces.js");
let seed: typeof import("../../../src/projects/environment-manager/default-workspace.js");
let act: typeof import("../../../src/projects/project-activation.js");
let records: typeof import("../../../src/shared/agents/records.js");
let paths: typeof import("../../../src/shared/paths.js");
let plan: typeof import("../../../src/projects/clone-plan.js");
let stacks: typeof import("../../../src/projects/stacks/status.js");
let repos: typeof import("../../../src/projects/repo-command.js");
let runner: typeof import("../../../src/projects/environment-manager/service-runner.js");
let onboard: typeof import("../../../src/projects/onboard-reads.js");
const env = { ...process.env };

const wsPath = () => path.join(tmp, "config", "local", "workspaces.yml");
const onDisk = () =>
  parse(fs.readFileSync(wsPath(), "utf-8")) as {
    active?: string[];
    focus?: string;
    workspaces: Record<string, unknown>;
  };
const write = (
  active: string[],
  projects: Record<string, Record<string, unknown>>,
) =>
  fs.writeFileSync(
    wsPath(),
    JSON.stringify({ active, focus: active[0], workspaces: projects }),
  );
const code = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return "no_error";
};
const service = { services: { notes: { mode: "managed" } } };
const empty = { services: {} };

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2729-")));
  fs.mkdirSync(path.join(tmp, "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(tmp, "config", "den.yml"),
    "github_org: TestOrg\ndefaults:\n  workspace:\n    repos: [shop]\n",
  );
  process.env.DEN_ROOT = tmp;
  process.env.DEN_HOME = path.join(tmp, "home");
  process.env.HOME = path.join(tmp, "home");
  delete process.env.DEN_WORKSPACE_OVERRIDE;
  delete process.env.DEN_STATE_DIR;
  ws = await import("../../../src/projects/environment-manager/workspaces.js");
  seed =
    await import("../../../src/projects/environment-manager/default-workspace.js");
  act = await import("../../../src/projects/project-activation.js");
  records = await import("../../../src/shared/agents/records.js");
  paths = await import("../../../src/shared/paths.js");
  plan = await import("../../../src/projects/clone-plan.js");
  stacks = await import("../../../src/projects/stacks/status.js");
  repos = await import("../../../src/projects/repo-command.js");
  runner =
    await import("../../../src/projects/environment-manager/service-runner.js");
  onboard = await import("../../../src/projects/onboard-reads.js");
});

beforeEach(() => {
  fs.rmSync(paths.getStateDir(), { recursive: true, force: true });
});

afterAll(() => {
  process.env = env;
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("2729: the only project can go, and stays gone", () => {
  it("leaves no project, and nothing seeds default again", () => {
    write(["default"], { default: { ...service, seeded_repos: ["shop"] } });
    ws.deleteWorkspaceConfig("default");
    expect(Object.keys(ws.readWorkspacesFile().workspaces)).toEqual([]);
    expect(onDisk().workspaces).toEqual({});
    expect(ws.getFocusedWorkspaceName()).toBeNull();
    expect(seed.defaultWorkspaceNeedsSeeding()).toBe(false);
    expect(seed.topUpDefaultWorkspace()).toEqual([]);
    expect(plan.buildSetupPlan().fromBlueprint).toBe(false);
    expect(Object.keys(onDisk().workspaces)).toEqual([]);
  });

  it("a call with no project name is refused, never default", () => {
    write([], {});
    expect(code(() => act.requireProject())).toBe("project_required");
    expect(act.requireProject("shop")).toBe("shop");
  });

  it("a call with no project name uses the focused project", () => {
    write(["work"], { default: empty, work: empty });
    expect(act.requireProject()).toBe("work");
  });
});

describe("2729: an empty default steps aside for the first other project", () => {
  it("creating it deactivates an empty default, and it stays inactive", () => {
    write(["default"], { default: empty });
    expect(act.createProject("work", empty)).toEqual({
      slug: "work",
      deactivated: "default",
    });
    ws.readWorkspacesFile();
    expect(onDisk().active).toEqual(["work"]);
    expect(onDisk().focus).toBe("work");
    expect(Object.keys(onDisk().workspaces)).toContain("default");
  });

  it("activating it does the same; Undo brings default back for good", () => {
    write(["default"], { default: empty, work: service });
    expect(act.activateProject("work")).toEqual({ deactivated: "default" });
    expect(onDisk().active).toEqual(["work"]);
    expect(act.activateProject("default")).toEqual({ deactivated: null });
    expect(onDisk().active).toEqual(["work", "default"]);
    expect(act.activateProject("work")).toEqual({ deactivated: null });
    expect(act.createProject("side", empty).deactivated).toBeNull();
    expect(onDisk().active).toEqual(["work", "default"]);
  });

  it("a default with services stays active", () => {
    write(["default"], { default: service });
    expect(act.createProject("work", empty).deactivated).toBeNull();
    expect(onDisk().active).toEqual(["default"]);
  });

  it("a default with an agent stays active", () => {
    write(["default"], { default: empty });
    records.writeRecord(paths.getStateDir(), {
      id: "keeper",
      persona: "planner",
      workspace: "default",
      createdAt: "2026-11-06T10:00:00.000Z",
      session: {},
    } as never);
    expect(act.createProject("work", empty).deactivated).toBeNull();
    expect(onDisk().active).toEqual(["default"]);
  });
});

describe("2729: Den never re-activates default by itself", () => {
  it("deleting the last other project leaves default inactive", () => {
    write(["work"], { default: empty, work: service });
    ws.deleteWorkspaceConfig("work");
    ws.readWorkspacesFile();
    ws.readWorkspacesFile();
    expect(onDisk().active).toEqual([]);
    expect(ws.getFocusedWorkspaceName()).toBeNull();
    expect(Object.keys(onDisk().workspaces)).toEqual(["default"]);
  });

  it("turning off the only active project leaves none, not default", () => {
    write(["work"], { default: empty, work: service });
    ws.deactivateWorkspace("work");
    ws.readWorkspacesFile();
    expect(onDisk().active).toEqual([]);
    expect(ws.getFocusedWorkspaceName()).toBeNull();
  });

  it("another project takes over before default", () => {
    write(["work"], { default: empty, work: service, side: empty });
    ws.deactivateWorkspace("work");
    expect(onDisk().active).toEqual(["side"]);
  });
});

describe("2729: no project named never means default", () => {
  it("stacks use the focused project, or none", () => {
    write(["work"], { default: empty, work: empty });
    expect(stacks.resolveStackWorkspaces().denWorkspace).toBe("work");
    write([], {});
    expect(stacks.resolveStackWorkspaces()).toMatchObject({
      denWorkspace: "",
      stackWorkspace: "main",
    });
  });

  it("repo add with no projects asks for a name and makes nothing", () => {
    write([], {});
    const repo = path.join(tmp, "code", "shop");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    const r = repos.repoAdd(
      { spec: repo, sidecar: false, json: true, dryRun: true, noRun: true },
      () => ({ valid: true, errors: [] }),
      repo,
    );
    expect([r.ok, r.code]).toEqual([false, "project_required"]);
    expect(onDisk().workspaces).toEqual({});
  });

  it("running a service with no project is refused", () => {
    write([], {});
    expect(
      code(() => runner.runServiceCommand({
      address: "shop",
      command: "up",
      onLine: () => {},
      onClose: () => {},
    })),
    ).toBe("project_required");
  });

  it("a folder with no usable name is not called default", () => {
    expect(onboard.workspaceNameFrom("___")).toBe("project");
  });
});
