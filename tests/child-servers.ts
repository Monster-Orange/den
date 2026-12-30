import {
  execFileSync,
  spawn,
  type ChildProcess,
  type SpawnOptions,
} from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { isTmpDir, resolveOn, sentinelDir, withSentinel } from "./sentinel.js";
import { boxOwnPort } from "@monster-orange/den/pw-guard";
import { connectHost } from "../src/sessions/client.js";
import { sessionPaths } from "../src/sessions/paths.js";

const REGISTRY_DIR = path.join(os.tmpdir(), "den-test-children");
const STATE_DIRS = new Map<number, string>();
const recordOf = (pgid: number): string =>
  path.join(REGISTRY_DIR, `${pgid}.json`);

function killGroup(pgid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pgid, signal);
  } catch {
    /* empty */
  }
}

const SERVER_FAKES: Record<string, string> = {
  gh: "#!/bin/sh\n# A test server's gh (child-servers.ts): not signed in.\nexit 1\n",
  sudo: "#!/bin/sh\n# A test server's sudo (child-servers.ts): a password is needed.\nexit 1\n",
};

function serverFakesDir(): string | null {
  const dir = sentinelDir();
  if (!dir) return null;
  const fakes = path.join(path.dirname(dir), "server-fakes");
  if (!fs.existsSync(path.join(fakes, "sudo"))) {
    fs.mkdirSync(fakes, { recursive: true });
    for (const [name, body] of Object.entries(SERVER_FAKES))
      fs.writeFileSync(path.join(fakes, name), body, { mode: 0o755 });
  }
  return fakes;
}

export function serverEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const fakes = serverFakesDir();
  if (!fakes) return env;
  const out: NodeJS.ProcessEnv = { ...env };
  const parts = (env.PATH ?? "/usr/bin:/bin")
    .split(path.delimiter)
    .filter(Boolean);
  const real = Object.keys(SERVER_FAKES).some((n) => {
    const f = resolveOn(n, parts);
    return f !== null && !isTmpDir(path.dirname(f));
  });
  if (real && !parts.includes(fakes)) {
    let i = 0;
    while (i < parts.length && isTmpDir(parts[i]!)) i++;
    parts.splice(i, 0, fakes);
    out.PATH = parts.join(path.delimiter);
  }
  out.PATH = withSentinel(out.PATH);
  if (out.PATH === undefined) delete out.PATH;
  const sentinelSudo = path.join(sentinelDir()!, "sudo");
  if (!out.DEN_SYSTEM_SUDO || out.DEN_SYSTEM_SUDO === sentinelSudo)
    out.DEN_SYSTEM_SUDO = path.join(fakes, "sudo");
  return out;
}

export function spawnServer(
  cmd: string,
  args: string[],
  opts: SpawnOptions,
  marker: string = args[args.length - 1] ?? cmd,
): ChildProcess {
  const env = serverEnv(opts.env ?? process.env);
  const child = spawn(cmd, args, { ...opts, env, detached: true });
  const state = stateDirOf(env);
  if (child.pid && state) STATE_DIRS.set(child.pid, state);
  if (child.pid) {
    fs.mkdirSync(REGISTRY_DIR, { recursive: true });
    fs.writeFileSync(
      recordOf(child.pid),
      JSON.stringify({
        pgid: child.pid,
        run: process.env.DEN_TEST_RUN ?? "",
        owner: process.pid,
        marker,
      }),
    );
  }
  return child;
}

export function groupAlive(pgid: number): boolean {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

export async function stopServer(
  child: ChildProcess | undefined,
  graceMs = 5_000,
): Promise<void> {
  const pgid = child?.pid;
  if (!pgid) return;
  killGroup(pgid, "SIGTERM");
  const deadline = Date.now() + graceMs;
  while (groupAlive(pgid) && Date.now() < deadline)
    await new Promise((r) => setTimeout(r, 50));
  if (groupAlive(pgid)) {
    killGroup(pgid, "SIGKILL");
    await goneWithin(
      () => groupAlive(pgid),
      () => `process group ${pgid} (${describeGroup(pgid)})`,
    );
  }
  try {
    await stopSessionHost(STATE_DIRS.get(pgid), graceMs);
  } finally {
    STATE_DIRS.delete(pgid);
    forgetServer(child);
  }
}

export function describeGroup(pgid: number): string {
  try {
    const out = execFileSync("ps", ["-axo", "pid=,pgid=,command="], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      encoding: "utf-8",
      maxBuffer: 32 << 20,
    });
    const rows = out
      .split("\n")
      .map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/))
      .filter((m): m is RegExpMatchArray => !!m && Number(m[2]) === pgid)
      .map((m) => `${m[1]} ${m[3]}`);
    return rows.length ? rows.join("; ") : "no process listed";
  } catch {
    return "ps not available";
  }
}

async function goneWithin(
  alive: () => boolean,
  what: () => string,
  ms = 5_000,
): Promise<void> {
  const deadline = Date.now() + ms;
  while (alive() && Date.now() < deadline)
    await new Promise((r) => setTimeout(r, 10));
  if (alive())
    throw new Error(
      `stopServer: ${what()} was still there ${ms} ms after SIGKILL`,
    );
}

function stateDirOf(env: NodeJS.ProcessEnv): string | null {
  const dir = env.DEN_HOME || (env.HOME ? path.join(env.HOME, ".den") : "");
  return dir && isTmpDir(path.resolve(dir)) ? path.resolve(dir) : null;
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function stopSessionHost(
  stateDir: string | undefined,
  graceMs: number,
): Promise<void> {
  const socket = stateDir ? sessionPaths(stateDir).socket : "";
  if (!socket || !fs.existsSync(socket)) return;
  let pid = 0;
  let timer: NodeJS.Timeout | undefined;
  const connecting = connectHost(socket);
  try {
    const c = await Promise.race([
      connecting,
      new Promise<never>((_, no) => {
        timer = setTimeout(() => no(new Error("no answer in 2 s")), 2_000);
      }),
    ]);
    pid = c.hostPid;
    await c.shutdown().catch(() => undefined);
    c.close();
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ECONNREFUSED" || code === "ENOENT") return;
    connecting.then((c) => c.close()).catch(() => undefined);
    throw new Error(
      `stopServer: the session host of ${stateDir} did not answer (${(e as Error).message}); it would outlive its folder`,
    );
  } finally {
    clearTimeout(timer);
  }
  if (!pid) return;
  const deadline = Date.now() + graceMs;
  while (pidAlive(pid) && Date.now() < deadline)
    await new Promise((r) => setTimeout(r, 50));
  if (!pidAlive(pid)) return;
  console.warn(
    `stopServer: the session host of ${stateDir} (pid ${pid}) was still running ${graceMs} ms after its shutdown; sending SIGKILL`,
  );
  try {
    process.kill(pid, "SIGKILL");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ESRCH") return;
    throw new Error(
      `stopServer: could not SIGKILL the session host of ${stateDir} (pid ${pid}): ${(e as Error).message}`,
    );
  }
  await goneWithin(
    () => pidAlive(pid),
    () => `the session host of ${stateDir} (${describeGroup(pid)})`,
  );
}

export function forgetServer(child: ChildProcess | undefined): void {
  if (!child?.pid) return;
  try {
    fs.unlinkSync(recordOf(child.pid));
  } catch {
    /* empty */
  }
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "localhost", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });
}

function serverInfo(
  port: number,
): Promise<{ code: number; body: Record<string, unknown> | null } | null> {
  return new Promise((resolve) => {
    const req = http.get(
      { host: "localhost", port, path: "/api/server-info", timeout: 2_000 },
      (res) => {
        let text = "";
        res.setEncoding("utf-8");
        res.on("data", (d: string) => (text += d));
        res.on("end", () => {
          let body: Record<string, unknown> | null = null;
          try {
            body = JSON.parse(text) as Record<string, unknown>;
          } catch {
            /* empty */
          }
          resolve({ code: res.statusCode ?? 0, body });
        });
      },
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(null));
  });
}

const real = (p: string): string => {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};

export interface StartedServer {
  server: ChildProcess;
  port: number;
  out: () => string;
}

export function serverGateEnv(
  env: NodeJS.ProcessEnv,
  shared: string | undefined = process.env.DEN_GATE_DIR,
): { env: NodeJS.ProcessEnv; cleanup: () => void } {
  const now = env.DEN_GATE_DIR;
  if (now && shared && path.resolve(now) !== path.resolve(shared))
    return { env, cleanup: () => {} };
  const own = fs.mkdtempSync(path.join(os.tmpdir(), "den-srv-gates-"));
  return {
    env: { ...env, DEN_GATE_DIR: own },
    cleanup: () => fs.rmSync(own, { recursive: true, force: true }),
  };
}

function fileSize(file: string): number {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

function readFrom(file: string, from: number): string {
  try {
    const buf = fs.readFileSync(file);
    return buf.subarray(from).toString();
  } catch {
    return "";
  }
}

function markServerAgentStarted(env: NodeJS.ProcessEnv | undefined): void {
  const home = env?.HOME ? path.join(env.HOME, ".acme") : undefined;
  for (const state of [env?.ACME_HOME, env?.DEN_HOME, home]) {
    if (!state) continue;
    const under = path.relative(fs.realpathSync(os.tmpdir()), real(state));
    if (under.startsWith("..") || path.isAbsolute(under)) continue;
    const file = path.join(state, "server-agent", "started");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "1\n");
  }
}

export async function startDenServer(
  cmd: string,
  args: string[],
  opts: SpawnOptions,
  o: {
    root?: string;
    timeoutMs?: number;
    tries?: number;
    pickPort?: () => Promise<number>;
    logFile?: string;
    edgeSettled?: boolean;
    serverAgent?: "never" | "started";
  } = {},
): Promise<StartedServer> {
  if (o.serverAgent !== "never" && opts.env?.DEN_TEST_INSTALL !== "1")
    markServerAgentStarted(opts.env);
  const root = o.root ?? opts.env?.DEN_ROOT ?? String(opts.cwd ?? "");
  if (!root) throw new Error("startDenServer: no root to know it by");
  const want = real(root);
  const tries = o.tries ?? 3;
  let log = "";
  for (let attempt = 1; attempt <= tries; attempt++) {
    const port = await (o.pickPort ?? freePort)();
    let piped = "";
    const from = o.logFile ? fileSize(o.logFile) : 0;
    const out = (): string => (o.logFile ? readFrom(o.logFile, from) : piped);
    let exited = false;
    let how = "";
    const gates = serverGateEnv(opts.env ?? process.env);
    const server = spawnServer(cmd, args, {
      stdio: ["ignore", "pipe", "pipe"],
      ...opts,
      env: { ...gates.env, PORT: String(port) },
    });
    server.once("exit", gates.cleanup);
    server.stdout?.on("data", (d: Buffer) => (piped += d.toString()));
    server.stderr?.on("data", (d: Buffer) => (piped += d.toString()));
    server.once("exit", (code, signal) => {
      exited = true;
      how = signal ? ` (signal ${signal})` : ` (exit code ${code})`;
    });
    const waitMs = o.timeoutMs ?? 20_000;
    const deadline = Date.now() + waitMs;
    let foreign = false;
    let unsettled = false;
    while (!exited && Date.now() < deadline) {
      const info = await serverInfo(port);
      if (info?.code === 200) {
        const r = info.body?.root;
        if (typeof r === "string" && real(r) === want) {
          if (o.edgeSettled !== false && info.body?.edgeSettled === false) {
            unsettled = true;
            await new Promise((r) => setTimeout(r, 200));
            continue;
          }
          boxOwnPort(port);
          return { server, port, out };
        }
        foreign = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    const ended = exited;
    await stopServer(server);
    const said = out();
    const shown = o.logFile
      ? said.trimEnd().split("\n").slice(-40).join("\n") + "\n"
      : said;
    log += `\n--- try ${attempt} on port ${port}: ${
      foreign
        ? "another server answered"
        : ended
          ? `it exited${how}`
          : unsettled
            ? `its edge start never settled within ${waitMs / 1000} s`
            : `it never answered within ${waitMs / 1000} s`
    }\n${shown}`;
    const portTaken = foreign || /EADDRINUSE|is already in use/.test(said);
    if (!portTaken) break;
  }
  throw new Error(`the test's server did not start:${log}`);
}
