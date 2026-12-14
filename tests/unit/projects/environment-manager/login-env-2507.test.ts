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
} from "../../../../src/projects/environment-manager/opctl.js";
import {
  listDaemons,
  registerDaemon,
  runServiceCommand,
} from "../../../../src/projects/environment-manager/service-runner.js";
import { pingShell } from "../../../../src/projects/environment-manager/health.js";
import { byStarter } from "../../../../src/projects/environment-manager/restore-on-boot.js";
import {
  asPerson,
  asRequest,
  commandEnv,
  forgetLoginEnv,
  loadLoginEnv,
  loginEnvReady,
  readLoginEnvStatus,
} from "../../../../src/shared/process/login-env.js";
import {
  readAgentsConfig,
  readUserConfig,
} from "../../../../src/shared/den-config.js";
import {
  forgetSecretValues,
  maskSecretValues,
} from "../../../../src/secrets/secret-values.js";
import { loginEnvRow } from "../../../../src/doctor/doctor-login-env.js";
import { patchCliRows } from "../../../../src/shared/settings-cli-rows.js";
import { handleLoginEnvRoute } from "../../../../src/ui/server/login-env-routes.js";
import { cmdAgents } from "../../../../src/ui/cli/agents-command.js";
import { cleanupRigs, rig } from "../../agents/helpers/rig.js";
import { runSetupHidden } from "../../../../src/projects/environment-manager/workspace-manager.js";
import { streamLifecycleExec } from "../../../../src/projects/lifecycle-exec.js";
import { createApprovalQueue } from "../../../../src/approvals/approval-routes.js";
import { setPrincipal } from "../../../../src/sign-in/request-guard.js";
import { inPersonRequest } from "../../../../src/ui/server/login-env-routes.js";

const MARK = "PROFILE_MARK_2507";
const VALUE = "planted-marker-2507-value";
const SECRET = "planted-2507-token-value";

const m = <T>(f: T) => f as unknown as jest.Mock;

let home: string;
let repo: string;
let stateDir: string;
let saved: NodeJS.ProcessEnv;

const replaceEnv = (next: NodeJS.ProcessEnv): void => {
  for (const k of Object.keys(process.env))
    Reflect.deleteProperty(process.env, k);
  Object.assign(process.env, next);
};

const profile = (text: string): void =>
  fs.writeFileSync(path.join(home, ".bash_profile"), text);

const userYml = (services: Record<string, unknown>): void => {
  m(readUserConfig).mockReturnValue({ services });
};

beforeEach(() => {
  jest.resetAllMocks();
  saved = { ...process.env };
  home = fs.mkdtempSync(path.join(os.tmpdir(), "den-2507-"));
  repo = path.join(home, "repo");
  stateDir = path.join(home, "state");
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
  });
  userYml({});
  m(readAgentsConfig).mockImplementation(
    jest.requireActual<{ readAgentsConfig: () => unknown }>(
      "../../../../src/shared/den-config.js",
    ).readAgentsConfig,
  );
  profile(
    `echo banner from the profile\nexport ${MARK}=${VALUE}\nexport PLANTED_TOKEN=${SECRET}\n`,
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
  m(readManifest).mockReturnValue({
    name: "repo",
    services: {
      api: {
        commands: {
          local: { up: { cmd: `test -n "$${MARK}"`, detachable: false } },
        },
      },
    },
  });
});

afterEach(async () => {
  replaceEnv(saved);
  forgetLoginEnv();
  forgetSecretValues();
  await cleanupRigs();
  fs.rmSync(home, { recursive: true, force: true });
});

const up = (): Promise<number> =>
  new Promise((resolve) => {
    runServiceCommand({
      address: "repo/api",
      command: "up",
      runtime: "daemon",
      onLine: () => {},
      onClose: resolve,
    });
  });

describe("issue 2507: a manifest command gets the login-shell environment", () => {
  it("fails under a launchd environment, passes once it is read", async () => {
    expect(await up()).not.toBe(0);
    await expect(loadLoginEnv()).resolves.toEqual({
      code: "login_env_loaded",
      shell: "/bin/bash",
    });
    expect(await up()).toBe(0);
  });

  it("Den's own values win, and DEN_* is never imported", async () => {
    profile(`export USER=someone-else\nexport DEN_ROOT=/elsewhere\n`);
    await loadLoginEnv();
    const env = commandEnv();
    expect(env.USER).toBe("den");
    expect(env.DEN_ROOT).toBeUndefined();
  });

  it("services.login_env: false turns it off", async () => {
    await loadLoginEnv();
    userYml({ login_env: false });
    expect(commandEnv()[MARK]).toBeUndefined();
    await expect(loadLoginEnv()).resolves.toEqual({ code: "login_env_off" });
    expect(await up()).not.toBe(0);
  });

  it("turning it back on reads the shell again", async () => {
    userYml({ login_env: false });
    await loadLoginEnv();
    userYml({});
    await loginEnvReady();
    expect(commandEnv()[MARK]).toBe(VALUE);
  });

  it("services.login_env_skip names are never imported", async () => {
    userYml({ login_env_skip: [MARK] });
    await loadLoginEnv();
    expect(commandEnv()[MARK]).toBeUndefined();
    expect(asPerson(() => commandEnv()).PLANTED_TOKEN).toBe(SECRET);
  });

  it("a slow profile gives login_env_timeout, and commands still run", async () => {
    profile("sleep 30\n");
    await expect(loadLoginEnv({ timeoutMs: 300 })).resolves.toEqual({
      code: "login_env_timeout",
      shell: "/bin/bash",
    });
    expect(commandEnv().PATH).toBe("/usr/bin:/bin");
  });

  it("a profile that breaks the shell gives login_env_failed", async () => {
    profile("exit 3\n");
    await expect(loadLoginEnv()).resolves.toEqual({
      code: "login_env_failed",
      shell: "/bin/bash",
    });
  });

  it("keeps values out of process.env and the status file, and masks secret ones", async () => {
    await loadLoginEnv({ stateDir });
    expect(process.env[MARK]).toBeUndefined();
    expect(readLoginEnvStatus(stateDir)).toEqual({
      code: "login_env_loaded",
      shell: "/bin/bash",
    });
    for (const f of fs.readdirSync(stateDir, { recursive: true }) as string[]) {
      const p = path.join(stateDir, f);
      if (!fs.statSync(p).isFile()) continue;
      const text = fs.readFileSync(p, "utf-8");
      expect(text).not.toContain(VALUE);
      expect(text).not.toContain(SECRET);
    }
    expect(maskSecretValues(`api says ${SECRET}`)).not.toContain(SECRET);
  });

  it("a read that fails drops the old values, so Doctor and commands agree", async () => {
    await loadLoginEnv({ stateDir });
    expect(commandEnv()[MARK]).toBe(VALUE);
    profile("exit 3\n");
    await expect(loadLoginEnv({ stateDir })).resolves.toMatchObject({
      code: "login_env_failed",
    });
    expect(commandEnv()[MARK]).toBeUndefined();
  });

  it("DEN_LOGIN_SHELL=off is login_env_off, not a warning", async () => {
    process.env.DEN_LOGIN_SHELL = "off";
    await expect(loadLoginEnv({ stateDir })).resolves.toEqual({
      code: "login_env_off",
    });
    expect(loginEnvRow(stateDir)!.check).toMatchObject({
      status: "ok",
      code: "login_env_off",
    });
    expect(commandEnv()[MARK]).toBeUndefined();
  });

  it("session launch environment, case 1", async () => {
    await loadLoginEnv();
    expect(commandEnv()[MARK]).toBe(VALUE);
    const r = await rig();
    r.deps.env = { ...process.env, PATH: r.deps.env!.PATH };
    expect({
      code: await cmdAgents(
        ["start", "-w", "north", "--persona", "planner"],
        r.deps,
      ),
      err: r.err,
    }).toEqual({ code: 0, err: [] });
    const env = r.made[0].opts.env;
    expect(env[MARK]).toBeUndefined();
    expect(Object.values(env)).not.toContain(VALUE);
    expect(Object.values(env)).not.toContain(SECRET);
  });
});

describe("issue 2507: the environment by start kind", () => {
  const TOKEN = "OP_SERVICE_ACCOUNT_TOKEN";
  beforeEach(() => {
    profile(
      `export ${MARK}=${VALUE}\nexport PLANTED_TOKEN=${SECRET}\nexport ${TOKEN}=${SECRET}\n`,
    );
  });

  it("start kind unset gets set B", async () => {
    await loadLoginEnv();
    const env = commandEnv();
    expect(env[MARK]).toBe(VALUE);
    expect(env.PLANTED_TOKEN).toBeUndefined();
    expect(env[TOKEN]).toBeUndefined();
  });

  it("start kinds p and a each get their set", async () => {
    await loadLoginEnv();
    const person = asPerson(() => commandEnv());
    expect([person.PLANTED_TOKEN, person[TOKEN]]).toEqual([SECRET, SECRET]);
    const agent = asRequest(
      () => false,
      () => commandEnv(),
    );
    expect([agent[MARK], agent.PLANTED_TOKEN, agent[TOKEN]]).toEqual([
      VALUE,
      undefined,
      undefined,
    ]);
    const proven = asRequest(
      () => true,
      () => commandEnv(),
    );
    expect(proven.PLANTED_TOKEN).toBe(SECRET);
  });

  it("a manifest command gets the set for its start kind", async () => {
    m(readManifest).mockReturnValue({
      name: "repo",
      services: {
        api: {
          commands: {
            local: {
              up: { cmd: `test -n "$${TOKEN}"`, detachable: false },
            },
          },
        },
      },
    });
    await loadLoginEnv();
    expect(await up()).not.toBe(0);
    expect(await asPerson(() => up())).toBe(0);
  });

  it("a health check gets set B for every start kind", async () => {
    await loadLoginEnv();
    const check = (name: string) =>
      asPerson(() => pingShell(`test -n "$${name}"`));
    expect((await check(MARK)).ok).toBe(true);
    expect((await check("PLANTED_TOKEN")).ok).toBe(false);
    expect((await check(TOKEN)).ok).toBe(false);
  });

  it("a restored service keeps its saved start kind", async () => {
    await loadLoginEnv();
    const rec = (address: string) => ({
      address,
      repoName: "repo",
      subsystem: address,
      repoPath: repo,
      logPath: path.join(home, `${address}.log`),
      startedAt: new Date(),
    });
    asPerson(() => registerDaemon(rec("by-person")));
    registerDaemon(rec("by-agent"));
    registerDaemon(rec("unknown"));
    const records = listDaemons();
    expect(records.map((r) => [r.address, r.startedBy ?? null]).sort()).toEqual(
      [
        ["by-agent", null],
        ["by-person", "person"],
        ["unknown", null],
      ],
    );
    const seen: Record<string, string | undefined> = {};
    const exec = byStarter(records, async (_ws, addrs) => {
      for (const a of addrs) seen[a] = commandEnv().PLANTED_TOKEN;
      return 0;
    });
    await asPerson(() => exec("default", ["by-person", "by-agent", "unknown"]));
    expect(seen).toEqual({
      "by-person": SECRET,
      "by-agent": undefined,
      unknown: undefined,
    });
  });

  it("a request's start kind ends with its response", async () => {
    await loadLoginEnv();
    const req = { headers: {} } as never;
    setPrincipal(req, { kind: "person", actor: "person:den" } as never);
    const res = { writableEnded: false };
    const later = (end: boolean) =>
      inPersonRequest(
        req,
        res as never,
        () =>
          new Promise<string | undefined>((resolve) => {
            setImmediate(() => resolve(commandEnv().PLANTED_TOKEN));
            if (end) res.writableEnded = true;
          }),
      );
    expect(await later(false)).toBe(SECRET);
    expect(await later(true)).toBeUndefined();
  });

  it("the two configured name lists apply to set B", async () => {
    m(readAgentsConfig).mockReturnValue({
      envHold: {
        holdSet: true,
        hold: ["PROFILE_*"],
        allowAll: [TOKEN],
      },
    });
    await loadLoginEnv();
    const env = commandEnv();
    expect([env[MARK], env.PLANTED_TOKEN, env[TOKEN]]).toEqual([
      undefined,
      SECRET,
      SECRET,
    ]);
  });

  it("an approved action runs with set B", async () => {
    await loadLoginEnv();
    let seen: unknown = "not run";
    const queue = createApprovalQueue(
      {
        probe: {
          check: () => ({ ok: true, args: {}, summary: "probe" }),
          run: () => {
            seen = [commandEnv()[MARK], commandEnv().PLANTED_TOKEN];
            return { ok: true };
          },
        },
      } as never,
      () => stateDir,
    );
    const asked = queue.request({
      actor: "person:den",
      action: "probe",
      args: {},
      summary: "probe",
    });
    await asPerson(() => queue.decide(asked.id, "allow", "person:den"));
    expect(seen).toEqual([VALUE, undefined]);
  });

  it("a later start replaces the saved start kind", () => {
    const base = {
      address: "x",
      repoName: "repo",
      subsystem: "x",
      repoPath: repo,
      logPath: path.join(home, "x.log"),
      startedAt: new Date(),
    };
    asPerson(() => registerDaemon(base));
    expect(listDaemons()[0].startedBy).toBe("person");
    registerDaemon(base);
    expect(listDaemons()[0].startedBy).toBeUndefined();
  });
});

describe("issue 2507: the other command paths", () => {
  it("setup gets the login environment", async () => {
    m(readManifest).mockReturnValue({
      name: "repo",
      services: {
        api: { commands: { local: { setup: { cmd: `test -n "$${MARK}"` } } } },
      },
    });
    expect((await runSetupHidden(repo, () => {})).code).not.toBe(0);
    await loadLoginEnv();
    expect((await runSetupHidden(repo, () => {})).code).toBe(0);
  });

  it("a command waits for the read that is still running", async () => {
    profile(`sleep 1\nexport ${MARK}=${VALUE}\n`);
    const reading = loadLoginEnv();
    let seen: string | undefined = "not run";
    await streamLifecycleExec(
      {
        resolved: { address: "repo/api" } as ResolvedService,
        cmd: "down",
        env: {},
        emit: () => {},
        end: () => {},
        onClientClose: () => {},
      },
      {
        health: async () => ({}) as never,
        run: () => {
          seen = commandEnv()[MARK];
          return { proc: null, detachable: false, interactive: false } as never;
        },
      },
    );
    await reading;
    expect(seen).toBe(VALUE);
  });
});

describe("issue 2507: the Doctor row", () => {
  it("carries the code and no value", async () => {
    await loadLoginEnv({ stateDir });
    const row = loginEnvRow(stateDir)!;
    expect(row.check).toMatchObject({
      id: "login-env",
      status: "ok",
      code: "login_env_loaded",
    });
    expect(JSON.stringify(row)).not.toContain(VALUE);
    expect(JSON.stringify(row)).not.toContain(SECRET);
  });

  it("says off as soon as the setting is off, whatever the last read said", async () => {
    await loadLoginEnv({ stateDir });
    userYml({ login_env: false });
    expect(loginEnvRow(stateDir)!.check).toMatchObject({
      status: "ok",
      code: "login_env_off",
    });
  });

  it("warns when the profile can't be read", async () => {
    profile("exit 3\n");
    await loadLoginEnv({ stateDir });
    expect(loginEnvRow(stateDir)!.check).toMatchObject({
      status: "warn",
      code: "login_env_failed",
    });
  });
});

describe("issue 2507: the settings", () => {
  it("saves the switch and the names to leave out", () => {
    const user: Record<string, unknown> = {};
    expect(
      patchCliRows(user, {
        command_login_env: false,
        command_login_env_skip: "A_ONE, B_TWO",
      }).ok,
    ).toBe(true);
    expect(user.services).toEqual({
      login_env: false,
      login_env_skip: ["A_ONE", "B_TWO"],
    });
    expect(
      patchCliRows(user, { command_login_env_skip: "NOT-A-NAME" }).ok,
    ).toBe(false);
  });

  it("the re-read answer carries the code and no value", async () => {
    const sent = await new Promise<unknown[]>((resolve) => {
      handleLoginEnvRoute(
        { method: "POST" } as never,
        {} as never,
        "/api/login-env/read",
        {
          isAgent: () => false,
          sendJson: (_res, body) => resolve([body]),
        },
      );
    });
    expect(sent).toEqual([
      { ok: true, code: "login_env_loaded", shell: "/bin/bash" },
    ]);
    expect(JSON.stringify(sent)).not.toContain(VALUE);
    expect(JSON.stringify(sent)).not.toContain(SECRET);
  });

  it("the re-read request checks the caller's role", () => {
    const sent: unknown[][] = [];
    const handled = handleLoginEnvRoute(
      { method: "POST" } as never,
      {} as never,
      "/api/login-env/read",
      {
        isAgent: () => true,
        sendJson: (_res, body, status) => sent.push([body, status]),
      },
    );
    expect(handled).toBe(true);
    expect(sent).toEqual([[{ ok: false, code: "person_only" }, 403]]);
  });
});
