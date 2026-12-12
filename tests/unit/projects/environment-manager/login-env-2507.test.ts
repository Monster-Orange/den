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
import { runServiceCommand } from "../../../../src/projects/environment-manager/service-runner.js";
import {
  commandEnv,
  forgetLoginEnv,
  loadLoginEnv,
  loginEnvReady,
  readLoginEnvStatus,
} from "../../../../src/shared/process/login-env.js";
import { readUserConfig } from "../../../../src/shared/den-config.js";
import {
  forgetSecretValues,
  maskSecretValues,
} from "../../../../src/secrets/secret-values.js";
import { loginEnvRow } from "../../../../src/doctor/doctor-login-env.js";
import { patchCliRows } from "../../../../src/shared/settings-cli-rows.js";
import { handleLoginEnvRoute } from "../../../../src/ui/server/login-env-routes.js";
import { cmdAgents } from "../../../../src/ui/cli/agents-command.js";
import { cleanupRigs, rig } from "../../agents/helpers/rig.js";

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
    expect(commandEnv().PLANTED_TOKEN).toBe(SECRET);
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

  it("a started agent does not get a profile-only variable", async () => {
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

  it("an agent can't ask for a re-read", () => {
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
