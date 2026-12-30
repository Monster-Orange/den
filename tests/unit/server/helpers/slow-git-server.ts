import { spawnSync } from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import { pathToFileURL } from "url";
import { denAuth } from "./den-auth.js";
import { startDenServer, stopServer } from "../../../child-servers.js";

const ENGINE = path.resolve(__dirname, "../../../..");

export function write(file: string, content: string, mode?: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, mode ? { mode } : undefined);
}

export function gitRepo(dir: string, origin: string): void {
  fs.mkdirSync(dir, { recursive: true });
  for (const args of [
    ["init", "-q"],
    ["remote", "add", "origin", origin],
  ]) {
    const r = spawnSync("git", args, {
      timeout: 90_000,
      killSignal: "SIGKILL",
      cwd: dir,
      stdio: "ignore",
    });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed`);
  }
}

export interface SlowGitServer {
  port: number;
  auth(): Record<string, string>;
  timed(
    p: string,
    headers?: Record<string, string>,
  ): Promise<{ ms: number; status: number; body: string }>;
  slowCalls(): number;
  stop(): Promise<void>;
}

export async function startSlowGitServer(opts: {
  tmp: string;
  root: string;
  slow: string[];
  delayS: number;
  preload?: string[];
}): Promise<SlowGitServer> {
  const realGit = fs.existsSync("/usr/bin/git") ? "/usr/bin/git" : "git";
  const shimDir = path.join(opts.tmp, "shim");
  const log = path.join(opts.tmp, "slow-git.log");
  write(
    path.join(shimDir, "git"),
    [
      "#!/bin/sh",
      'case "$*" in',
      ...opts.slow.map(
        (s) => `  *"${s}"*) echo "$*" >> ${log}; sleep ${opts.delayS} ;;`,
      ),
      "esac",
      `exec ${realGit} "$@"`,
      "",
    ].join("\n"),
    0o755,
  );

  const entry = path.join(ENGINE, "src", "ui", "server", "index.ts");
  const tsxLoader = path.join(
    ENGINE,
    "node_modules",
    "tsx",
    "dist",
    "loader.mjs",
  );
  const [cmd, args] = opts.preload?.length
    ? [
        process.execPath,
        [
          ...opts.preload.flatMap((m) => ["--import", pathToFileURL(m).href]),
          "--import",
          pathToFileURL(tsxLoader).href,
          entry,
        ],
      ]
    : [path.join(ENGINE, "node_modules", ".bin", "tsx"), [entry]];
  const up = await startDenServer(cmd, args, {
    cwd: opts.root,
    env: {
      ...process.env,
      PATH: `${shimDir}:${process.env.PATH ?? ""}`,
      DEN_ROOT: opts.root,
      DEN_HOME: path.join(opts.tmp, "home"),
      DEN_DAEMONS_FILE: path.join(opts.tmp, "daemons.json"),
      DEN_NO_OPEN: "1",
    },
  });
  const { server, port } = up;

  const timed: SlowGitServer["timed"] = (p, headers = {}) => {
    const started = Date.now();
    return new Promise((resolve, reject) => {
      const req = http.get(
        {
          host: "127.0.0.1",
          port,
          path: p,
          headers,
          timeout: 30_000,
          agent: false,
        },
        (res) => {
          let body = "";
          res.on("data", (d: Buffer) => (body += d.toString()));
          res.on("end", () =>
            resolve({
              ms: Date.now() - started,
              status: res.statusCode ?? 0,
              body,
            }),
          );
        },
      );
      req.on("error", reject);
      req.on("timeout", () => req.destroy(new Error(`timeout: ${p}`)));
    });
  };

  return {
    port,
    auth: () => denAuth(path.join(opts.tmp, "home")),
    timed,
    slowCalls: () =>
      fs.existsSync(log)
        ? fs.readFileSync(log, "utf-8").split("\n").filter(Boolean).length
        : 0,
    async stop() {
      await stopServer(server);
    },
  };
}

export async function slowestProbeDuring(
  srv: SlowGitServer,
  work: Promise<unknown>,
  everyMs = 50,
): Promise<{ worst: number; probes: number }> {
  let done = false;
  void work.finally(() => (done = true));
  let worst = 0;
  let probes = 0;
  while (!done) {
    const { ms } = await srv.timed("/api/server-info");
    worst = Math.max(worst, ms);
    probes++;
    await new Promise((r) => setTimeout(r, everyMs));
  }
  await work;
  return { worst, probes };
}
