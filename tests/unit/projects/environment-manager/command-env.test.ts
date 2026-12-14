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
import type { ResolvedService } from "../../../../src/shared/types/index.js";

jest.mock("../../../../src/shared/den-config.js", () => ({
  ...jest.requireActual<object>("../../../../src/shared/den-config.js"),
  readUserConfig: jest.fn(),
  readAgentsConfig: jest.fn(),
}));
jest.mock("../../../../src/projects/manifest/read-manifest.js");
jest.mock("../../../../src/projects/environment-manager/catalog.js");
jest.mock("../../../../src/projects/environment-manager/workspaces.js");
jest.mock("../../../../src/sessions/terminal/tabs.js");
jest.mock("../../../../src/sessions/cli-tabs.js");
jest.mock("../../../../src/projects/environment-manager/opctl.js");

import { readManifest } from "../../../../src/projects/manifest/read-manifest.js";
import { readCatalog } from "../../../../src/projects/environment-manager/catalog.js";
import {
  getActiveWorkspace,
  getActiveWorkspaces,
  getFocusedWorkspaceName,
  getWorkspaceByName,
  resolveServiceSource,
  resolveWorkspaceInput,
} from "../../../../src/projects/environment-manager/workspaces.js";
import {
  listRunningOpctlContainers,
  devOpContainerNames,
  forceStopOpctlContainers,
  isOpctlAvailable,
} from "../../../../src/projects/environment-manager/opctl.js";
import { runServiceCommand } from "../../../../src/projects/environment-manager/service-runner.js";
import { pingShell } from "../../../../src/projects/environment-manager/health.js";
import { runSetupHidden } from "../../../../src/projects/environment-manager/workspace-manager.js";
import { openTab } from "../../../../src/sessions/terminal/tabs.js";
import {
  asPerson,
  asRequest,
  commandEnv,
  forgetLoginEnv,
  loadLoginEnv,
} from "../../../../src/shared/process/login-env.js";
import {
  readAgentsConfig,
  readUserConfig,
} from "../../../../src/shared/den-config.js";
import { forgetSecretValues } from "../../../../src/secrets/secret-values.js";
import {
  DEFAULT_ENV_HOLD,
  matchesHold,
} from "../../../../src/shared/agents/env-hold.js";

const OWN = "CASE_PROC_SECRET";
const PROFILE = "CASE_PROFILE_TOKEN";
const OP = "OP_SERVICE_ACCOUNT_TOKEN";
const SCOPED = [OWN, PROFILE, OP];
const PLAIN = "CASE_PLAIN";

const m = <T>(f: T) => f as unknown as jest.Mock;

let home: string;
let repo: string;
let dump: string;
let saved: NodeJS.ProcessEnv;

const replaceEnv = (next: NodeJS.ProcessEnv): void => {
  for (const k of Object.keys(process.env))
    Reflect.deleteProperty(process.env, k);
  Object.assign(process.env, next);
};

const manifest = (cmd: Record<string, unknown>): void => {
  m(readManifest).mockReturnValue({
    name: "repo",
    services: { api: { commands: { local: cmd } } },
  });
};

const none = (names: string[]): string =>
  names.map((n) => `test -z "$${n}"`).join(" && ");
const all = (names: string[]): string =>
  names.map((n) => `test -n "$${n}"`).join(" && ");

const asAgent = <T>(fn: () => T): T => asRequest(() => false, fn);

beforeEach(() => {
  jest.resetAllMocks();
  saved = { ...process.env };
  home = fs.mkdtempSync(path.join(os.tmpdir(), "den-command-env-"));
  repo = path.join(home, "repo");
  dump = path.join(home, "dump");
  const stateDir = path.join(home, "state");
  fs.mkdirSync(repo);
  fs.mkdirSync(stateDir);
  replaceEnv({
    PATH: "/usr/bin:/bin",
    HOME: home,
    USER: "den",
    LOGNAME: "den",
    SHELL: "/bin/bash",
    DEN_LOGIN_SHELL: "/bin/bash",
    DEN_HOME: stateDir,
    DEN_DAEMONS_FILE: path.join(stateDir, "daemons.json"),
    [OWN]: "case-own-value",
    [OP]: "case-op-value",
  });
  fs.writeFileSync(
    path.join(home, ".bash_profile"),
    `export ${PLAIN}=case-plain\nexport ${PROFILE}=case-profile-value\n`,
  );
  m(readUserConfig).mockReturnValue({ services: {} });
  m(readAgentsConfig).mockImplementation(
    jest.requireActual<{ readAgentsConfig: () => unknown }>(
      "../../../../src/shared/den-config.js",
    ).readAgentsConfig,
  );
  forgetLoginEnv();
  forgetSecretValues();

  const resolved: ResolvedService = {
    address: "repo/api",
    repoName: "repo",
    subsystem: "api",
    repoPath: repo,
    branch: null,
    mode: "dev-managed",
  };
  m(readCatalog).mockReturnValue({ repo: { gh: "x/repo" } });
  const ws = {
    name: "default",
    config: { services: { "repo/api": { mode: "dev-managed" } } },
  };
  m(getActiveWorkspace).mockReturnValue(ws);
  m(getWorkspaceByName).mockReturnValue(ws);
  m(getFocusedWorkspaceName).mockReturnValue("default");
  m(getActiveWorkspaces).mockReturnValue(["default"]);
  m(resolveServiceSource).mockReturnValue(resolved);
  m(resolveWorkspaceInput).mockImplementation((name) => name);
  m(listRunningOpctlContainers).mockReturnValue([]);
  m(devOpContainerNames).mockReturnValue([]);
  m(forceStopOpctlContainers).mockReturnValue({ stopped: [], failed: [] });
});

afterEach(() => {
  replaceEnv(saved);
  forgetLoginEnv();
  forgetSecretValues();
  fs.rmSync(home, { recursive: true, force: true });
});

const run = (
  command: "up" | "down" | "restart",
  runtime: "daemon" | "tab" = "daemon",
): Promise<number> =>
  new Promise((resolve) => {
    runServiceCommand({
      address: "repo/api",
      command,
      runtime,
      force: true,
      onLine: () => {},
      onClose: resolve,
    });
  });

describe("commands run with the project's environment", () => {
  it.each(["up", "down"] as const)("a manifest %s command", async (command) => {
    manifest({
      [command]: {
        cmd: `${none(SCOPED)} && ${all([PLAIN])}`,
        detachable: false,
      },
    });
    await loadLoginEnv();
    expect(await asAgent(() => run(command))).toBe(0);
    expect(await run(command)).toBe(0);
  });

  it("a detached manifest up command", async () => {
    manifest({
      up: { cmd: `env > "${dump}.tmp"; mv "${dump}.tmp" "${dump}"` },
    });
    await loadLoginEnv();
    void asAgent(() => run("up"));
    const until = Date.now() + 10_000;
    while (!fs.existsSync(dump) && Date.now() < until)
      await new Promise((r) => setTimeout(r, 50));
    const names = fs
      .readFileSync(dump, "utf-8")
      .split("\n")
      .map((l) => l.split("=")[0]);
    expect(names).toContain(PLAIN);
    expect(names.filter((n) => SCOPED.includes(n))).toEqual([]);
  });

  it("an interactive service command", async () => {
    manifest({ up: { cmd: none(SCOPED), interactive: true } });
    await loadLoginEnv();
    expect(await asAgent(() => run("up"))).toBe(0);
  });

  it("a down through opctl", async () => {
    const bin = path.join(home, "bin");
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, "opctl"), `#!/bin/sh\nenv > "${dump}"\n`, {
      mode: 0o755,
    });
    fs.appendFileSync(
      path.join(home, ".bash_profile"),
      `export PATH="${bin}:$PATH"\n`,
    );
    m(isOpctlAvailable).mockReturnValue(true);
    m(listRunningOpctlContainers).mockImplementation(() =>
      fs.existsSync(dump) ? [] : [{ base: "repo-api" }],
    );
    manifest({ down: { cmd: "true" } });
    await loadLoginEnv();
    expect(await asAgent(() => run("down"))).toBe(0);
    const names = fs
      .readFileSync(dump, "utf-8")
      .split("\n")
      .map((l) => l.split("=")[0]);
    expect(names).toContain(PLAIN);
    expect(names.filter((n) => SCOPED.includes(n))).toEqual([]);
  });

  it("the down step of a restart in a tab", async () => {
    m(openTab).mockReturnValue({ terminalApp: "iterm2", tabId: "1" });
    manifest({ up: { cmd: "true" }, down: { cmd: none(SCOPED) } });
    await loadLoginEnv();
    expect(await asAgent(() => run("restart", "tab"))).toBe(0);
  });

  it("with a custom list in settings", async () => {
    m(readAgentsConfig).mockReturnValue({
      envHold: { holdSet: true, hold: ["UNRELATED_*"], allowAll: [] },
    });
    await loadLoginEnv();
    const env = asAgent(() => commandEnv());
    expect([env[OP], env[OWN]]).toEqual([undefined, "case-own-value"]);
  });

  it("a setup command", async () => {
    manifest({ setup: { cmd: none(SCOPED) } });
    await loadLoginEnv();
    expect((await asAgent(() => runSetupHidden(repo, () => {}))).code).toBe(0);
  });

  it("a health check", async () => {
    await loadLoginEnv();
    expect((await asPerson(() => pingShell(none(SCOPED)))).ok).toBe(true);
  });

  it("with the login environment off", async () => {
    m(readUserConfig).mockReturnValue({ services: { login_env: false } });
    manifest({ up: { cmd: none([OWN, OP]), detachable: false } });
    await loadLoginEnv();
    expect(await asAgent(() => run("up"))).toBe(0);
    expect(await run("up")).toBe(0);
  });

  it("with a login shell that can't be read", async () => {
    process.env.DEN_LOGIN_SHELL = path.join(home, "missing");
    await loadLoginEnv();
    const env = asAgent(() => commandEnv());
    expect([env[OWN], env[OP], env.HOME]).toEqual([undefined, undefined, home]);
  });
});

describe("the environment by who started it", () => {
  it("an agent's command and the login shell", async () => {
    const before = Object.keys(process.env);
    await loadLoginEnv();
    const after = asAgent(() => commandEnv());
    const gained = Object.keys(after).filter((n) => !before.includes(n));
    expect(gained).toContain(PLAIN);
    expect(gained.filter((n) => matchesHold(n, DEFAULT_ENV_HOLD))).toEqual([]);
    expect(Object.keys(after).filter((n) => SCOPED.includes(n))).toEqual([]);
  });

  it("a person's start", async () => {
    manifest({ up: { cmd: all([...SCOPED, PLAIN]), detachable: false } });
    await loadLoginEnv();
    expect(await asPerson(() => run("up"))).toBe(0);
  });

  it("outside the server", () => {
    expect(commandEnv()).toEqual(process.env);
  });

  it("with an allow list in settings", async () => {
    m(readAgentsConfig).mockReturnValue({
      envHold: { holdSet: false, hold: [], allowAll: [OWN] },
    });
    await loadLoginEnv();
    const env = asAgent(() => commandEnv());
    expect([env[OWN], env[OP]]).toEqual(["case-own-value", undefined]);
  });
});
