import {
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import fs from "fs";
import { execFileSync } from "child_process";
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
import { dropRun } from "../../../../src/projects/worktree-run/store.js";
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

describe("a main checkout that takes 7 seconds to stop", () => {
  it("is running again after the failed start, or the start says it is down", async () => {
    const free = http.createServer();
    await new Promise<void>((k) => free.listen(0, "127.0.0.1", () => k()));
    const port = (free.address() as { port: number }).port;
    await new Promise((k) => free.close(k));
    const stop = path.join(tmp, "stop");
    const web = path.join(tmp, "web.js");
    fs.writeFileSync(
      web,
      `const fs=require("fs");require("http").createServer((q,r)=>r.end("main")).listen(${port},"127.0.0.1");setInterval(()=>{if(fs.existsSync(${JSON.stringify(stop)}))setTimeout(()=>process.exit(0),7000)},100);setTimeout(()=>process.exit(0),50000);`,
    );
    const up = path.join(tmp, "up.js");
    fs.writeFileSync(
      up,
      `require("fs").rmSync(${JSON.stringify(stop)},{force:true});const c=require("child_process").spawn(process.execPath,[${JSON.stringify(web)}],{detached:true,stdio:"ignore"});require("fs").writeFileSync(${JSON.stringify(path.join(main, "run.pid"))},String(c.pid));c.unref();`,
    );
    fs.writeFileSync(
      path.join(main, product().manifestYml),
      `services:\n  repo:\n    commands:\n      local:\n        up: ${JSON.stringify(process.execPath + " " + up)}\n        down: ${JSON.stringify("touch " + stop)}\n    health:\n      local:\n        url: "http://127.0.0.1:${port}/"\n`,
    );
    const answers = () =>
      new Promise<boolean>((k) => {
        http
          .get({ host: "127.0.0.1", port }, (r) => {
            r.resume();
            k(true);
          })
          .on("error", () => k(false));
      });
    execFileSync(process.execPath, [up], { timeout: 10_000 });
    pidIn(main);
    for (let i = 0; i < 50 && !(await answers()); i++)
      await new Promise((k) => setTimeout(k, 100));
    expect(await answers()).toBe(true);
    const r = (await server().start(
      ask(`exec ${process.execPath} -e "setInterval(()=>{},1000)"`),
    )) as { ok: boolean; mainBack?: boolean | null };
    await new Promise((k) => setTimeout(k, 9000));
    pidIn(main);
    const mainUp = await answers();
    expect(r.ok).toBe(false);
    expect(mainUp || r.mainBack === false).toBe(true);
  }, 90000);
});
