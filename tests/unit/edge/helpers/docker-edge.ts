import { execFileSync, spawnSync } from "child_process";
import * as os from "os";
import * as path from "path";
import { allowWrites } from "../../../write-guard.js";
import { SHARE, shareTmp } from "../../../home-strays.cjs";
import * as net from "net";
import type { AddressInfo } from "net";

export function dockerOk(): boolean {
  if (process.env.DEN_SKIP_DOCKER_TESTS === "1") return false;
  try {
    execFileSync("docker", ["info"], { stdio: "ignore", timeout: 15_000 });
    return true;
  } catch {
    return false;
  }
}

export async function freePort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const p = (s.address() as AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

export function dockerShareTmp(prefix: string): string {
  const home = os.homedir();
  allowWrites(path.join(home, SHARE));
  const run = process.env.DEN_TEST_RUN ?? String(process.pid);
  return shareTmp({ home, prefix, run });
}

const BUSY_PORT = /port is already allocated|address already in use/i;

function docker(args: string[], timeout: number) {
  const r = spawnSync("docker", args, {
    encoding: "utf8",
    stdio: ["ignore", "ignore", "pipe"],
    env: process.env,
    timeout,
  });
  return {
    ok: r.status === 0,
    stderr: (r.stderr ?? "").trim() || String(r.error?.message ?? r.signal),
  };
}

export function dockerPull(image: string, tries = 3, waitMs = 3_000): void {
  if (docker(["image", "inspect", image], 30_000).ok) return;
  let err = "";
  for (let i = 1; i <= tries; i++) {
    const r = docker(["pull", "-q", image], 180_000);
    if (r.ok) return;
    err = r.stderr;
    if (i < tries)
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs * i);
  }
  throw new Error(`docker pull ${image} failed ${tries} times: ${err}`);
}

export async function dockerRunOnFreePort(
  name: string,
  args: (port: number) => string[],
  tries = 3,
): Promise<number> {
  for (let i = 1; ; i++) {
    const port = await freePort();
    const r = docker(["run", "-d", "--name", name, ...args(port)], 180_000);
    if (r.ok) return port;
    docker(["rm", "-f", name], 60_000);
    if (i >= tries || !BUSY_PORT.test(r.stderr))
      throw new Error(`docker run ${name} failed: ${r.stderr}`);
  }
}

export function publishedPort(name: string, containerPort: number): number {
  const r = spawnSync("docker", ["port", name, `${containerPort}/tcp`], {
    encoding: "utf8",
    env: process.env,
    timeout: 60_000,
  });
  const m = r.status === 0 ? String(r.stdout).match(/:(\d+)\s*$/m) : null;
  if (!m)
    throw new Error(
      `docker published no host port for ${name}: ${String(r.stderr ?? "").trim()}`,
    );
  return Number(m[1]);
}

export function onHostFolder(command: string[]): string[] {
  return command.map((a) => a.replace("/etc/edge/live", "/etc/edge/dynamic"));
}
