import type { ChildProcess } from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as net from "net";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import { denAuth } from "./den-auth.js";
import { boxOwnPort } from "@monster-orange/den/pw-guard";
import { spawnServer, stopServer } from "../../../child-servers.js";

export const ENGINE = path.resolve(__dirname, "../../../..");

export interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

export interface FrameServer {
  port: number;
  base: string;
  tmp: string;
  engine: string;
  log(): string;
  req(
    method: string,
    p: string,
    opts?: { headers?: Record<string, string>; body?: string },
  ): Promise<Reply>;
  bumpEngine(version: string): void;
  stop(): Promise<void>;
  start(): Promise<void>;
}

export async function freePort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "localhost", r));
  const p = (s.address() as AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

function write(file: string, content: string, mode?: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, mode ? { mode } : undefined);
}

export async function startFrameServer(
  opts: {
    prefix?: string;
    denConfig?: string;
    shims?: Record<string, string>;
    pickPort?: () => Promise<number>;
  } = {},
): Promise<FrameServer> {
  const tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), opts.prefix ?? "den-frame-")),
  );
  const engine = path.join(tmp, "engine");
  fs.mkdirSync(engine);
  for (const e of fs.readdirSync(ENGINE)) {
    if (e === "package.json" || e === ".git") continue;
    fs.symlinkSync(path.join(ENGINE, e), path.join(engine, e));
  }
  fs.copyFileSync(
    path.join(ENGINE, "package.json"),
    path.join(engine, "package.json"),
  );
  const root = path.join(tmp, "dist");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(root, "config", "den.yml"),
    opts.denConfig ?? "environments: [local]\nfeatures: { verify: true }\n",
  );
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  const shim = path.join(tmp, "shim");
  for (const tool of [
    "docker",
    "op",
    "doppler",
    "mkcert",
    "aws",
    "opctl",
    "gh",
    "launchctl",
    "sudo",
  ])
    write(
      path.join(shim, tool),
      opts.shims?.[tool] ??
        `#!/bin/sh\necho "${tool}: not here (test shim)" >&2\nexit 1\n`,
      0o755,
    );
  const home = path.join(tmp, "home");
  fs.mkdirSync(home, { recursive: true });
  const pickPort = opts.pickPort ?? freePort;
  let port = await pickPort();
  const env: NodeJS.ProcessEnv = {
    HOME: home,
    PATH: `${shim}:${process.env.PATH ?? "/usr/bin:/bin"}`,
    DEN_SYSTEM_SUDO: path.join(shim, "sudo"),
    DEN_ROOT: root,
    DEN_ENGINE_ROOT: engine,
    DEN_HOME: path.join(tmp, "den-home"),
    DEN_NO_OPEN: "1",
    DEN_DEBUG_ROUTES: "1",
    PORT: String(port),
    LANG: "C",
  };
  let out = "";
  let proc: ChildProcess | null = null;

  const req: FrameServer["req"] = (method, p, o = {}) =>
    new Promise((resolve, reject) => {
      const r = http.request(
        {
          host: "localhost",
          port,
          path: p,
          method,
          headers:
            method === "GET" || method === "HEAD"
              ? o.headers
              : { ...denAuth(path.join(tmp, "den-home")), ...o.headers },
          agent: false,
          timeout: 15_000,
        },
        (res) => {
          if (String(res.headers["content-type"]).includes("event-stream")) {
            res.destroy();
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: "",
            });
            return;
          }
          let body = "";
          res.on("data", (d: Buffer) => (body += d.toString()));
          res.on("end", () =>
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body,
            }),
          );
        },
      );
      r.on("error", reject);
      r.on("timeout", () => r.destroy(new Error(`timeout: ${method} ${p}`)));
      if (o.body !== undefined) r.write(o.body);
      r.end();
    });

  const launch = async (): Promise<string | null> => {
    const from = out.length;
    let ended = "";
    const p = spawnServer(
      path.join(ENGINE, "node_modules", ".bin", "tsx"),
      [path.join(ENGINE, "src", "ui", "server", "index.ts")],
      { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] },
    );
    proc = p;
    p.stdout!.on("data", (d: Buffer) => (out += d.toString()));
    p.stderr!.on("data", (d: Buffer) => (out += d.toString()));
    p.once("close", (code, signal) => {
      ended = `it exited (${signal ?? `exit code ${code}`})`;
    });
    const deadline = Date.now() + 25_000;
    while (!ended && Date.now() <= deadline) {
      try {
        const up = (await req("GET", "/api/server-info")).status === 200;
        if (up && !ended) {
          boxOwnPort(port);
          return null;
        }
      } catch {
        /* empty */
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    return `server did not start on port ${port}: ${ended || "it never answered"}\n${out.slice(from)}`;
  };

  const start = async (tries = 1): Promise<void> => {
    for (let left = tries; ; left--) {
      const why = await launch();
      if (why === null) return;
      await stop();
      if (left <= 1 || !why.includes("is already in use")) throw new Error(why);
      port = await pickPort();
      env.PORT = String(port);
    }
  };

  const stop = async (): Promise<void> => {
    const p = proc;
    proc = null;
    if (!p) return;
    await stopServer(p);
  };

  try {
    await start(3);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  return {
    port,
    base: `http://localhost:${port}`,
    tmp,
    engine,
    log: () => out,
    req,
    bumpEngine(version) {
      const file = path.join(engine, "package.json");
      const pkg = JSON.parse(fs.readFileSync(file, "utf-8")) as {
        version: string;
      };
      pkg.version = version;
      fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + "\n");
    },
    stop,
    start: () => start(),
  };
}

export function removeFrameTmp(s: FrameServer | null): void {
  if (s && s.tmp.startsWith(fs.realpathSync(os.tmpdir())))
    fs.rmSync(s.tmp, { recursive: true, force: true });
}
