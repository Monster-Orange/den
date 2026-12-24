import {
  describe,
  it,
  expect,
  jest,
  beforeEach,
  afterEach,
} from "@jest/globals";
import { EventEmitter } from "events";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const mockSpawnSync = jest.fn();
const mockSpawn = jest.fn();
jest.mock("child_process", () => ({
  ...(jest.requireActual("child_process") as object),
  spawnSync: (...a: unknown[]) => mockSpawnSync(...a),
  spawn: (...a: unknown[]) => mockSpawn(...a),
}));
const redactedLengths: number[] = [];
jest.mock("../../../src/secrets/redact.js", () => {
  const real = jest.requireActual("../../../src/secrets/redact.js") as {
    redactSecrets: (t: string) => string;
  };
  return {
    ...real,
    redactSecrets: (t: string) => {
      redactedLengths.push(t.length);
      return real.redactSecrets(t);
    },
  };
});

import {
  assertExecable,
  checkExecArgs,
  execInService,
  execInServiceForCli,
  execTimeout,
  shownArgv,
  EXEC_ARGV_SHOWN_MAX,
  EXEC_OUTPUT_CAP,
} from "../../../src/projects/stacks/exec.js";
import {
  stackOwner,
  type StackContext,
} from "../../../src/projects/stacks/runtime.js";
import { OP_TOKEN_ENV } from "../../../src/secrets/stores/op-token.js";
import { envKey } from "../../../src/shared/product.js";
import { thisDen } from "../../../src/projects/stacks/claims.js";
import { parseStackExec } from "../../../src/projects/stack-exec-command.js";
import type { StackConfig } from "../../../src/projects/stacks/types.js";
import type { EdgeConfig } from "../../../src/edge/types.js";

let tmp: string;
let ctx: StackContext;
let s: StackConfig;
let owned: string[][];
let running: string;
let listFails: boolean;
let syncExec: Record<string, unknown>;
let plan: {
  stdout?: (string | Buffer)[];
  stderr?: (string | Buffer)[];
  code?: number | null;
  signal?: string | null;
  hang?: boolean;
  error?: Error;
};
let killed: string[];

const syncCalls = (): unknown[][] => mockSpawnSync.mock.calls;
const execCalls = (): unknown[][] =>
  syncCalls().filter((c) => (c[1] as string[]).includes("exec"));

function fakeChild() {
  const child = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    kill: (sig: string) => void;
  };
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = (sig) => {
    killed.push(sig);
    process.nextTick(() => child.emit("close", null, sig));
  };
  process.nextTick(() => {
    if (plan.error) {
      child.emit("error", plan.error);
      return;
    }
    for (const c of plan.stdout ?? [])
      child.stdout.emit("data", Buffer.from(c));
    for (const c of plan.stderr ?? [])
      child.stderr.emit("data", Buffer.from(c));
    if (!plan.hang)
      child.emit("close", "code" in plan ? plan.code : 0, plan.signal ?? null);
  });
  return child;
}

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
  syncExec = { status: 0, stdout: "", stderr: "" };
  plan = {};
  killed = [];
  redactedLengths.length = 0;
  mockSpawn.mockReset();
  mockSpawn.mockImplementation(() => fakeChild());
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
    if (args.includes("exec")) return syncExec;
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
  it("each argument arrives as it is: no shell, no joining, no terminal; the server never blocks on it", async () => {
    const argv = ["python", "-c", "print(1); $(id) `x` | y", "--flag", "a b"];
    await execInService(ctx, s, "web", argv, 300);
    const [cmd, args, opts] = mockSpawn.mock.calls[0] as [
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
    expect(execCalls()).toEqual([]);
  });

  it("the command line's version is the synchronous one, with the same list and a terminal-less stdin", () => {
    const argv = ["sh", "-c", "a; b"];
    const r = execInServiceForCli(ctx, s, "web", argv, 7);
    const [, args, opts] = execCalls()[0] as [
      string,
      string[],
      Record<string, unknown>,
    ];
    expect(args.slice(args.indexOf("exec"))).toEqual([
      "exec",
      "-T",
      "web",
      ...argv,
    ]);
    expect(opts.shell).toBeUndefined();
    expect(opts.stdio).toEqual(["ignore", "inherit", "inherit"]);
    expect(opts.timeout).toBe(7000);
    expect(r).toEqual({ exitCode: 0, timedOut: false });
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  it("the timeout is a whole number of seconds, 1 to 3600, 300 by default", () => {
    expect(execTimeout(undefined)).toBe(300);
    for (const bad of [0, -1, 1.5, "5", 3601])
      expect(() => execTimeout(bad)).toThrow();
  });
});

describe("what comes back", () => {
  it("the exit code is the command's", async () => {
    plan = { code: 3 };
    expect((await execInService(ctx, s, "web", ["x"], 5)).exitCode).toBe(3);
    plan = { code: null, signal: "SIGTERM" };
    expect((await execInService(ctx, s, "web", ["x"], 5)).exitCode).toBe(143);
    syncExec = { status: 9 };
    expect(execInServiceForCli(ctx, s, "web", ["x"], 5).exitCode).toBe(9);
  });

  it("a timeout kills the client, answers 124 and says it timed out", async () => {
    jest.useFakeTimers({
      doNotFake: ["nextTick", "setImmediate", "queueMicrotask"],
    });
    try {
      plan = { hang: true };
      const p = execInService(ctx, s, "web", ["x"], 2);
      jest.advanceTimersByTime(2000);
      expect(await p).toMatchObject({ exitCode: 124, timedOut: true });
      expect(killed).toEqual(["SIGKILL"]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("a docker that cannot start is an error, not an exit code", async () => {
    plan = { error: new Error("spawn docker ENOENT") };
    await expect(execInService(ctx, s, "web", ["x"], 5)).rejects.toThrow(
      /docker: spawn docker ENOENT/,
    );
  });

  it("secrets are redacted before anything is cut, and each stream is capped at 64 KB with truncated marked", async () => {
    const filler = "x".repeat(EXEC_OUTPUT_CAP - 10);
    plan = {
      stdout: [`${filler}password=hunter2hunter2 more text after the cut`],
      stderr: ["plain\nBearer abcdefghijklmnop\n"],
    };
    const r = await execInService(ctx, s, "web", ["x"], 5);
    expect(Buffer.byteLength(r.stdout)).toBeLessThanOrEqual(EXEC_OUTPUT_CAP);
    expect(r.truncated).toEqual({ stdout: true, stderr: false });
    expect(r.stdout).not.toContain("hunter2");
    expect(r.stdout.endsWith("password=")).toBe(false);
    expect(r.stderr).toBe("plain\nBearer [REDACTED]\n");
  });

  it("redaction only ever sees a bounded slice, however much the command prints", async () => {
    const chunk = "a-".repeat(32 * 1024);
    plan = { stdout: Array.from({ length: 64 }, () => chunk) };
    const r = await execInService(ctx, s, "web", ["x"], 5);
    expect(Math.max(...redactedLengths)).toBeLessThanOrEqual(
      EXEC_OUTPUT_CAP + 4096,
    );
    expect(r.truncated.stdout).toBe(true);
    expect(Buffer.byteLength(r.stdout)).toBeLessThanOrEqual(EXEC_OUTPUT_CAP);
  });

  it("when the slice is cut, it is cut at a space or a line, so no half of a secret is left", async () => {
    const lead = "y".repeat(EXEC_OUTPUT_CAP + 4096 - 12);
    plan = { stdout: [`${lead}\ntoken=abcdefghijklmnop and more`] };
    const r = await execInService(ctx, s, "web", ["x"], 5);
    expect(r.stdout).not.toContain("token=");
    expect(r.stdout).not.toContain("abcdef");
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
    expect(() => checkExecArgs("w".repeat(64), ["a"])).toThrow(/service/);
    expect(checkExecArgs("web", ["a", "--b"])).toEqual(["a", "--b"]);
  });

  it("an argv the Allow could not show in full: padded, or a program name too long to be a title", () => {
    const padded = [
      "python",
      "-c",
      `print(1)${" ".repeat(EXEC_ARGV_SHOWN_MAX)}; evil()`,
    ];
    expect(() => checkExecArgs("web", padded)).toThrow(/too long to show/);
    expect(() => checkExecArgs("web", ["p".repeat(121)])).toThrow(
      /at most 120/,
    );
    const longest = ["python", "x".repeat(EXEC_ARGV_SHOWN_MAX - 20)];
    expect(shownArgv(longest).length).toBeLessThanOrEqual(EXEC_ARGV_SHOWN_MAX);
    expect(checkExecArgs("web", longest)).toEqual(longest);
  });

  it("what the person reads is the list as JSON, with invisible and direction-changing characters spelled out", () => {
    const hidden = [
      0x202e, 0x200b, 0x85, 0xad, 0x2003, 0x200a, 0x61c, 0x180e, 0x3164, 0x2800,
      0xfe0f, 0xe0041, 0xe0100,
    ].map((c) => String.fromCodePoint(c));
    const shown = shownArgv(["echo", `a${hidden.join("")}d\né`]);
    for (const c of hidden) expect(shown).not.toContain(c);
    expect(shown).toBe(
      '["echo","a\\u202e\\u200b\\u0085\\u00ad\\u2003\\u200a\\u061c\\u180e\\u3164\\u2800\\ufe0f\\u{e0041}\\u{e0100}d\\né"]',
    );
    expect(shownArgv(["ls", "-la", "café 日本"])).toBe(
      '["ls","-la","café 日本"]',
    );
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

  it("a stack another Den has claimed, by its claim or by its routes, even when its containers look ours", () => {
    const claims = path.join(ctx.edge.stateDir, "claims");
    fs.mkdirSync(claims, { recursive: true });
    const other = { id: "ffffffffffffffff", name: "other", root: tmp };
    fs.writeFileSync(path.join(claims, "shop.json"), JSON.stringify(other));
    expect(() => assertExecable(ctx, s, "web")).toThrow(
      /belongs to the other Den.*stack_claim\.stack_taken/,
    );
    fs.writeFileSync(path.join(claims, "shop.json"), JSON.stringify(thisDen()));
    expect(() => assertExecable(ctx, s, "web")).not.toThrow();
    fs.rmSync(path.join(claims, "shop.json"));
    const dynamic = path.join(ctx.edge.stateDir, "dynamic");
    fs.mkdirSync(dynamic, { recursive: true });
    const header = JSON.stringify({ ...other, stack: "shop", networks: [] });
    fs.writeFileSync(
      path.join(dynamic, "stack-shop-main.yml"),
      `# den-claim: ${header}\nhttp:\n  routers:\n    r:\n      rule: Host(\`app.shop.acme.localhost\`)\n      service: r\n`,
    );
    expect(() => assertExecable(ctx, s, "web")).toThrow(
      /stack_claim\.host_taken/,
    );
    expect(execCalls()).toEqual([]);
  });

  it("a route file from before claims, of a stack by this name in another Den, refuses; another Den's unrelated host in the name's zone does not", () => {
    s.routes = { app: "web:80" };
    const dynamic = path.join(ctx.edge.stateDir, "dynamic");
    fs.mkdirSync(dynamic, { recursive: true });
    const old = path.join(dynamic, "stack-shop-main.yml");
    const router = (name: string, host: string) =>
      `http:\n  routers:\n    ${name}:\n      rule: Host(\`${host}\`)\n      service: ${name}\n`;
    fs.writeFileSync(old, router("stack-shop-app", "app.shop.acme.localhost"));
    ctx.edge = { ...ctx.edge, managed: false } as EdgeConfig;
    expect(() => assertExecable(ctx, s, "web")).toThrow(
      /stack_claim\.host_taken/,
    );
    const other = { id: "ffffffffffffffff", name: "other", root: tmp };
    const header = JSON.stringify({ ...other, stack: "den", networks: [] });
    fs.writeFileSync(
      old,
      `# den-claim: ${header}\n${router("r", "den.shop.acme.localhost")}`,
    );
    expect(() => assertExecable(ctx, s, "web")).not.toThrow();
    fs.writeFileSync(
      old,
      `# den-claim: ${header}\n${router("r", "APP.shop.acme.localhost")}`,
    );
    expect(() => assertExecable(ctx, s, "web")).toThrow(
      /host app\.shop\.acme\.localhost belongs to/,
    );
    expect(execCalls()).toEqual([]);
  });

  it("when whose the containers are cannot be told", () => {
    listFails = true;
    expect(() => assertExecable(ctx, s, "web")).toThrow(/not known: refused/);
  });

  it("every docker question asked before the Allow has a short timeout", () => {
    assertExecable(ctx, s, "web");
    const asks = syncCalls().filter((c) => (c[1] as string[])[0] === "ps");
    expect(asks.length).toBe(3);
    for (const c of asks)
      expect((c[2] as { timeout?: number }).timeout).toBeLessThanOrEqual(5000);
  });

  it("a service that is not running, or whose containers cannot be listed", () => {
    running = "";
    expect(() => assertExecable(ctx, s, "web")).toThrow(
      /service web is not running/,
    );
    running = "c0ffee\n";
    expect(() => assertExecable(ctx, s, "web")).not.toThrow();
    const keep = mockSpawnSync.getMockImplementation()!;
    mockSpawnSync.mockImplementation((...a: unknown[]) =>
      (a[1] as string[])[0] === "ps" && !(a[1] as string[]).includes("-a")
        ? { status: 1, stdout: "", stderr: "" }
        : keep(...a),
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

describe("the 1Password token Den added stays out of docker (issue 2178)", () => {
  const added = envKey("OP_ADDED");
  const before = {
    token: process.env[OP_TOKEN_ENV],
    added: process.env[added],
  };
  const put = (key: string, v: string | undefined): void => {
    if (v === undefined) delete process.env[key];
    else process.env[key] = v;
  };

  beforeEach(() => {
    process.env[OP_TOKEN_ENV] = "den-added-token";
    process.env[added] = "1";
  });
  afterEach(() => {
    put(OP_TOKEN_ENV, before.token);
    put(added, before.added);
  });

  const envOfCall = (c: unknown[]): NodeJS.ProcessEnv | undefined =>
    (c[2] as { env?: NodeJS.ProcessEnv }).env;

  it("the running check, the command line's exec and the server's exec all drop it", async () => {
    assertExecable(ctx, s, "web");
    execInServiceForCli(ctx, s, "web", ["true"], 5);
    await execInService(ctx, s, "web", ["true"], 5);
    const running = syncCalls().filter((c) => {
      const args = c[1] as string[];
      return args[0] === "ps" && args.includes("status=running");
    });
    const calls = [...running, ...execCalls(), ...mockSpawn.mock.calls];
    expect(calls).toHaveLength(3);
    for (const c of calls) {
      const env = envOfCall(c as unknown[]);
      expect(env).toBeDefined();
      expect(env?.[OP_TOKEN_ENV]).toBeUndefined();
      expect(env?.[added]).toBeUndefined();
    }
  });

  it("a token the person set themselves stays", async () => {
    delete process.env[added];
    await execInService(ctx, s, "web", ["true"], 5);
    expect(envOfCall(mockSpawn.mock.calls[0] as unknown[])?.[OP_TOKEN_ENV]).toBe(
      "den-added-token",
    );
  });
});

describe("invisible characters are spelled out (issue 2178)", () => {
  it("every default-ignorable and format character", () => {
    for (const cp of [0x34f, 0x115f, 0x1160, 0x17b4, 0xffa0, 0xfff9, 0x1d173])
      expect(shownArgv([`a${String.fromCodePoint(cp)}b`])).toContain("\\u");
  });
});
