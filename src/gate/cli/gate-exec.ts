import type { Writable } from "stream";
import { spawn, type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";

export interface GateRun {
  pid: number | undefined;
  kill: (s: NodeJS.Signals) => void;
  done: Promise<number>;
  dumping?: () => boolean;
  group?: number;
  start?: () => void;
}

export function coreDumping(pid: number, read = fs.readFileSync): boolean {
  try {
    return /^CoreDumping:\s*1\s*$/m.test(
      String(read(`/proc/${pid}/status`, "utf8")),
    );
  } catch {
    return false;
  }
}

export const signalCode = (s: NodeJS.Signals | null) => {
  const n = s ? os.constants.signals[s] : undefined;
  return typeof n === "number" ? 128 + n : 143;
};

export const GATE_HOLD_SHIM =
  "IFS= read -r go <&3 || exit 125; exec 3<&-; " +
  'command -v "$1" >/dev/null 2>&1 || { echo "gate run: $1: not found" >&2; exit 127; }; ' +
  'exec "$@"';
export const GATE_HOLD_NEVER_STARTED = 125;

const DRAIN_MS = 1_000;

function forward(k: ChildProcess, onOutput: () => void): () => Promise<void> {
  const pairs = [
    [k.stdout, process.stdout],
    [k.stderr, process.stderr],
  ] as const;
  const closed = pairs.map(([from, to]) => {
    if (!from) return Promise.resolve();
    const gone = () => from.destroy();
    to.once("error", gone);
    from.on("data", onOutput);
    from.pipe(to, { end: false });
    return new Promise<void>((r) =>
      from.once("close", () => {
        to.off("error", gone);
        r();
      }),
    );
  });
  return async () => {
    const late = setTimeout(() => {
      for (const [from] of pairs) from?.destroy();
    }, DRAIN_MS);
    await Promise.all(closed);
    clearTimeout(late);
  };
}

export const realExec = (
  cmd: string,
  args: string[],
  env?: Record<string, string>,
  opts?: { held?: boolean; onOutput?: () => void },
): GateRun => {
  const held = opts?.held === true && process.platform !== "win32";
  const how = {
    detached: true,
    ...(env ? { env: { ...process.env, ...env } } : {}),
  };
  const out = opts?.onOutput ? "pipe" : "inherit";
  const k = held
    ? spawn("/bin/sh", ["-c", GATE_HOLD_SHIM, "den-gate-hold", cmd, ...args], {
        ...how,
        stdio: ["inherit", out, out, "pipe"],
      })
    : spawn(cmd, args, { ...how, stdio: ["inherit", out, out] });
  const drained = opts?.onOutput ? forward(k, opts.onOutput) : null;
  const go = held ? (k.stdio[3] as Writable | null) : null;
  go?.on("error", () => {});
  const running = () => k.exitCode === null && k.signalCode === null;
  const group = process.platform === "win32" ? undefined : k.pid;
  return {
    pid: k.pid,
    ...(group !== undefined ? { group } : {}),
    kill: (s) => {
      if (!running()) return;
      if (group === undefined) return void k.kill(s);
      try {
        process.kill(-group, s);
      } catch {
        k.kill(s);
      }
    },
    ...(go
      ? {
          start: () => {
            if (go.writableEnded) return;
            go.end("go\n");
          },
        }
      : {}),
    ...(process.platform === "linux"
      ? {
          dumping: () => running() && k.pid !== undefined && coreDumping(k.pid),
        }
      : {}),
    done: new Promise<number>((resolve) => {
      k.on("error", () => resolve(127));
      k.on("exit", (code, signal) => {
        const end = () => resolve(code ?? signalCode(signal));
        if (drained) void drained().then(end);
        else end();
      });
    }),
  };
};
