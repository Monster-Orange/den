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
import net from "net";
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
import {
  endRun,
  startRun,
  sweepRuns,
  type RunDeps,
} from "../../../../src/projects/worktree-run/runs.js";
import { clearSudoShims } from "../../../../src/secrets/sudo-store.js";
import { product } from "../../../../src/shared/product.js";
const m = (f: unknown) => f as jest.MockedFunction<(...a: never[]) => unknown>;
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rev3511-")));
const main = path.join(tmp, "repo"),
  tree = path.join(tmp, "tree");
for (const d of [main, tree]) fs.mkdirSync(d);
const daemon = path.join(tmp, "daemon.js");
fs.writeFileSync(
  daemon,
  `const c=require("child_process").spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{detached:true,stdio:"ignore"});require("fs").writeFileSync("run.pid",String(c.pid));c.unref();`,
);
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const pids: number[] = [];
const setMain = (up: string, down?: string) =>
  fs.writeFileSync(
    path.join(main, product().manifestYml),
    [
      "services:",
      "  repo:",
      "    commands:",
      "      local:",
      `        up: ${JSON.stringify(up)}`,
      ...(down ? [`        down: ${JSON.stringify(down)}`] : []),
      "",
    ].join("\n"),
  );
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

describe("issue 3420: ending a run stops what it started", () => {
  it("CONTROL: no down command: a foreground worktree run is stopped at the hour", async () => {
    setMain("echo main");
    const s = server();
    const r = (await s.start(
      ask(
        `echo $$ > run.pid; exec ${process.execPath} -e "setInterval(()=>{},1000)"`,
      ),
    )) as { ok: boolean };
    expect(r.ok).toBe(true);
    const pid = pidIn(tree);
    expect(alive(pid)).toBe(true);
    t += 3_600_001;
    await s.sweep();
    expect(listRuns()).toEqual([]);
    expect(alive(pid)).toBe(false);
  }, 60000);
  it("main's down exits 1 (it isn't running main): the worktree run still ends at the hour", async () => {
    setMain("echo main", "kill $(cat run.pid)");
    const s = server();
    const r = (await s.start(
      ask(
        `echo $$ > run.pid; exec ${process.execPath} -e "setInterval(()=>{},1000)"`,
      ),
    )) as { ok: boolean };
    expect(r.ok).toBe(true);
    const pid = pidIn(tree);
    t += 3_600_001;
    await s.sweep();
    await s.sweep();
    await s.end("repo/repo");
    expect(alive(pid)).toBe(false);
    expect(listRuns()).toEqual([]);
  }, 60000);
  it("a per-folder daemon (compose up -d / pm2): the worktree run is stopped when it ends", async () => {
    setMain(
      `${process.execPath} ${daemon}`,
      "[ ! -f run.pid ] || kill $(cat run.pid)",
    );
    const s = server();
    const r = (await s.start(ask(`${process.execPath} ${daemon}`))) as {
      ok: boolean;
    };
    expect(r.ok).toBe(true);
    const pid = pidIn(tree);
    const ended = await s.end("repo/repo");
    expect(ended).toMatchObject({ ok: true });
    expect(alive(pid)).toBe(false);
  }, 60000);
  it("keeps the run held while something Den couldn't find still answers", async () => {
    const free = net.createServer();
    await new Promise<void>((k) => free.listen(0, "127.0.0.1", () => k()));
    const { port } = free.address() as net.AddressInfo;
    await new Promise((k) => free.close(k));
    fs.writeFileSync(
      path.join(main, product().manifestYml),
      `services:\n  repo:\n    commands:\n      local:\n        up: "echo main"\n    health:\n      local:\n        url: "http://127.0.0.1:${port}/"\n`,
    );
    const leak = path.join(tmp, "leak.js");
    fs.writeFileSync(
      leak,
      `const c=require("child_process").spawn(process.execPath,["-e","require('http').createServer((q,r)=>r.end()).listen(${port},'127.0.0.1')"],{detached:true,stdio:"ignore",env:{}});require("fs").writeFileSync("run.pid",String(c.pid));c.unref();setInterval(()=>{},1000);`,
    );
    const s = server();
    const r = await s.start(ask(`exec ${process.execPath} ${leak}`));
    expect(r).toMatchObject({ ok: true });
    const pid = pidIn(tree);
    expect((await s.end("repo/repo")).ok).toBe(false);
    expect(listRuns()).toHaveLength(1);
    process.kill(pid);
    expect((await s.end("repo/repo")).ok).toBe(true);
    expect(listRuns()).toEqual([]);
  }, 60000);
  it("a sweep holding an old list doesn't end a newer run", async () => {
    let now = 1000,
      gate = () => {};
    let slow = true;
    const d: RunDeps = {
      now: () => now,
      agentLive: () => true,
      mainRunning: async () => false,
      up: async () => ({ ok: true }),
      down: async () => ({ ok: true }),
      stop: async (r) => {
        if (r.address === "x/x" && slow) {
          slow = false;
          await new Promise<void>((k) => (gate = k));
        }
        return { ok: true };
      },
    };
    await startRun(d, { ...ask("x"), address: "x/x", agent: "x" });
    await startRun(d, { ...ask("x"), agent: "old" });
    now += 3_600_000;
    const sweeping = sweepRuns(d);
    await new Promise((r) => setTimeout(r, 20));
    await endRun(d, "repo/repo");
    expect((await startRun(d, { ...ask("x"), agent: "new" })).ok).toBe(true);
    gate();
    await sweeping;
    expect(listRuns().map((r) => r.agent)).toEqual(["new"]);
    dropRun("x/x");
  });
});
