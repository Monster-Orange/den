import {
  describe,
  it,
  expect,
  jest,
  beforeEach,
  afterEach,
} from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const mockSpawnSync = jest.fn();
jest.mock("child_process", () => ({
  ...(jest.requireActual("child_process") as object),
  spawnSync: (...a: unknown[]) => mockSpawnSync(...a),
}));

import {
  assertExecable,
  checkExecArgs,
  execInService,
  execTimeout,
  EXEC_OUTPUT_CAP,
} from "../../../src/projects/stacks/exec.js";
import {
  stackOwner,
  type StackContext,
} from "../../../src/projects/stacks/runtime.js";
import { parseStackExec } from "../../../src/projects/stack-exec-command.js";
import type { StackConfig } from "../../../src/projects/stacks/types.js";
import type { EdgeConfig } from "../../../src/edge/types.js";

let tmp: string;
let ctx: StackContext;
let s: StackConfig;
let owned: string[][];
let running: string;
let listFails: boolean;
let execResult: Record<string, unknown>;

const execCalls = (): unknown[][] =>
  mockSpawnSync.mock.calls.filter((c) => (c[1] as string[]).includes("exec"));

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-stack-exec-"));
  fs.mkdirSync(path.join(tmp, "repo"));
  s = {
    name: "shop",
    repo: "shop",
    repoPath: path.join(tmp, "repo"),
    files: ["docker-compose.yml"],
    routes: {},
    generate: [],
    uses: [],
    env: {},
    profiles: [],
  };
  ctx = {
    edge: {
      org: "acme",
      domain: "acme.localhost",
      aliases: [],
      stateDir: path.join(tmp, "state"),
      routes: {},
      workspaces: [],
      ports: null,
      tls: { strategy: "none" },
    } as unknown as EdgeConfig,
    stacks: { shop: s },
    workspace: "main",
  };
  owned = [["shop-main-web-1", stackOwner(ctx, s), ""]];
  running = "c0ffee\n";
  listFails = false;
  execResult = { status: 0, stdout: "", stderr: "" };
  mockSpawnSync.mockReset();
  mockSpawnSync.mockImplementation((...a: unknown[]) => {
    const args = a[1] as string[];
    if (args[0] === "ps" && args.includes("-a")) {
      if (listFails) return { status: 1, stdout: "", stderr: "no docker" };
      return {
        status: 0,
        stdout: owned.map((r) => r.join("\t")).join("\n"),
        stderr: "",
      };
    }
    if (args[0] === "ps") {
      if (listFails) return { status: 1, stdout: "", stderr: "no docker" };
      return { status: 0, stdout: running, stderr: "" };
    }
    if (args.includes("exec")) return execResult;
    if (args.includes("config"))
      return {
        status: 0,
        stdout: JSON.stringify({ name: "shop-main", services: { web: {} } }),
        stderr: "",
      };
    return { status: 0, stdout: "", stderr: "" };
  });
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("the command goes to compose exec as an argument list", () => {
  it("each argument arrives as it is: no shell, no joining, no terminal", () => {
    const argv = ["python", "-c", "print(1); $(id) `x` | y", "--flag", "a b"];
    execInService(ctx, s, "web", argv, { capture: true });
    const [cmd, args, opts] = execCalls()[0] as [
      string,
      string[],
      Record<string, unknown>,
    ];
    expect(cmd).toBe("docker");
    expect(args.slice(args.indexOf("exec"))).toEqual([
      "exec",
      "-T",
      "web",
      ...argv,
    ]);
    expect(opts.shell).toBeUndefined();
    expect(opts.stdio).toEqual(["ignore", "pipe", "pipe"]);
    expect(opts.timeout).toBe(300_000);
  });

  it("the timeout is the one asked for", () => {
    execInService(ctx, s, "web", ["true"], {
      capture: true,
      timeoutSeconds: 7,
    });
    expect((execCalls()[0][2] as { timeout: number }).timeout).toBe(7000);
    expect(execTimeout(undefined)).toBe(300);
    for (const bad of [0, -1, 1.5, "5", 3601])
      expect(() => execTimeout(bad)).toThrow();
  });
});

describe("what comes back", () => {
  it("the exit code is the command's, and a timeout is 124", () => {
    execResult = { status: 3, stdout: "", stderr: "" };
    expect(
      execInService(ctx, s, "web", ["x"], { capture: true }).exitCode,
    ).toBe(3);
    execResult = {
      status: null,
      signal: "SIGKILL",
      error: Object.assign(new Error("t"), { code: "ETIMEDOUT" }),
      stdout: "",
      stderr: "",
    };
    expect(
      execInService(ctx, s, "web", ["x"], { capture: true }),
    ).toMatchObject({
      exitCode: 124,
      timedOut: true,
    });
  });

  it("secrets are redacted before anything is cut, and each stream is capped at 64 KB with truncated marked", () => {
    const filler = "x".repeat(EXEC_OUTPUT_CAP - 10);
    execResult = {
      status: 0,
      stdout: `${filler}password=hunter2hunter2 more text after the cut`,
      stderr: "plain\nBearer abcdefghijklmnop\n",
    };
    const r = execInService(ctx, s, "web", ["x"], { capture: true });
    expect(Buffer.byteLength(r.stdout)).toBeLessThanOrEqual(EXEC_OUTPUT_CAP);
    expect(r.truncated).toEqual({ stdout: true, stderr: false });
    expect(r.stdout).not.toContain("hunter2");
    expect(r.stdout.endsWith("password=")).toBe(false);
    expect(r.stderr).toBe("plain\nBearer [REDACTED]\n");
  });
});

describe("what is refused", () => {
  it("an empty argv, an option for the program, a bad service name, a NUL", () => {
    expect(() => checkExecArgs("web", [])).toThrow(/non-empty/);
    expect(() => checkExecArgs("web", undefined)).toThrow(/non-empty/);
    expect(() => checkExecArgs("web", ["-x"])).toThrow(/not an option/);
    expect(() => checkExecArgs("web", [""])).toThrow(/not an option/);
    expect(() => checkExecArgs("web", ["a", 1])).toThrow(/non-empty/);
    expect(() => checkExecArgs("web", ["a\0b"])).toThrow(/non-empty/);
    expect(() => checkExecArgs("-web", ["a"])).toThrow(/service/);
    expect(() => checkExecArgs("a b", ["a"])).toThrow(/service/);
    expect(checkExecArgs("web", ["a", "--b"])).toEqual(["a", "--b"]);
  });

  it("a stack with containers this Den did not start", () => {
    owned.push([
      "other-1",
      "ffffffffffffffff",
      "/elsewhere/docker-compose.yml",
    ]);
    expect(() => assertExecable(ctx, s, "web")).toThrow(
      /containers .* didn't start for this stack \(other-1\)\. `stack exec` is refused/,
    );
    expect(execCalls()).toEqual([]);
  });

  it("when whose the containers are cannot be told", () => {
    listFails = true;
    expect(() => assertExecable(ctx, s, "web")).toThrow(/not known: refused/);
  });

  it("a service that is not running, or whose containers cannot be listed", () => {
    running = "";
    expect(() => assertExecable(ctx, s, "web")).toThrow(
      /service web is not running/,
    );
    running = "c0ffee\n";
    expect(() => assertExecable(ctx, s, "web")).not.toThrow();
    const running2 = mockSpawnSync.getMockImplementation()!;
    mockSpawnSync.mockImplementation((...a: unknown[]) =>
      (a[1] as string[])[0] === "ps" && !(a[1] as string[]).includes("-a")
        ? { status: 1, stdout: "", stderr: "" }
        : running2(...a),
    );
    expect(() => assertExecable(ctx, s, "web")).toThrow(/could not be listed/);
  });
});

describe("the command line", () => {
  it("needs --, two names, and takes --timeout; words after -- are never read", () => {
    expect(
      parseStackExec([
        "shop",
        "web",
        "--timeout",
        "30",
        "--",
        "sh",
        "--timeout",
        "-w",
        "x",
      ]),
    ).toEqual({
      stack: "shop",
      service: "web",
      timeoutSeconds: 30,
      command: ["sh", "--timeout", "-w", "x"],
    });
    expect(
      parseStackExec(["shop", "web", "--timeout=9", "--", "a"]).timeoutSeconds,
    ).toBe(9);
    for (const bad of [
      ["shop", "web", "ls"],
      ["shop", "--", "ls"],
      ["shop", "web", "extra", "--", "ls"],
      ["shop", "web", "--bogus", "--", "ls"],
      ["shop", "web", "--timeout", "x", "--", "ls"],
    ])
      expect(() => parseStackExec(bad)).toThrow(/Usage/);
  });
});
