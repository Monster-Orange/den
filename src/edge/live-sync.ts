import { spawnSync } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { adoptedMark } from "./adopted-guard.js";
import { sh } from "./exec.js";
import { EDGE_LIVE_DIR, EDGE_ROOT_LABEL, edgeNames } from "./render.js";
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
  opts?: { input?: Buffer | string; timeout?: number },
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

const LOCK_STALE_MS = 60_000;
const LOCK_WAIT_MS = 25_000;
const EXEC_TIMEOUT_MS = 10_000;
const TIMED_OUT = 124;
const COPY_DEADLINE_MS = 40_000;

const pause = (ms: number) =>
  void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

function lockHolder(lock: string): { pid: number; token: string } | null {
  try {
    const v = JSON.parse(fs.readFileSync(lock, "utf8")) as {
      pid?: unknown;
      token?: unknown;
    };
    return typeof v.pid === "number" && typeof v.token === "string"
      ? { pid: v.pid, token: v.token }
      : null;
  } catch {
    return null;
  }
}

export function withSyncLock<T>(
  stateDir: string,
  fn: () => T,
  waitMs = LOCK_WAIT_MS,
): T {
  const lock = path.join(stateDir, "live-sync.lock");
  const token = crypto.randomBytes(8).toString("hex");
  const until = Date.now() + waitMs;
  for (;;) {
    try {
      fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, token }), {
        flag: "wx",
      });
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const holder = lockHolder(lock);
      let age = 0;
      try {
        age = Date.now() - fs.statSync(lock).mtimeMs;
      } catch {
        continue;
      }
      if ((holder && !alive(holder.pid)) || age > LOCK_STALE_MS) {
        if (lockHolder(lock)?.token === holder?.token) {
          const gone = `${lock}.stale.${token}`;
          try {
            fs.renameSync(lock, gone);
            fs.rmSync(gone, { force: true });
          } catch {
            continue;
          }
        }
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
    if (lockHolder(lock)?.token === token) fs.rmSync(lock, { force: true });
  }
}

const told = new Set<string>();
function tellOnce(key: string, line: string, say: (l: string) => void): void {
  if (told.has(key)) return;
  told.add(key);
  say(line);
}

export type SyncResult =
  | "synced"
  | "not-running"
  | "old-edge"
  | "not-ours"
  | "failed"
  | "unmanaged"
  | "adopted";

const sayStderr = (l: string) => void process.stderr.write(l + "\n");

function realOrSelf(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

export function syncLiveRoutes(
  container: string,
  stateDir: string,
  exec: Exec = sh,
  retries = 5,
  wait: (ms: number) => void = pause,
  say: (line: string) => void = sayStderr,
  lockWaitMs = LOCK_WAIT_MS,
  readAt: { at: number; sig: string } = { at: 0, sig: "" },
  requireLabel = false,
): "synced" | "not-running" | "old-edge" | "not-ours" | "adopted" {
  return withSyncLock(
    stateDir,
    () => {
      if (adoptedMark(stateDir)) return "adopted";
      const found = exec(
        "docker",
        [
          "inspect",
          "--type",
          "container",
          "-f",
          `{{index .Config.Labels "${EDGE_ROOT_LABEL}"}}`,
          container,
        ],
        { timeout: EXEC_TIMEOUT_MS },
      );
      if (found.code === TIMED_OUT)
        throw new LiveSyncError(container, "docker did not answer");
      if (found.code !== 0) return "not-running";
      const labelled = found.out && found.out !== "<no value>";
      if (
        (requireLabel && !labelled) ||
        (labelled && realOrSelf(found.out) !== realOrSelf(stateDir))
      ) {
        tellOnce(
          `not-ours:${container}:${stateDir}`,
          `${container} belongs to another state folder, so this Den copies nothing into it (edge_routes.not_ours)`,
          say,
        );
        return "not-ours";
      }
      const dir = path.join(stateDir, "dynamic");
      readAt.at = Date.now();
      readAt.sig = routeSignature(stateDir);
      const names = routeFileNames(dir);
      const input = routeFilesTar(dir, names);
      const began = Date.now();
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
          { input, timeout: EXEC_TIMEOUT_MS },
        );
        if (r.code === 0) return "synced";
        if (r.code === NO_LIVE_FOLDER) {
          tellOnce(
            `old:${container}`,
            `${container} still reads the old route folder: run \`edge up\` once so new routes load without a restart (edge_routes.old_edge)`,
            say,
          );
          return "old-edge";
        }
        last = r.err || r.out || `exit ${r.code}`;
        const up = exec(
          "docker",
          ["inspect", "-f", "{{.State.Running}}", container],
          { timeout: EXEC_TIMEOUT_MS },
        );
        if (up.code === TIMED_OUT) {
          last = "docker did not answer";
          break;
        }
        if (up.code !== 0 || up.out !== "true") return "not-running";
        if (Date.now() - began > COPY_DEADLINE_MS) break;
        wait(300);
      }
      throw new LiveSyncError(container, last.split("\n")[0]);
    },
    lockWaitMs,
  );
}

export const NOT_RUNNING_CODE = "edge_routes.not_running";

export const pendingFile = (stateDir: string): string =>
  path.join(stateDir, "live-sync.pending");

export function pendingCopy(
  stateDir: string,
): { at: string; code: string } | null {
  try {
    const v = JSON.parse(fs.readFileSync(pendingFile(stateDir), "utf8")) as {
      at?: unknown;
      code?: unknown;
    };
    return typeof v.at === "string" && typeof v.code === "string"
      ? { at: v.at, code: v.code }
      : null;
  } catch {
    return null;
  }
}

function recordOutcome(
  stateDir: string,
  result: SyncResult,
  code = "",
  readAt = Infinity,
): void {
  try {
    if (result === "failed" || result === "not-running")
      writeFileAtomic(
        pendingFile(stateDir),
        JSON.stringify({
          at: new Date().toISOString(),
          code: result === "failed" ? code : NOT_RUNNING_CODE,
        }) + "\n",
      );
    else if (result === "synced") {
      const p = pendingCopy(stateDir);
      if (p && Date.parse(p.at) < readAt)
        fs.rmSync(pendingFile(stateDir), { force: true });
    } else fs.rmSync(pendingFile(stateDir), { force: true });
  } catch {
    return;
  }
}

export function safeSyncRoutes(
  container: string,
  stateDir: string,
  o: {
    exec?: Exec;
    say?: (line: string) => void;
    lockWaitMs?: number;
    wait?: (ms: number) => void;
    requireLabel?: boolean;
  } = {},
): SyncResult {
  const say = o.say ?? sayStderr;
  const readAt = { at: 0, sig: "" };
  try {
    const r = syncLiveRoutes(
      container,
      stateDir,
      o.exec,
      5,
      o.wait,
      say,
      o.lockWaitMs,
      readAt,
      o.requireLabel,
    );
    if (r === "adopted") return r;
    recordOutcome(stateDir, r, "", readAt.at || Infinity);
    recordSignature(stateDir, readAt.sig);
    return r;
  } catch (e) {
    const raw = (e as { code?: unknown }).code;
    const code = typeof raw === "string" ? raw : "edge_routes.sync_failed";
    say(
      `${container}: the route copy failed, Den tries again on its own while it runs, and on the next change or \`edge up\` (${code}): ${(e as Error).message.split("\n")[0]}`,
    );
    recordOutcome(stateDir, "failed", code);
    recordSignature(stateDir, readAt.sig);
    return "failed";
  }
}

export function syncEdgeRoutes(
  edge: Pick<EdgeConfig, "org" | "stateDir" | "managed">,
  o: Parameters<typeof safeSyncRoutes>[2] = {},
): SyncResult {
  return safeSyncRoutes(edgeNames(edge.org).container, edge.stateDir, {
    requireLabel: edge.managed === false,
    ...o,
  });
}

export function pendingCopyWarnings(
  edge: Pick<EdgeConfig, "stateDir">,
): string[] {
  const p = pendingCopy(edge.stateDir);
  return p && p.code !== NOT_RUNNING_CODE
    ? [
        `the edge's route copy failed at ${p.at} (${p.code}); Den tries again on its own while it runs, or run \`edge up\``,
      ]
    : [];
}

export function routeSignature(stateDir: string): string {
  const dir = path.join(stateDir, "dynamic");
  const parts: string[] = [];
  try {
    for (const f of routeFileNames(dir)) {
      const st = fs.statSync(path.join(dir, f));
      parts.push(`${f}:${st.size}:${Math.round(st.mtimeMs)}`);
    }
  } catch {
    parts.push("unreadable");
  }
  return crypto.createHash("sha256").update(parts.join("\n")).digest("hex");
}

const sigFile = (stateDir: string): string =>
  path.join(stateDir, "live-sync.sig");

export function copiedSignature(stateDir: string): string | null {
  try {
    return fs.readFileSync(sigFile(stateDir), "utf8").trim() || null;
  } catch {
    return null;
  }
}

export function forgetCopied(stateDir: string): void {
  fs.rmSync(sigFile(stateDir), { force: true });
}

function recordSignature(stateDir: string, sig: string): void {
  try {
    writeFileAtomic(
      sigFile(stateDir),
      (sig || routeSignature(stateDir)) + "\n",
    );
  } catch {
    return;
  }
}
