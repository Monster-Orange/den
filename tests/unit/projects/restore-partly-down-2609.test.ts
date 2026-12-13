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

const mockSpawnSync = jest.fn();
const mockExecFile = jest.fn();
jest.mock("child_process", () => ({
  ...(jest.requireActual("child_process") as object),
  spawnSync: (...a: unknown[]) => mockSpawnSync(...a),
  execFile: (...a: unknown[]) => mockExecFile(...a),
}));

type Runner =
  typeof import("../../../src/projects/environment-manager/service-runner.js");
type Restore =
  typeof import("../../../src/projects/environment-manager/restore-on-boot.js");
type Targets = typeof import("../../../src/projects/stacks/targets.js");
type Health =
  typeof import("../../../src/projects/environment-manager/health.js");

let runner: Runner;
let restore: Restore;
let targets: Targets;
let health: Health;
let tmp = "";
const saved = { ...process.env };
let up: string[] = [];

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

let project = "";
const rows = () => up.map((s) => `${s}\trunning\tUp 2 seconds`).join("\n");

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-2609-"));
  const root = path.join(tmp, "dist");
  const repo = path.join(tmp, "repos", "shop");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(root, "config", "den.yml"),
    "repos_root: ../repos\nedge:\n  org: acme\n  domain: acme.test\n  publish: false\n",
  );
  write(
    path.join(root, "config", "local", "service-catalog.yml"),
    "shop:\n  gh: x/shop\n",
  );
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    [
      "active: [default]",
      "focus: default",
      "workspaces:",
      "  default:",
      "    services:",
      "      shop:",
      "        mode: dev-managed",
      `        path: ${repo}`,
      "",
    ].join("\n"),
  );
  write(
    path.join(repo, ".den.yml"),
    "name: shop\nentrypoint: cache\ncompose:\n  name: shop\nservices:\n  worker: {}\n  cache: {}\n",
  );
  write(
    path.join(repo, "docker-compose.yml"),
    "services:\n  worker:\n    image: x\n  cache:\n    image: x\n  tools:\n    image: x\n    profiles: [debug]\n  spare:\n    image: x\n    deploy:\n      replicas: 0\n",
  );
  process.env.DEN_ROOT = root;
  process.env.DEN_STATE_DIR = path.join(tmp, "state");
  process.env.XDG_DATA_HOME = path.join(tmp, "data");
  delete process.env.DEN_INVOKE_CWD;
  runner =
    await import("../../../src/projects/environment-manager/service-runner.js");
  health = await import("../../../src/projects/environment-manager/health.js");
  targets = await import("../../../src/projects/stacks/targets.js");
  restore =
    await import("../../../src/projects/environment-manager/restore-on-boot.js");
  const compose =
    await import("../../../src/projects/stacks/compose-health.js");
  project = compose.composeHealthTarget(
    { name: "shop", compose: { name: "shop" }, services: {} },
    "shop",
    "shop",
    "default",
  )!.project;
}, 60_000);

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  process.env = { ...saved };
});

beforeEach(() => {
  up = [];
  mockSpawnSync.mockImplementation(((_c: unknown, a: unknown) => {
    const args = (a ?? []) as string[];
    const one = args
      .find((x) => x.startsWith("label=com.docker.compose.service="))
      ?.split("=")[2];
    const out =
      args[0] === "ps"
        ? up
            .filter((s) => !one || s === one)
            .map((s) => `${s}\trunning\tUp 2 seconds`)
            .join("\n")
        : "";
    return { status: 0, stdout: out, stderr: "" };
  }) as never);
  mockExecFile.mockImplementation(((...a: unknown[]) => {
    const done = a[a.length - 1] as (e: null, o: string, s: string) => void;
    const listing = rows()
      .split("\n")
      .filter(Boolean)
      .map((r) => `${project}\t${r}\t${project}-x-1`)
      .join("\n");
    setImmediate(() => done(null, listing, ""));
    return new EventEmitter();
  }) as never);
});

async function restart(): Promise<string[][]> {
  const execs: string[][] = [];
  await restore.restoreServicesOnBoot(new Map([["default", ["shop/cache"]]]), {
    enabled: true,
    isActive: () => true,
    forget: () => undefined,
    exec: async (_ws, addrs) => {
      execs.push([...addrs]);
      return 0;
    },
    mayBeUp: restore.mayStillBeUp(
      [runner.resolveService("shop/cache", "default")!].map((s) => ({
        address: "shop/cache",
        repoName: s.repoName,
        subsystem: s.subsystem,
        repoPath: s.repoPath,
        logPath: "/nowhere",
        startedAt: new Date(),
        workspaces: ["default"],
      })),
      {
        bootedAt: 0,
        running: null,
        hidden: (d) => targets.hidesServices(d, targets.stacksOf("default")),
      },
    ),
    health: async (ws, address) => {
      const h = (
        await health.checkServiceHealth(
          runner.resolveService(address, ws)!,
          "local",
        )
      ).health;
      return h === "ok" || h === "error" ? h : null;
    },
    log: () => undefined,
  });
  return execs;
}

describe("issue 2609: a restart and a stack that is only partly up", () => {
  it("one service runs and the main one is down: up runs", async () => {
    up = ["worker"];
    expect(await restart()).toEqual([["shop/cache"]]);
  });

  it("every service that `up` starts is running: left alone", async () => {
    up = ["worker", "cache"];
    expect(await restart()).toEqual([]);
  });

  it("a stack that uses `include:` gets up, whatever its check says", async () => {
    const dir = runner.resolveService("shop/cache", "default")!.repoPath;
    const file = path.join(dir, "docker-compose.yml");
    const was = fs.readFileSync(file, "utf-8");
    write(path.join(dir, "more.yml"), "services:\n  extra:\n    image: x\n");
    fs.writeFileSync(file, `include:\n  - more.yml\n${was}`);
    try {
      up = ["worker", "cache"];
      expect(await restart()).toEqual([["shop/cache"]]);
    } finally {
      fs.writeFileSync(file, was);
    }
  });
});
