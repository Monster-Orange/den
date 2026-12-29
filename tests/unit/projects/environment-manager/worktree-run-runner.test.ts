import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import type { ChildProcess } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import type { ResolvedService } from "../../../../src/shared/types/index.js";

jest.mock("../../../../src/projects/environment-manager/catalog.js");
jest.mock("../../../../src/projects/environment-manager/workspaces.js");
jest.mock("../../../../src/sessions/terminal/tabs.js");
jest.mock("../../../../src/sessions/cli-tabs.js");
jest.mock("../../../../src/projects/environment-manager/opctl.js");
jest.mock("../../../../src/shared/process/spawn-streaming.js", () => {
  const actual = jest.requireActual(
    "../../../../src/shared/process/spawn-streaming.js",
  ) as Record<string, unknown>;
  return { ...actual, getServiceLogPath: jest.fn() };
});

import { readCatalog } from "../../../../src/projects/environment-manager/catalog.js";
import {
  getActiveWorkspace,
  getActiveWorkspaces,
  getFocusedWorkspaceName,
  getWorkspaceByName,
  resolveServiceSource,
} from "../../../../src/projects/environment-manager/workspaces.js";
import {
  devOpContainerNames,
  isOpctlAvailable,
  listRunningOpctlContainers,
} from "../../../../src/projects/environment-manager/opctl.js";
import { getServiceLogPath } from "../../../../src/shared/process/spawn-streaming.js";
import {
  findDaemonByAddress,
  runServiceCommand,
  unregisterDaemon,
  type RunCommandOptions,
} from "../../../../src/projects/environment-manager/service-runner.js";
import {
  dropRun,
  saveRun,
} from "../../../../src/projects/worktree-run/store.js";
import { product } from "../../../../src/shared/product.js";

const mocked = <T extends (...args: never[]) => unknown>(f: T) =>
  f as unknown as jest.MockedFunction<T>;

const tmp = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), "den-wt-run-")),
);
const main = path.join(tmp, "repo");
const tree = path.join(tmp, "tree");
for (const dir of [main, tree]) fs.mkdirSync(dir);

const manifest = (secrets: string) =>
  [
    "services:",
    "  repo:",
    "    secret_env:",
    secrets,
    "    commands:",
    "      local:",
    "        up: echo main-up",
    "",
  ].join("\n");

fs.writeFileSync(
  path.join(main, product().manifestYml),
  manifest("      TOKEN: v/main/token"),
);
fs.writeFileSync(
  path.join(tree, product().manifestYml),
  manifest("      TOKEN: v/other/token\n      EXTRA: v/other/extra"),
);

const resolved: ResolvedService = {
  address: "repo/repo",
  repoName: "repo",
  subsystem: "repo",
  repoPath: main,
  branch: null,
  mode: "dev-managed",
};

const procs: ChildProcess[] = [];

function run(
  command: string,
  extra: Partial<RunCommandOptions> = {},
): Promise<{ code: number; out: string }> {
  return new Promise((done) => {
    const lines: string[] = [];
    let settled = false;
    const finish = (code: number) => {
      if (settled) return;
      settled = true;
      setTimeout(() => done({ code, out: lines.join("\n") }), 300);
    };
    const r = runServiceCommand({
      address: "repo/repo",
      command,
      onLine: (l) => void lines.push(l),
      onClose: finish,
      onServiceExit: finish,
      secretEnv: { TOKEN: "main-token", EXTRA: "other-extra" },
      ...extra,
    });
    procs.push(r.proc);
  });
}

beforeEach(() => {
  const ws = { name: "p", config: { services: { "repo/repo": {} } } };
  mocked(readCatalog).mockReturnValue({} as never);
  mocked(getActiveWorkspace).mockReturnValue(ws as never);
  mocked(getWorkspaceByName).mockReturnValue(ws as never);
  mocked(getActiveWorkspaces).mockReturnValue([ws] as never);
  mocked(getFocusedWorkspaceName).mockReturnValue("p");
  mocked(resolveServiceSource).mockReturnValue(resolved);
  mocked(devOpContainerNames).mockReturnValue([]);
  mocked(isOpctlAvailable).mockReturnValue(false);
  mocked(listRunningOpctlContainers).mockReturnValue([]);
  mocked(getServiceLogPath).mockReturnValue(path.join(tmp, "log"));
});

afterEach(() => {
  dropRun("repo/repo");
  unregisterDaemon("repo/repo");
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("issue 3420: running a service's up from a worktree", () => {
  it("runs the given command in the worktree folder", async () => {
    const out = path.join(tmp, "where");
    await run("up", {
      folder: { dir: tree, command: `pwd > ${out}` },
    });
    expect(fs.readFileSync(out, "utf-8").trim()).toBe(tree);
    expect(findDaemonByAddress("repo/repo")?.repoPath ?? main).toBe(main);
  });

  it("gives it only the main checkout's secrets, whatever the branch names", async () => {
    const out = path.join(tmp, "env");
    delete process.env["EXTRA"];
    await run("up", {
      folder: {
        dir: tree,
        command: `echo "$TOKEN|\${EXTRA-none}" > ${out}`,
      },
    });
    expect(fs.readFileSync(out, "utf-8").trim()).toBe("main-token|none");
  });

  it("refuses up, down and restart while a worktree run holds it", async () => {
    saveRun({
      id: "r1",
      address: "repo/repo",
      workspace: "p",
      agent: "a-1",
      dir: tree,
      branch: "w/feature",
      command: "echo x",
      startedAt: 0,
      endsAt: Date.now() + 60_000,
      mainRan: false,
    });
    for (const command of ["up", "down", "restart"]) {
      const r = await run(command);
      expect(r.code).toBe(1);
      expect(r.out).toContain("a-1");
    }
    const own = await run("down", { ownRun: "r1" });
    expect(own.out).not.toContain("a-1");
  });

  it("stops the command's child processes when the run is ended", async () => {
    const pidFile = path.join(tmp, "child");
    const child = `node -e "setInterval(()=>{},1000)"`;
    await new Promise<void>((done) => {
      const r = runServiceCommand({
        address: "repo/repo",
        command: "up",
        onLine: () => {},
        onClose: () => {},
        secretEnv: { TOKEN: "t" },
        folder: {
          dir: tree,
          command: `${child} & echo $! > ${pidFile}; wait`,
        },
      });
      procs.push(r.proc);
      setTimeout(done, 1500);
    });
    const pid = Number(fs.readFileSync(pidFile, "utf-8"));
    expect(pid).toBeGreaterThan(1);
    expect(() => process.kill(pid, 0)).not.toThrow();
    await run("down");
    await new Promise((r) => setTimeout(r, 500));
    expect(() => process.kill(pid, 0)).toThrow();
  }, 30_000);
});
