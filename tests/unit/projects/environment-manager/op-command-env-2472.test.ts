import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { execFileSync } from "child_process";
import { EventEmitter } from "events";
import fs from "fs";
import os from "os";
import path from "path";
import type { ChildProcess } from "child_process";
import type { ResolvedService } from "../../../../src/shared/types/index.js";

jest.mock("../../../../src/projects/manifest/read-manifest.js");
jest.mock("../../../../src/projects/environment-manager/catalog.js");
jest.mock("../../../../src/projects/environment-manager/workspaces.js");
jest.mock("../../../../src/shared/process/spawn-streaming.js");
jest.mock("../../../../src/shared/den-config.js");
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
} from "../../../../src/projects/environment-manager/workspaces.js";
import {
  getServiceLogPath,
  spawnStreaming,
} from "../../../../src/shared/process/spawn-streaming.js";
import {
  readDenConfig,
  readUserConfig,
} from "../../../../src/shared/den-config.js";
import { openTab, shellQuote } from "../../../../src/sessions/terminal/tabs.js";
import {
  devOpContainerNames,
  forceStopOpctlContainers,
  listRunningOpctlContainers,
} from "../../../../src/projects/environment-manager/opctl.js";
import { pingShell } from "../../../../src/projects/environment-manager/health.js";
import { runServiceCommand } from "../../../../src/projects/environment-manager/service-runner.js";
import {
  withCommandOp,
  withoutAddedOp,
} from "../../../../src/secrets/command-op.js";
import { manifestOpCheck } from "../../../../src/doctor/doctor-op-access.js";
import { callTool } from "../../../../src/mcp/tools.js";
import { createLogRing } from "../../../../src/logs-audit/log-ring.js";
import {
  forgetSecretValues,
  maskSecretValues,
} from "../../../../src/secrets/secret-values.js";

const TOKEN = "fake-ops-token-2472-cccccccccccccccc";
const VAR = "OP_SERVICE_ACCOUNT_TOKEN";
const m = <T>(f: T) => f as unknown as jest.Mock;
const saved = { ...process.env };
let dir = "";

const resolved: ResolvedService = {
  address: "repo/api",
  repoName: "repo",
  subsystem: "api",
  repoPath: "/repos/repo",
  branch: null,
  mode: "dev-managed",
};

function configured(on: boolean) {
  const file = path.join(dir, "token");
  fs.writeFileSync(file, `${TOKEN}\n`, { mode: 0o600 });
  m(readUserConfig).mockReturnValue(
    on ? { secrets: { onepassword: { token: `file:${file}` } } } : {},
  );
}

function setEnv(next: NodeJS.ProcessEnv) {
  for (const k of Object.keys(process.env)) delete process.env[k];
  Object.assign(process.env, next);
}

beforeEach(() => {
  jest.resetAllMocks();
  forgetSecretValues();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-op-cmd-2472-"));
  const out = path.join(dir, "got");
  fs.writeFileSync(
    path.join(dir, "op"),
    ["#!/bin/sh", `printf %s "$${VAR}" > "${out}"`, ""].join("\n"),
    { mode: 0o755 },
  );
  // What launchd gives a job, and nothing a login shell adds.
  setEnv({
    PATH: `${dir}:/usr/bin:/bin`,
    HOME: dir,
    USER: "u",
    LOGNAME: "u",
    DEN_DAEMONS_FILE: path.join(dir, "daemons.json"),
  });
  m(readDenConfig).mockReturnValue({});
  m(readCatalog).mockReturnValue({ repo: { gh: "x/repo" } });
  const ws = {
    name: "default",
    config: { services: { "repo/api": { mode: "dev-managed" } } },
  };
  m(getActiveWorkspace).mockReturnValue(ws);
  m(getWorkspaceByName).mockImplementation((n) =>
    n === "default" ? ws : null,
  );
  m(getFocusedWorkspaceName).mockReturnValue("default");
  m(getActiveWorkspaces).mockReturnValue(["default"]);
  m(resolveServiceSource).mockReturnValue(resolved);
  m(listRunningOpctlContainers).mockReturnValue([]);
  m(devOpContainerNames).mockReturnValue([]);
  m(forceStopOpctlContainers).mockReturnValue({ stopped: [], failed: [] });
  m(shellQuote).mockImplementation((v) => `'${v}'`);
  m(openTab).mockReturnValue({ terminalApp: "iterm2", tabId: "tab-1" });
  m(getServiceLogPath).mockReturnValue(path.join(dir, "api.log"));
  m(readManifest).mockReturnValue({
    name: "repo",
    services: {
      api: { commands: { local: { up: "op whoami", down: "op whoami" } } },
    },
  });
  m(spawnStreaming).mockImplementation((...a: unknown[]) => {
    execFileSync("/bin/sh", ["-c", a[0] as string], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      env: a[2] as NodeJS.ProcessEnv,
    });
    (a[4] as (c: number) => void)(0);
    return new EventEmitter() as unknown as ChildProcess;
  });
});

afterEach(() => {
  setEnv(saved);
  fs.rmSync(dir, { recursive: true, force: true });
});

async function run(command: string, runtime: "daemon" | "tab" = "daemon") {
  const lines: string[] = [];
  await new Promise<number>((done) =>
    runServiceCommand({
      address: "repo/api",
      command,
      runtime,
      onLine: (l) => lines.push(l),
      onClose: done,
    }),
  );
  return lines;
}

const got = () => fs.readFileSync(path.join(dir, "got"), "utf-8");

describe("issue 2472: manifest commands Den runs", () => {
  it.each(["up", "down", "restart"])(
    "%s gets the saved token under a launchd-style env",
    async (command) => {
      configured(true);
      const lines = await run(command);
      expect(got()).toBe(TOKEN);
      for (const call of m(spawnStreaming).mock.calls)
        expect(call[0]).not.toContain(TOKEN);
      expect(lines.join("\n")).not.toContain(TOKEN);
      expect(process.env[VAR]).toBeUndefined();
    },
  );

  it("with no token configured the command gets none", async () => {
    configured(false);
    await run("up");
    expect(got()).toBe("");
  });

  it("a command that echoes the token is masked", async () => {
    configured(true);
    await run("up");
    expect(maskSecretValues(`x ${TOKEN} y`)).not.toContain(TOKEN);
  });

  it("a tab's environment never holds it", async () => {
    configured(true);
    await run("up", "tab");
    expect(openTab).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(m(openTab).mock.calls)).not.toContain(TOKEN);
  });

  it("a manifest's shell check gets it too", async () => {
    configured(true);
    await pingShell("op whoami");
    expect(got()).toBe(TOKEN);
  });

  it("what Den added is taken out again before Compose", () => {
    configured(true);
    const child = withCommandOp({ PATH: "/bin" });
    expect(child[VAR]).toBe(TOKEN);
    expect(JSON.stringify(withoutAddedOp(child))).not.toContain(TOKEN);
    expect(withoutAddedOp({ [VAR]: "your-own" })[VAR]).toBe("your-own");
  });
});

const service = (name: string, up: string) => ({
  address: `repo/${name}`,
  service: name,
  manifest: {
    name: "repo",
    services: { [name]: { commands: { local: { up } } } },
  },
});

describe("issue 2472: doctor, manifest commands that use op", () => {
  const services = [
    service("api", "op run -- marker-x"),
    service("web", "make stop "),
  ];

  it("warns with a code and names the service, with no token", () => {
    configured(false);
    const row = manifestOpCheck(services, process.env);
    expect(row).toMatchObject({
      id: "manifest-1password",
      status: "warn",
      code: "no_token",
      settings: "/settings#cli.op_token",
    });
    expect(row.detail).toContain("repo/api");
    expect(row.detail).not.toContain("repo/web");
    expect(row.detail).not.toContain("marker-x");
  });

  it("is ok once configured, naming the source kind and no value", () => {
    configured(true);
    const row = manifestOpCheck(services, process.env);
    expect(row).toMatchObject({ status: "ok", code: "ok" });
    expect(row.detail).toContain("file");
    expect(row.detail).not.toContain(TOKEN);
    expect(row.detail).not.toContain(dir);
  });
});

describe("issue 2472: an agent can't read the token back", () => {
  const OPS = `ops_${"a1B2".repeat(12)}`;
  const reading = (line: string) => ({
    baseUrl: "http://localhost:7777",
    get: async () => ({ ok: true, lines: [line], held: { details: line } }),
    stream: async () => ({ lines: [line] }),
  });
  const cfg = {
    actions: [],
    runTestsEnvs: ["local" as const],
    logsRemote: false,
    approvals: true,
  };

  it.each([
    ["logs_search", { q: "x", targets: ["repo/api"] }],
    ["logs_tail", { repo: "repo", service: "api" }],
    ["services", {}],
  ])("%s redacts it, with nothing remembered", async (tool, args) => {
    const r = await callTool(tool, args, {
      api: reading(`out ${OPS} end`) as never,
      cfg,
      cli: "den",
    });
    expect(r.text).not.toContain(OPS);
  });

  it("approval_check redacts it from a held action's details", async () => {
    const r = await callTool(
      "approval_check",
      { id: "abcdefgh12345678" },
      { api: reading(`held-marker ${OPS}`) as never, cfg, cli: "den" },
    );
    expect(r.text).toContain("held-marker");
    expect(r.text).not.toContain(OPS);
  });

  it("the server's log ring drops it", () => {
    const ring = createLogRing(5);
    ring.push("info", `out ${OPS} end`);
    expect(JSON.stringify(ring.history())).not.toContain(OPS);
  });
});
