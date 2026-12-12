import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { sh } from "./exec.js";
import { EDGE_LIVE_DIR } from "./render.js";

const INCOMING = "/tmp/den-route-files";

export const LIVE_SYNC_SCRIPT = [
  "set -e",
  `rm -rf ${INCOMING}`,
  `mkdir -p ${INCOMING}`,
  `tar -x -C ${INCOMING} 2>/dev/null || true`,
  `cd ${INCOMING}`,
  `for f in *.yml *.yaml; do [ -f "$f" ] || continue; if ! cmp -s "$f" "${EDGE_LIVE_DIR}/$f"; then cp "$f" "${EDGE_LIVE_DIR}/$f.tmp"; mv "${EDGE_LIVE_DIR}/$f.tmp" "${EDGE_LIVE_DIR}/$f"; fi; done`,
  `cd ${EDGE_LIVE_DIR}`,
  `for f in *; do [ -f "${INCOMING}/$f" ] || rm -f "$f"; done`,
  `rm -rf ${INCOMING}`,
].join("\n");

type Exec = (
  cmd: string,
  args: string[],
  opts?: { input?: Buffer | string },
) => { code: number; out: string; err: string };

export class LiveSyncError extends Error {
  readonly code = "edge_routes.sync_failed";
  constructor(container: string, why: string) {
    super(
      `${container}: could not copy the route files into the running edge (edge_routes.sync_failed): ${why}`,
    );
  }
}

export function routeFilesTar(dir: string): Buffer {
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
  } catch {
    names = [];
  }
  if (!names.length) return Buffer.alloc(0);
  const r = spawnSync("tar", ["-cf", "-", "-C", dir, ...names], {
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`tar: ${String(r.stderr).trim()}`);
  return r.stdout;
}

export function syncLiveRoutes(
  container: string,
  stateDir: string,
  exec: Exec = sh,
  retries = 5,
  wait: (ms: number) => void = (ms) =>
    void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
): "synced" | "not-running" {
  const input = routeFilesTar(path.join(stateDir, "dynamic"));
  let last = "";
  for (let i = 0; i < retries; i++) {
    const r = exec(
      "docker",
      ["exec", "-i", container, "sh", "-c", LIVE_SYNC_SCRIPT],
      { input },
    );
    if (r.code === 0) return "synced";
    last = r.err || r.out;
    const up = exec("docker", [
      "inspect",
      "-f",
      "{{.State.Running}}",
      container,
    ]);
    if (up.code !== 0 || up.out !== "true") return "not-running";
    wait(300);
  }
  throw new LiveSyncError(container, last.split("\n")[0]);
}
