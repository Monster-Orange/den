import {
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import fs from "fs";
import os from "os";
import http from "http";
import path from "path";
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
import * as W from "../../../../src/projects/environment-manager/workspaces.js";
import * as O from "../../../../src/projects/environment-manager/opctl.js";
import { getServiceLogPath } from "../../../../src/shared/process/spawn-streaming.js";
import { unregisterDaemon } from "../../../../src/projects/environment-manager/service-runner.js";
import {
  dropRun,
  listRuns,
} from "../../../../src/projects/worktree-run/store.js";
import { worktreeServer } from "../../../../src/projects/worktree-run/server.js";
import { clearSudoShims } from "../../../../src/secrets/sudo-store.js";
import { product } from "../../../../src/shared/product.js";
const m = (f: unknown) => f as jest.MockedFunction<(...a: never[]) => unknown>;
const tmp = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), "rev3511b-")),
);
const main = path.join(tmp, "repo"),
  tree = path.join(tmp, "tree");
for (const d of [main, tree]) fs.mkdirSync(d);
const daemon = path.join(tmp, "daemon.js");
fs.writeFileSync(
  daemon,
  `const c=require("child_process").spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{detached:true,stdio:"ignore"});require("fs").writeFileSync("run.pid",String(c.pid));c.unref();`,
);
const pids: number[] = [];
let t = Date.now();
const server = () =>
  worktreeServer({
    urlFor: () => null,
    env: () => ({}),
    prewarm: () => {},
    endedAgents: async () => new Map(),
    now: () => t,
  });
const ask = (command: string) => ({
  address: "repo/repo",
  workspace: "p",
  agent: "a-1",
  dir: tree,
  branch: "f",
  command,
});
beforeEach(() => {
  t = Date.now();
  for (const d of [main, tree])
    fs.rmSync(path.join(d, "run.pid"), { force: true });
  dropRun("repo/repo");
  unregisterDaemon("repo/repo");
  const ws = { name: "p", config: { services: { "repo/repo": {} } } };
  m(readCatalog).mockReturnValue({} as never);
  m(W.getActiveWorkspace).mockReturnValue(ws as never);
  m(W.getWorkspaceByName).mockReturnValue(ws as never);
  m(W.getActiveWorkspaces).mockReturnValue([ws] as never);
  m(W.getFocusedWorkspaceName).mockReturnValue("p" as never);
  m(W.resolveServiceSource).mockReturnValue({
    address: "repo/repo",
    repoName: "repo",
    subsystem: "repo",
    repoPath: main,
    branch: null,
    mode: "dev-managed",
  } as never);
  m(O.devOpContainerNames).mockReturnValue([] as never);
  m(O.isOpctlAvailable).mockReturnValue(false as never);
  m(O.listRunningOpctlContainers).mockReturnValue([] as never);
  m(getServiceLogPath).mockReturnValue(path.join(tmp, "log") as never);
});
afterAll(() => clearSudoShims());
afterAll(() => {
  for (const p of pids)
    try {
      process.kill(p);
    } catch {
      /**/
    }
  fs.rmSync(tmp, { recursive: true, force: true });
});
const pidIn = (d: string) => {
  const p = Number(fs.readFileSync(path.join(d, "run.pid"), "utf-8"));
  pids.push(p);
  return p;
};

describe("a service Den did not start answers the health check", () => {
  it("the worktree's code really runs, or the start says it failed", async () => {
    const srv = http.createServer((_q, r) => r.end("main"));
    await new Promise<void>((k) => srv.listen(0, "127.0.0.1", () => k()));
    const port = (srv.address() as { port: number }).port;
    fs.writeFileSync(
      path.join(main, product().manifestYml),
      `services:\n  repo:\n    commands:\n      local:\n        up: "echo main"\n    health:\n      local:\n        url: "http://127.0.0.1:${port}/"\n`,
    );
    try {
      const r = (await server().start(
        ask(
          `echo $$ > run.pid; exec ${process.execPath} -e "setInterval(()=>{},1000)"`,
        ),
      )) as { ok: boolean };
      const ran = fs.existsSync(path.join(tree, "run.pid"));
      if (ran) pidIn(tree);
      console.log(JSON.stringify({ r, ran, runs: listRuns() }));
      expect(r.ok).toBe(ran);
    } finally {
      srv.close();
    }
  }, 60000);
});
