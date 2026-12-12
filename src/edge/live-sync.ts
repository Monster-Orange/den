import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { sh } from "./exec.js";
import { EDGE_LIVE_DIR, edgeNames } from "./render.js";
import type { EdgeConfig } from "./types.js";

export const NO_LIVE_FOLDER = 42;
export const BAD_STREAM = 43;

export const LIVE_SYNC_SCRIPT = [
  "set -e",
  `[ -d ${EDGE_LIVE_DIR} ] || exit ${NO_LIVE_FOLDER}`,
  "in=$(mktemp -d /tmp/den-route-files.XXXXXX)",
  "trap 'rm -rf \"$in\"' EXIT",
  '[ $# -eq 0 ] || tar -x -C "$in"',
  `for f in "$@"; do [ -f "$in/$f" ] || exit ${BAD_STREAM}; done`,
  'for f in "$in"/*; do [ -f "$f" ] || continue; n=$(basename "$f"); case " $* " in *" $n "*) ;; *) exit ' +
    BAD_STREAM +
    " ;; esac; done",
  'for f in "$@"; do if ! cmp -s "$in/$f" "' +
    EDGE_LIVE_DIR +
    '/$f"; then cp "$in/$f" "' +
    EDGE_LIVE_DIR +
    '/$f.tmp"; mv "' +
    EDGE_LIVE_DIR +
    '/$f.tmp" "' +
    EDGE_LIVE_DIR +
    '/$f"; fi; done',
  `cd ${EDGE_LIVE_DIR}`,
  'for f in *; do [ -f "$f" ] || continue; case " $* " in *" $f "*) ;; *) rm -f "$f" ;; esac; done',
].join("\n");

type Exec = (
  cmd: string,
  args: string[],
  opts?: { input?: Buffer | string },
) => { code: number; out: string; err: string };

export class LiveSyncError extends Error {
  readonly code: string;
  constructor(
    container: string,
    why: string,
    code = "edge_routes.sync_failed",
  ) {
    super(
      `${container}: could not copy the route files into the running edge (${code}): ${why}`,
    );
    this.code = code;
  }
}

export function routeFileNames(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => /\.ya?ml$/.test(f))
      .sort();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
}

export function routeFilesTar(dir: string, names: string[]): Buffer {
  if (!names.length) return Buffer.alloc(0);
  const r = spawnSync("tar", ["-cf", "-", "-C", dir, ...names], {
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`tar: ${String(r.stderr).trim()}`);
  return r.stdout;
}

const LOCK_STALE_MS = 30_000;
const LOCK_WAIT_MS = 20_000;

const pause = (ms: number) =>
  void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function withSyncLock<T>(
  stateDir: string,
  fn: () => T,
  waitMs = LOCK_WAIT_MS,
): T {
  const lock = path.join(stateDir, "live-sync.lock");
  const until = Date.now() + waitMs;
  for (;;) {
    try {
      fs.closeSync(fs.openSync(lock, "wx"));
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > LOCK_STALE_MS)
          fs.rmSync(lock, { force: true });
      } catch {
        continue;
      }
      if (Date.now() > until)
        throw new LiveSyncError(
          "edge",
          "another route copy did not finish",
          "edge_routes.sync_busy",
        );
      pause(50);
    }
  }
  try {
    return fn();
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

let toldOldEdge = false;

export function syncLiveRoutes(
  container: string,
  stateDir: string,
  exec: Exec = sh,
  retries = 5,
  wait: (ms: number) => void = pause,
  say: (line: string) => void = (l) => void process.stderr.write(l + "\n"),
): "synced" | "not-running" | "old-edge" {
  return withSyncLock(stateDir, () => {
    const dir = path.join(stateDir, "dynamic");
    const names = routeFileNames(dir);
    const input = routeFilesTar(dir, names);
    let last = "";
    for (let i = 0; i < retries; i++) {
      const r = exec(
        "docker",
        [
          "exec",
          "-i",
          container,
          "sh",
          "-c",
          LIVE_SYNC_SCRIPT,
          "den-sync",
          ...names,
        ],
        { input },
      );
      if (r.code === 0) return "synced";
      if (r.code === NO_LIVE_FOLDER) {
        if (!toldOldEdge) {
          toldOldEdge = true;
          say(
            `${container} still reads the old route folder: run \`edge up\` once so new routes load without a restart (edge_routes.old_edge)`,
          );
        }
        return "old-edge";
      }
      last = r.err || r.out || `exit ${r.code}`;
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
  });
}

export function syncEdgeRoutes(
  edge: EdgeConfig,
): ReturnType<typeof syncLiveRoutes> | "unmanaged" {
  if (edge.managed === false) return "unmanaged";
  return syncLiveRoutes(edgeNames(edge.org).container, edge.stateDir);
}
