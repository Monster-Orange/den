import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const mockSpawnSync = jest.fn();
jest.mock("child_process", () => ({
  ...(jest.requireActual("child_process") as object),
  spawnSync: (...a: unknown[]) => mockSpawnSync(...a),
}));

type StackCommand = typeof import("../../../src/projects/stack-command.js");
let stack: StackCommand;

let tmp = "";
let root = "";
let repos = "";
const saved = { ...process.env };

const up = new Map<string, string>();
let calls: string[][] = [];
let stopped = new Set<string>();
let exitStatus = 0;

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function fakeDocker(_cmd: unknown, a: unknown) {
  const args = a as string[];
  calls.push(args);
  const ok = (stdout = "") => ({ status: 0, stdout, stderr: "" });
  const p = args.indexOf("-p");
  const project = p >= 0 ? args[p + 1] : "";
  if (args[0] === "compose") {
    if (args.includes("config"))
      return ok(JSON.stringify({ name: project, services: { web: {} } }));
    if (args.includes("up") && project) {
      const override = args.find((x) => x.endsWith("override.yml")) ?? "";
      up.set(
        project,
        /"den\.stack\.owner": "([0-9a-f]+)"/.exec(
          fs.readFileSync(override, "utf-8"),
        )?.[1] ?? "",
      );
    }
    if (args.includes("exec"))
      return { status: exitStatus, stdout: "", stderr: "" };
    return ok();
  }
  if (args[0] === "ps") {
    const f = args.find((x) =>
      x.startsWith("label=com.docker.compose.project="),
    );
    const name = f?.split("=")[2] ?? "";
    if (args.includes("-q"))
      return ok(up.has(name) && !stopped.has(name) ? "c0ffee\n" : "");
    if (args.some((x) => x.includes("den.stack.owner")))
      return ok(up.has(name) ? `${name}-web-1\t${up.get(name)}\t\n` : "");
  }
  return ok();
}

async function stackCmd(argv: string[]): Promise<void> {
  const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
  const err = jest.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    await stack.cmdStack(argv);
  } finally {
    log.mockRestore();
    err.mockRestore();
  }
}

const execCalls = (): string[][] =>
  calls.filter((a) => a[0] === "compose" && a.includes("exec"));

beforeAll(async () => {
  tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-stack-exec-")),
  );
  root = path.join(tmp, "den");
  repos = path.join(tmp, "repos");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(root, "config", "den.yml"),
    [
      "environments: [local]",
      "github_org: acme",
      "edge:",
      "  org: acme",
      "  domain: acme.localhost",
      "  publish: false",
      "  tls: none",
      "defaults:",
      "  workspaces:",
      "    ws-a:",
      "      repos: [shop]",
      "",
    ].join("\n"),
  );
  write(
    path.join(root, "config", "local", "service-catalog.yml"),
    "shop:\n  gh: acme/shop\n",
  );
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    [
      "active: [ws-a]",
      "focus: ws-a",
      "workspaces:",
      "  ws-a:",
      "    services:",
      "      shop:",
      "        mode: dev-managed",
      `        path: ${path.join(repos, "shop")}`,
      "",
    ].join("\n"),
  );
  write(
    path.join(repos, "shop", ".den.yml"),
    [
      "name: shop",
      "compose:",
      "  routes: { app: web:80 }",
      "services:",
      "  shop:",
      "    health:",
      "      local: { type: http, url: 'http://127.0.0.1:9/health' }",
      "",
    ].join("\n"),
  );
  write(path.join(repos, "shop", "docker-compose.yml"), "services: {}\n");
  process.env.DEN_ROOT = root;
  process.env.DEN_HOME = path.join(tmp, "home");
  process.env.DEN_EDGE_DIR = path.join(tmp, "edge");
  process.env.DEN_DAEMONS_FILE = path.join(tmp, "daemons.json");
  process.env.DEN_WORKSPACE_OVERRIDE = "ws-a";
  delete process.env.DEN_STACK_WORKSPACE;
  stack = await import("../../../src/projects/stack-command.js");
});

afterAll(() => {
  process.env = saved;
  fs.rmSync(tmp, { recursive: true, force: true });
});

beforeEach(() => {
  up.clear();
  stopped = new Set();
  calls = [];
  exitStatus = 0;
  process.exitCode = undefined;
  mockSpawnSync.mockReset();
  mockSpawnSync.mockImplementation(fakeDocker);
  fs.rmSync(path.join(tmp, "edge"), { recursive: true, force: true });
  fs.mkdirSync(path.join(tmp, "edge", "dynamic"), { recursive: true });
});

describe("stack exec", () => {
  it("runs the command as compose exec -T with every word as given, and exits with its code", async () => {
    await stackCmd(["up", "shop"]);
    exitStatus = 7;
    const word = ["sh", "-c", "echo $HOME; $(id)", "--service", "x", "-w", "y"];
    await stackCmd(["exec", "shop", "web", "--", ...word]);
    const call = execCalls()[0];
    expect(call.slice(call.indexOf("exec"))).toEqual([
      "exec",
      "-T",
      "web",
      ...word,
    ]);
    expect(call).toContain("shop-ws-a");
    expect(process.exitCode).toBe(7);
  });

  it("is refused for a service that is not running, and for a stack that is not this Den's, and runs nothing", async () => {
    await stackCmd(["up", "shop"]);
    stopped.add("shop-ws-a");
    await expect(stackCmd(["exec", "shop", "web", "--", "ls"])).rejects.toThrow(
      /service web is not running/,
    );
    stopped.clear();
    up.set("shop-ws-a", "ffffffffffffffff");
    await expect(stackCmd(["exec", "shop", "web", "--", "ls"])).rejects.toThrow(
      /didn't start for this stack.*`stack exec` is refused/,
    );
    await expect(stackCmd(["exec", "nope", "web", "--", "ls"])).rejects.toThrow(
      /Unknown stack "nope"/,
    );
    await expect(stackCmd(["exec", "shop", "web", "--"])).rejects.toThrow(
      /non-empty/,
    );
    expect(execCalls()).toEqual([]);
  });

  it("is a person's command: an agent's environment is refused and pointed to the tool, and nothing runs", async () => {
    await stackCmd(["up", "shop"]);
    for (const env of [
      { DEN_AGENT: "lead" },
      { DEN_ACTOR_TOKEN: "x" },
      { DEN_ACTOR_TOKEN_FILE: "/tmp/none" },
    ]) {
      Object.assign(process.env, env);
      try {
        await expect(
          stackCmd(["exec", "shop", "web", "--", "ls"]),
        ).rejects.toThrow(/service_exec/);
      } finally {
        for (const k of Object.keys(env)) delete process.env[k];
      }
    }
    expect(execCalls()).toEqual([]);
  });
});
