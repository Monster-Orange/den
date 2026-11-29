import { execFileSync } from "child_process";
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
