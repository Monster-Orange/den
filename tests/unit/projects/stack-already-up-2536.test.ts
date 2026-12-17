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
const mockSpawn = jest.fn();
const mockExecFile = jest.fn();
jest.mock("child_process", () => ({
  ...(jest.requireActual("child_process") as object),
  spawnSync: (...a: unknown[]) => mockSpawnSync(...a),
  spawn: (...a: unknown[]) => mockSpawn(...a),
  execFile: (...a: unknown[]) => mockExecFile(...a),
}));

type Runner =
  typeof import("../../../src/projects/environment-manager/service-runner.js");
type Health =
  typeof import("../../../src/projects/environment-manager/health.js");
type Status = typeof import("../../../src/projects/stacks/status.js");
type Runtime = typeof import("../../../src/projects/stacks/runtime.js");
type Exec = typeof import("../../../src/projects/lifecycle-exec.js");

let runner: Runner;
let health: Health;
let status: Status;
let runtime: Runtime;
let exec: Exec;
let tmp = "";
const saved = { ...process.env };
let spawned: string[] = [];
let up: string[] = [];

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

let project = "";
const rows = () => up.map((s) => `${s}\trunning\tUp 2 seconds`).join("\n");

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-2536-"));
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
  status = await import("../../../src/projects/stacks/status.js");
  runtime = await import("../../../src/projects/stacks/runtime.js");
  exec = await import("../../../src/projects/lifecycle-exec.js");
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
  spawned = [];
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
  mockSpawn.mockImplementation(((command: unknown) => {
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
  }) as never);
});

const cli = (service?: string) => {
  const ctx = status.loadStackContext("default");
  return runtime.stackHealth(ctx, ctx.stacks.shop!, service).ok;
};
const resolved = (name: string) =>
  runner.resolveService(`shop/${name}`, "default")!;
const page = async (name: string) =>
  (await health.checkServiceHealth(resolved(name), "local")).health;

describe("issue 2536: a declared service with no container is not up", () => {
  it("the entrypoint and the whole stack are down while a sibling alone runs", async () => {
    up = ["worker"];
    expect([cli(), cli("cache"), cli("worker")]).toEqual([false, false, true]);
    expect(await page("cache")).not.toBe("ok");
    expect(await page("worker")).toBe("ok");
  });

  it("is up once every service that `up` starts has a container", async () => {
    up = ["worker", "cache"];
    expect(cli()).toBe(true);
    expect(await page("cache")).toBe("ok");
  });

  it("starting the entrypoint then runs, instead of answering already up", async () => {
    up = ["worker"];
    const r = await exec.collectLifecycleExec(
      {
        resolved: resolved("cache"),
        cmd: "up",
        workspace: "default",
        env: {},
      },
      {
        health: (s) => health.checkServiceHealth(s, "local"),
        run: runner.runServiceCommand,
      },
    );
    expect(r.exitCode).toBe(0);
    expect(spawned.map((c) => c.split(/\s+/).slice(1, 4))).toEqual([
      ["stack", "up", "shop"],
    ]);
  });
});

describe("issue 2536: services in a profile the stack enables", () => {
  const names = async (profiles: string[]) => {
    const { upServiceNames } =
      await import("../../../src/projects/stacks/targets.js");
    const ctx = status.loadStackContext("default");
    return upServiceNames({ ...ctx.stacks.shop!, profiles }).sort();
  };

  it.each([
    [[], ["cache", "worker"]],
    [["other"], ["cache", "worker"]],
    [["debug"], ["cache", "tools", "worker"]],
    [["*"], ["cache", "tools", "worker"]],
  ])("with %j enabled, `up` starts %j", async (profiles, expected) => {
    expect(await names(profiles)).toEqual(expected);
  });
});

describe("issue 2536: only a service compose surely starts is required", () => {
  const required = async (...files: string[]) => {
    const { upServiceNames } =
      await import("../../../src/projects/stacks/targets.js");
    const dir = fs.mkdtempSync(path.join(tmp, "forms-"));
    const names = files.map((text, i) => {
      write(path.join(dir, `${i}.yml`), text);
      return `${i}.yml`;
    });
    const s = status.loadStackContext("default").stacks.shop!;
    return upServiceNames({
      ...s,
      repoPath: dir,
      dir: undefined,
      files: names,
      profiles: [],
      entrypoint: "cache",
    }).sort();
  };
  const base = "services:\n  a:\n    image: x\n  b:\n    image: x\n";

  it.each([
    ["replicas from a variable", "    deploy:\n      replicas: ${N:-0}\n"],
    ["scale from a variable", "    scale: ${N:-0}\n"],
    ["a plain scale of 0", "    scale: 0\n"],
    [
      "extends another service",
      "    extends:\n      file: c.yml\n      service: z\n",
    ],
  ])("not required: %s", async (_form, more) => {
    expect(await required(base + more)).toEqual(["a"]);
  });

  it("not required: replicas 0 that a second file's deploy does not replace", async () => {
    expect(
      await required(
        `${base}    deploy:\n      replicas: 0\n`,
        "services:\n  b:\n    deploy:\n      resources: {}\n",
      ),
    ).toEqual(["a"]);
  });

  it("not required: a service an override resets", async () => {
    expect(await required(base, "services:\n  b: !reset null\n")).toEqual([
      "a",
    ]);
  });

  it("required: a plain replica count above 0", async () => {
    expect(await required(`${base}    deploy:\n      replicas: 2\n`)).toEqual([
      "a",
      "b",
    ]);
  });

  it("the stack's entrypoint stays required unless it is certainly off", async () => {
    const cache = "services:\n  cache:\n    image: x\n";
    expect(await required(`${cache}    scale: \${N:-1}\n`)).toEqual(["cache"]);
    expect(await required(`${cache}    scale: 0\n`)).toEqual([]);
    expect(await required(`${cache}    deploy:\n      replicas: 0\n`)).toEqual(
      [],
    );
  });

  it("the manifest's entrypoint reaches the stack", () => {
    expect(status.loadStackContext("default").stacks.shop!.entrypoint).toBe(
      "cache",
    );
  });
});

describe("issue 2536: services a stack takes in through include", () => {
  const svc = (n: string, more = "") => `  ${n}:\n    image: x\n${more}`;
  const upNames = async (
    files: Record<string, string>,
    top = "docker-compose.yml",
  ) => {
    const { upServiceNames } =
      await import("../../../src/projects/stacks/targets.js");
    const dir = fs.mkdtempSync(path.join(tmp, "inc-"));
    for (const [f, text] of Object.entries(files))
      write(path.join(dir, f), text);
    const s = status.loadStackContext("default").stacks.shop!;
    return upServiceNames({
      ...s,
      repoPath: dir,
      dir: undefined,
      files: [top],
      profiles: [],
      entrypoint: "cache",
    }).sort();
  };
  const own = `services:\n${svc("a")}`;

  it("a service of an included file is required", async () => {
    expect(
      await upNames({
        "docker-compose.yml": `include:\n  - infra.yml\n${own}`,
        "infra.yml": `services:\n${svc("db")}`,
      }),
    ).toEqual(["a", "db"]);
  });

  it("the long form with one path or a list of paths is followed", async () => {
    expect(
      await upNames({
        "docker-compose.yml": `include:\n  - path: infra.yml\n  - path: [x.yml, y.yml]\n${own}`,
        "infra.yml": `services:\n${svc("db")}`,
        "x.yml": `services:\n${svc("x")}`,
        "y.yml": `services:\n${svc("y")}`,
      }),
    ).toEqual(["a", "db", "x", "y"]);
  });

  it("a path is read from the including file's folder, and includes nest", async () => {
    expect(
      await upNames({
        "docker-compose.yml": `include:\n  - sub/infra.yml\n${own}`,
        "sub/infra.yml": `include:\n  - more.yml\nservices:\n${svc("db")}`,
        "sub/more.yml": `services:\n${svc("deep")}`,
      }),
    ).toEqual(["a", "db", "deep"]);
  });

  it("a service an included file switches off is not required", async () => {
    expect(
      await upNames({
        "docker-compose.yml": `include:\n  - infra.yml\n${own}`,
        "infra.yml": `services:\n${svc("db")}${svc("tools", "    profiles: [debug]\n")}${svc("off", "    scale: 0\n")}`,
      }),
    ).toEqual(["a", "db"]);
  });

  it("a missing file and a loop of includes do not fail the stack, and each file is read once", async () => {
    const realFs = jest.requireActual("fs") as typeof import("fs");
    const real = realFs.readFileSync;
    const reads: string[] = [];
    const spy = jest.spyOn(realFs, "readFileSync").mockImplementation(((
      f: unknown,
      ...rest: unknown[]
    ) => {
      reads.push(String(f));
      return (real as (...a: unknown[]) => unknown)(f, ...rest);
    }) as never);
    try {
      expect(
        await upNames({
          "docker-compose.yml": `include:\n  - gone.yml\n  - loop.yml\n${own}`,
          "loop.yml": `include:\n  - docker-compose.yml\nservices:\n${svc("l")}`,
        }),
      ).toEqual(["a", "l"]);
    } finally {
      spy.mockRestore();
    }
    const count = (name: string) =>
      reads.filter((f) => path.basename(f) === name).length;
    expect([count("loop.yml"), count("docker-compose.yml")]).toEqual([1, 1]);
  });
});
