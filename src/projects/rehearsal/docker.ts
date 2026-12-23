import { spawn } from "node:child_process";
import * as fs from "node:fs";

export interface DockerResult {
  code: number;
  out: string;
  err: string;
}

export interface DockerOptions {
  env?: Record<string, string>;
  stdinFile?: string;
  timeoutMs?: number;
}

export type Docker = (
  args: string[],
  o?: DockerOptions,
) => Promise<DockerResult>;

export const TIMED_OUT = 124;
const OUTPUT_CAP = 16 * 1024 * 1024;
const CLIENT_ENV = /^(PATH|HOME|TMPDIR|XDG_.*|DOCKER_.*)$/;

export const isClientEnv = (key: string) => CLIENT_ENV.test(key);

export function clientEnv(
  env: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter(
      (e): e is [string, string] => isClientEnv(e[0]) && e[1] !== undefined,
    ),
  );
}

export const dockerCli: Docker = (args, o = {}) =>
  new Promise((resolve) => {
    const child = spawn("docker", args, {
      env: { ...clientEnv(), ...o.env },
      stdio: [o.stdinFile ? "pipe" : "ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, o.timeoutMs ?? 60_000);
    child.stdout!.setEncoding("utf8");
    child.stderr!.setEncoding("utf8");
    child.stdout!.on("data", (d) => {
      if (out.length < OUTPUT_CAP) out += d;
    });
    child.stderr!.on("data", (d) => {
      if (err.length < OUTPUT_CAP) err += d;
    });
    const done = (code: number) => {
      clearTimeout(timer);
      resolve({ code: timedOut ? TIMED_OUT : code, out, err });
    };
    child.on("error", () => done(127));
    child.on("close", (code) => done(code ?? 1));
    if (o.stdinFile) {
      child.stdin!.on("error", () => {});
      fs.createReadStream(o.stdinFile)
        .on("error", () => child.kill("SIGKILL"))
        .pipe(child.stdin!);
    }
  });
