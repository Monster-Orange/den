import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { spawn } from "child_process";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";

const WATCH = path.resolve(
  __dirname,
  "../../../src/ui/server/update-watch.mjs",
);
const NODE = process.execPath;

type Answer = { pid: number; version: string; root?: string } | null;

let tmp: string;
let servers: http.Server[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-watch-moved-"));
  servers = [];
});
afterEach(async () => {
  for (const s of servers) await new Promise<void>((r) => s.close(() => r()));
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function den(answer: () => Answer): Promise<number> {
  const s = http.createServer((_req, res) => {
    const a = answer();
    if (!a) return void res.writeHead(503).end();
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(a));
  });
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return (s.address() as AddressInfo).port;
}

const node = (code: string) => [NODE, "-e", code];
const write = (file: string, body: unknown) =>
  `require("fs").writeFileSync(${JSON.stringify(file)}, ${JSON.stringify(JSON.stringify(body))})`;
const argvTo = (file: string) =>
  `require("fs").writeFileSync(${JSON.stringify(file)}, JSON.stringify(process.argv.slice(1)))`;

const root = () => path.join(tmp, "dist");
const webState = () => path.join(tmp, "web.json");
const moveTo = (port: number) =>
  fs.writeFileSync(webState(), JSON.stringify({ pid: 1, port, root: root() }));

function plan(port: number, over: Record<string, unknown> = {}) {
  fs.mkdirSync(root(), { recursive: true });
  const p = {
    port,
    from: "1.0.0",
    to: "1.1.0",
    fromPid: 1111,
    waitMs: 1500,
    pollMs: 50,
    root: root(),
    backups: [],
    npm: node(write(path.join(tmp, "npm-ran"), 1)),
    restart: node(""),
    webState: webState(),
    stateFile: path.join(tmp, "state.json"),
    restartMarker: { path: path.join(tmp, "restart.json"), marker: {} },
    ...over,
  };
  const file = path.join(tmp, "plan.json");
  fs.writeFileSync(file, JSON.stringify(p));
  return file;
}

const runWatch = (file: string) =>
  new Promise<number | null>((resolve) => {
    const c = spawn(NODE, [WATCH, file], { stdio: "ignore" });
    c.on("exit", (code) => resolve(code));
  });
const state = () =>
  JSON.parse(fs.readFileSync(path.join(tmp, "state.json"), "utf8")) as {
    state: string;
    pid?: number;
  };
const npmRan = () => fs.existsSync(path.join(tmp, "npm-ran"));

describe("the update watcher follows the port Den really uses (issue 3405)", () => {
  it("a port that moves during the update is a good update", async () => {
    const old = await den(() => null);
    const moved = await den(() => ({
      pid: 2222,
      version: "1.1.0",
      root: root(),
    }));
    const file = plan(old);
    moveTo(moved);
    expect(await runWatch(file)).toBe(0);
    expect(state()).toMatchObject({ state: "good", pid: 2222 });
    expect(npmRan()).toBe(false);
  });

  it("a port that moves during the rollback is rolled back", async () => {
    const restarted = path.join(tmp, "restarted");
    const old = await den(() => null);
    const moved = await den(() =>
      fs.existsSync(restarted)
        ? { pid: 3333, version: "1.0.0", root: root() }
        : null,
    );
    const file = plan(old, {
      restart: node(
        `${write(webState(), { pid: 1, port: moved, root: root() })};${write(restarted, 1)}`,
      ),
    });
    expect(await runWatch(file)).toBe(0);
    expect(state()).toMatchObject({ state: "rolled_back", pid: 3333 });
    expect(npmRan()).toBe(true);
  });

  it("the rollback restarts on the port Den moved to, not the old one", async () => {
    const argv = path.join(tmp, "argv.json");
    const old = await den(() => null);
    const moved = await den(() => null);
    const file = plan(old, {
      restart: [...node(argvTo(argv)), "--", "--port", String(old)],
    });
    moveTo(moved);
    await runWatch(file);
    expect(JSON.parse(fs.readFileSync(argv, "utf8"))).toEqual([
      "--port",
      String(moved),
    ]);
  });

  it("a Den that is really down is still rolled back, wherever web.json points", async () => {
    const old = await den(() => null);
    const gone = await den(() => null);
    const file = plan(old);
    moveTo(gone);
    expect(await runWatch(file)).toBe(1);
    expect(state().state).toBe("rollback_failed");
    expect(npmRan()).toBe(true);
  });

  it("another install answering the old port with the new version is not this one", async () => {
    const old = await den(() => ({
      pid: 4444,
      version: "1.1.0",
      root: path.join(tmp, "another"),
    }));
    const file = plan(old);
    expect(await runWatch(file)).toBe(1);
    expect(npmRan()).toBe(true);
  });
});
