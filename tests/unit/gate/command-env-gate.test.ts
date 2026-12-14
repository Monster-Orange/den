import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import fs from "fs";
import os from "os";
import path from "path";
import { testRunner } from "../../../src/gate/cli/test-runner.js";
import { spawnCmd } from "../../../src/gate/verify/run.js";
import {
  asPerson,
  asRequest,
  forgetLoginEnv,
  loadLoginEnv,
} from "../../../src/shared/process/login-env.js";

const OWN = "CASE_PROC_SECRET";
const PROFILE = "CASE_PROFILE_TOKEN";
const OP = "OP_SERVICE_ACCOUNT_TOKEN";
const SCOPED = [OWN, PROFILE, OP];
const PLAIN = "CASE_PROC_PLAIN";

type Pillar = Parameters<typeof testRunner.buildCommand>[0]["pillar"];
const PILLARS: Pillar[] = [
  "synthetic",
  "integration",
  "smoke",
  "performance",
  "journeys",
  "security",
  "suites",
];

type Done = { success: boolean; exitCode: number };
type Internals = {
  checkServerHealth: () => Promise<boolean>;
  checkAndRefreshAuth: () => Promise<boolean>;
  spawnProcess: (
    command: string,
    args: string[],
    env: NodeJS.ProcessEnv,
  ) => Promise<Done>;
  spawnCommand: (command: unknown, env: NodeJS.ProcessEnv) => Promise<Done>;
};

let home: string;
let saved: NodeJS.ProcessEnv;

const replaceEnv = (next: NodeJS.ProcessEnv): void => {
  for (const k of Object.keys(process.env))
    Reflect.deleteProperty(process.env, k);
  Object.assign(process.env, next);
};

const asAgent = <T>(fn: () => T): T => asRequest(() => false, fn);

const scoped = (env: NodeJS.ProcessEnv): string[] =>
  Object.keys(env).filter((n) => SCOPED.includes(n));

beforeEach(async () => {
  saved = { ...process.env };
  home = fs.mkdtempSync(path.join(os.tmpdir(), "den-env-gate-"));
  replaceEnv({
    ...saved,
    HOME: home,
    SHELL: "/bin/bash",
    DEN_LOGIN_SHELL: "/bin/bash",
    [OWN]: "a",
    [OP]: "b",
    [PLAIN]: "c",
  });
  fs.writeFileSync(path.join(home, ".bash_profile"), `export ${PROFILE}=d\n`);
  forgetLoginEnv();
  await loadLoginEnv();
});

afterEach(() => {
  jest.restoreAllMocks();
  replaceEnv(saved);
  forgetLoginEnv();
  fs.rmSync(home, { recursive: true, force: true });
});

describe("a verify command", () => {
  const check = (names: string[], test: "-z" | "-n") =>
    spawnCmd(
      {
        repoPath: home,
        cmd: names.map((n) => `test ${test} "$${n}"`).join(" && "),
      } as never,
      { env: "local", runId: "r", resultsDir: home },
    ).then((r) => r.exitCode);

  it("for an agent", async () => {
    expect(await asAgent(() => check(SCOPED, "-z"))).toBe(0);
  });

  it("on a schedule tick", async () => {
    expect(await check(SCOPED, "-z")).toBe(0);
    expect(await check([PLAIN], "-n")).toBe(0);
  });

  it("for a person", async () => {
    expect(await asPerson(() => check(SCOPED, "-n"))).toBe(0);
  });
});

describe("the test runner", () => {
  const options = (pillar: Pillar) => ({
    pillar,
    environment: "local" as never,
    modules: pillar === "performance" ? ["probe"] : [],
  });

  it.each(PILLARS)("builds %s steps for an agent", (pillar) => {
    const steps = asAgent(() => testRunner.buildCommand(options(pillar)));
    expect(steps.flatMap((s) => scoped(s.env))).toEqual([]);
    expect(steps.every((s) => s.env[PLAIN] === "c")).toBe(true);
  });

  it("builds steps for a person", () => {
    const [step] = asPerson(() => testRunner.buildCommand(options("journeys")));
    expect(scoped(step.env).sort()).toEqual([...SCOPED].sort());
  });

  it.each(PILLARS)("runs %s for an agent", async (pillar) => {
    const seen: NodeJS.ProcessEnv[] = [];
    const done = { success: true, exitCode: 0 };
    const runner = testRunner as unknown as Internals;
    jest.spyOn(runner, "checkServerHealth").mockResolvedValue(true);
    jest.spyOn(runner, "checkAndRefreshAuth").mockResolvedValue(true);
    jest
      .spyOn(runner, "spawnProcess")
      .mockImplementation(async (_c, _a, env) => {
        seen.push(env);
        return done;
      });
    jest.spyOn(runner, "spawnCommand").mockImplementation(async (_c, env) => {
      seen.push(env);
      return done;
    });
    jest.spyOn(console, "log").mockImplementation(() => {});
    await asAgent(() => testRunner.runTests(options(pillar)));
    expect(seen.flatMap(scoped)).toEqual([]);
  });
});
