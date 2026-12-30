import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { EventEmitter } from "events";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  RUNNABLE_KINDS,
  type RunnableKind,
} from "../../../src/projects/runnable-kinds.js";
import { LIFECYCLE_EXEC_CMDS } from "../../../src/projects/lifecycle-exec.js";

const mockSpawnSync = jest.fn();
const mockSpawn = jest.fn();
jest.mock("child_process", () => ({
  ...(jest.requireActual("child_process") as object),
  spawnSync: (...a: unknown[]) => mockSpawnSync(...a),
  spawn: (...a: unknown[]) => mockSpawn(...a),
}));
const real =
  jest.requireActual<typeof import("child_process")>("child_process");

type Verb = (typeof LIFECYCLE_EXEC_CMDS)[number];
type Runner =
  typeof import("../../../src/projects/environment-manager/service-runner.js");
type Services = typeof import("../../../src/projects/services-list.js");
type StackCommand = typeof import("../../../src/projects/stack-command.js");
type Routes =
  typeof import("../../../src/projects/readonly-routes.js").defaultReadonlyRouteDeps;
type Tools = typeof import("../../../src/mcp/tools.js");
type Config = typeof import("../../../src/shared/den-config.js");

interface Target {
  address: string;
  repo: string;
  service: string;
  workspace: string;
  row: boolean;
  compose?: { service?: string };
}

const TARGETS: Record<RunnableKind, Target[]> = {
  service: [
    {
      address: "api",
      repo: "api",
      service: "api",
      workspace: "side",
      row: true,
    },
  ],
  stack: [
    {
      address: "shop",
      repo: "shop",
      service: "web",
      workspace: "default",
      row: true,
      compose: {},
    },
    {
      address: "infra",
      repo: "infra",
      service: "infra",
      workspace: "default",
      row: true,
      compose: {},
    },
  ],
  stack_service: [
    {
      address: "shop/worker",
      repo: "shop",
      service: "worker",
      workspace: "default",
      row: true,
      compose: { service: "worker" },
    },
    {
      address: "shop/db",
      repo: "shop",
      service: "db",
      workspace: "default",
      row: false,
      compose: { service: "db" },
    },
    {
      address: "infra/cache",
      repo: "infra",
      service: "cache",
      workspace: "default",
      row: false,
      compose: { service: "cache" },
    },
  ],
};

const CASES = RUNNABLE_KINDS.flatMap((kind) =>
  TARGETS[kind].flatMap((t) =>
    LIFECYCLE_EXEC_CMDS.map((verb) => ({
      kind,
      verb,
      address: t.address,
      t,
    })),
  ),
);

let runner: Runner;
let services: Services;
let stackCommand: StackCommand;
let routes: Routes;
let tools: Tools;
let config: Config;
let tmp = "";
let root = "";
const saved = { ...process.env };
let spawned: string[] = [];
let docker: string[][] = [];

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const compose = (...names: string[]) =>
  `services:\n${names.map((n) => `  ${n}:\n    image: x\n`).join("")}`;

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-doors-"));
  root = path.join(tmp, "dist");
  const repos = path.join(tmp, "repos");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(root, "config", "den.yml"),
    "repos_root: ../repos\nedge:\n  org: acme\n  domain: acme.test\n  publish: false\nstacks:\n  infra:\n    repo: infra-repo\n  ghost:\n    repo: ghost-repo\n",
  );
  write(
    path.join(root, "config", "local", "service-catalog.yml"),
    "shop:\n  gh: x/shop\napi:\n  gh: x/api\n",
  );
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    [
      "active: [default, side]",
      "focus: default",
      "workspaces:",
      "  default:",
      "    services:",
      "      shop:",
      "        mode: dev-managed",
      `        path: ${path.join(repos, "shop")}`,
      "  side:",
      "    services:",
      "      api:",
      "        mode: dev-managed",
      `        path: ${path.join(repos, "api")}`,
      "",
    ].join("\n"),
  );
  write(
    path.join(repos, "shop", ".den.yml"),
    "name: shop\nentrypoint: web\ncompose:\n  name: shop\nservices:\n  web: {}\n  worker: {}\n",
  );
  write(
    path.join(repos, "shop", "docker-compose.yml"),
    compose("web", "worker", "db"),
  );
  write(
    path.join(repos, "api", ".den.yml"),
    "name: api\nservices:\n  api:\n    commands:\n      local:\n        up: run-up\n        down: run-down\n",
  );
  write(path.join(repos, "infra-repo", "docker-compose.yml"), compose("cache"));
  process.env.DEN_ROOT = root;
  process.env.DEN_STATE_DIR = path.join(tmp, "state");
  process.env.XDG_DATA_HOME = path.join(tmp, "data");
  delete process.env.DEN_INVOKE_CWD;
  runner =
    await import("../../../src/projects/environment-manager/service-runner.js");
  services = await import("../../../src/projects/services-list.js");
  stackCommand = await import("../../../src/projects/stack-command.js");
  routes = (await import("../../../src/projects/readonly-routes.js"))
    .defaultReadonlyRouteDeps;
  tools = await import("../../../src/mcp/tools.js");
  config = await import("../../../src/shared/den-config.js");
}, 60_000);

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  process.env = { ...saved };
});

function fakeDocker(_cmd: unknown, a: unknown) {
  const args = (a ?? []) as string[];
  docker.push(args);
  const ok = (stdout = "") => ({ status: 0, stdout, stderr: "" });
  if (args[0] === "compose" && args.includes("config"))
    return ok(JSON.stringify({ name: "p", services: {} }));
  return ok();
}

function fakeSpawn(command: unknown) {
  spawned.push(String(command));
  const proc = Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    pid: undefined,
    unref: () => undefined,
    kill: () => true,
  });
  setImmediate(() => proc.emit("close", 0, null));
  return proc;
}

beforeEach(() => {
  spawned = [];
  docker = [];
  mockSpawnSync.mockImplementation(fakeDocker as never);
  mockSpawn.mockImplementation(fakeSpawn as never);
  jest.spyOn(console, "log").mockImplementation(() => undefined);
});

async function execute(
  address: string,
  verb: Verb,
  workspace: string,
): Promise<number> {
  return new Promise((resolve) => {
    runner.runServiceCommand({
      address,
      command: verb,
      workspace,
      runtime: "daemon",
      env: {},
      onLine: () => undefined,
      onClose: (code) => resolve(code),
    });
  });
}

async function reached(t: Target, verb: Verb): Promise<void> {
  if (!t.compose) {
    expect(spawned.join("\n")).toContain(
      verb === "down" ? "run-down" : "run-up",
    );
    return;
  }
  const line = spawned.find((c) => c.includes(" stack "));
  expect(line).toBeDefined();
  const argv = line!
    .slice(line!.indexOf(" stack ") + " stack ".length)
    .split(" ")
    .map((s) => s.replace(/^"|"$/g, ""));
  const flag = argv.indexOf("-w");
  if (flag >= 0) argv.splice(flag, 2);
  await stackCommand.cmdStack(argv);
  const op =
    verb === "up"
      ? "up"
      : verb === "restart"
        ? t.compose.service
          ? "restart"
          : "up"
        : t.compose.service
          ? "stop"
          : "down";
  const call = docker.find(
    (a) =>
      a[0] === "compose" &&
      a.includes(op) &&
      !a.some((x) => x.includes(`${path.sep}edge${path.sep}compose.yml`)),
  );
  expect(call).toBeDefined();
  if (t.compose.service) expect(call).toContain(t.compose.service);
}

jest.setTimeout(60_000);

describe("every runnable kind starts, stops and restarts through the CLI, the pages and the agent tools", () => {
  it.each(CASES)("CLI: $verb $kind $address", async ({ verb, t }) => {
    const resolved = runner.resolveService(t.address, t.workspace);
    expect(resolved).not.toBeNull();
    expect(
      runner.previewServiceCommand(t.address, verb, t.workspace).kind,
    ).toBe("run");
    expect(await execute(t.address, verb, t.workspace)).toBe(0);
    await reached(t, verb);
  });

  function cli(args: string[]) {
    const cwd = fs.mkdtempSync(path.join(tmp, "elsewhere-"));
    return real.spawnSync(path.resolve(__dirname, "../../../bin/den"), args, {
      cwd,
      encoding: "utf-8",
      env: process.env,
      timeout: 60_000,
    });
  }

  it.each(LIFECYCLE_EXEC_CMDS)(
    "CLI from any folder: %s takes a project and several services in one call",
    (verb) => {
      for (const names of [
        ["shop/worker", "shop/db", "infra"],
        ["shop", "infra/cache", "infra"],
      ]) {
        const r = cli([verb, "default", ...names, "--dry-run"]);
        expect(r.status).toBe(0);
        for (const a of names) expect(r.stdout).toContain(a);
      }
    },
    60_000,
  );

  it.each(LIFECYCLE_EXEC_CMDS)(
    "CLI from any folder: %s reaches another project by naming it first",
    (verb) => {
      const r = cli([verb, "side", "api", "--dry-run"]);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("api");
    },
    60_000,
  );

  it.each(CASES.filter((c) => c.t.row))(
    "pages: $verb $kind $address",
    async ({ verb, t }) => {
      const rows = await services.buildServicesList("local", t.workspace);
      const row = rows.find(
        (r) => r.repo === t.repo && r.service === t.service,
      );
      expect(row?.commands).toContain(verb);
      const address =
        runner.resolveService(`${row!.repo}/${row!.service}`, t.workspace)
          ?.address ?? runner.resolveService(row!.repo, t.workspace)!.address;
      expect(await execute(address, verb, t.workspace)).toBe(0);
      await reached(t, verb);
    },
  );

  it("pages: a stack whose repo is not cloned offers no verbs", async () => {
    const rows = await services.buildServicesList("local", null);
    const row = rows.find((r) => r.repo === "ghost");
    expect(row?.cloned).toBe(false);
    expect(row?.commands).toEqual([]);
  });

  function mcpApi() {
    return {
      baseUrl: "http://localhost:7777",
      async get(p: string, q?: Record<string, unknown>) {
        const ws = (q?.workspace as string | undefined) ?? null;
        if (p === "/api/services")
          return services.buildServicesList("local", ws);
        if (p === "/api/stacks")
          return routes.stacks({ workspace: ws, health: q?.health !== "0" });
        return {};
      },
      async stream(p: string, q: Record<string, unknown>) {
        expect(p).toBe("/api/service/exec");
        const ws = (q.workspace as string | undefined) ?? "default";
        const resolved =
          runner.resolveService(`${q.repo}/${q.service}`, ws) ??
          runner.resolveService(String(q.repo), ws);
        const code = resolved
          ? await execute(resolved.address, q.cmd as Verb, ws)
          : 1;
        return {
          events: [{ type: "done", exitCode: code }],
          lines: [],
          ended: "done" as const,
          exitCode: code,
        };
      },
    };
  }

  const callerArgs = (t: Target) => ({
    repo: t.repo,
    service: t.service,
    workspace: t.workspace,
  });

  it.each(CASES)(
    "agent tools (the server agent, no mcp.actions set): $verb $kind $address",
    async ({ verb, t }) => {
      const cfg = config.readMcpConfig(
        { environments: ["local"] } as never,
        {},
      );
      const r = await tools.callTool(`service_${verb}`, callerArgs(t), {
        api: mcpApi() as never,
        cfg,
        cli: "den",
      });
      expect(r.isError).toBe(false);
      await reached(t, verb);
    },
  );
});
