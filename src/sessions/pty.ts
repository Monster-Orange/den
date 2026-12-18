import { createHash } from "crypto";
import * as fs from "fs";
import { createRequire } from "module";
import * as path from "path";
import { getEngineRoot } from "../shared/paths.js";

export const PTY_MODULE = "@lydell/node-pty";

export interface PtySpawnOptions {
  cwd: string;
  env: Record<string, string>;
  cols: number;
  rows: number;
}

export interface PtyExit {
  exitCode: number;
  signal?: number;
}

export interface PtyProcess {
  readonly pid: number;
  onData(fn: (data: Buffer) => void): void;
  onExit(fn: (e: PtyExit) => void): void;
  write(data: Buffer): void;
  resize(cols: number, rows: number): void;
  kill(signal: string): void;
  close?(): void;
}

export type PtyFactory = (
  file: string,
  args: string[],
  opts: PtySpawnOptions,
) => PtyProcess;

export type PtyLoad =
  | { available: true; factory: PtyFactory }
  | { available: false; reason: string };

interface NativePty {
  pid: number;
  _socket?: { destroyed?: boolean; destroy(): void };
  onData(fn: (d: string | Buffer) => void): unknown;
  onExit(fn: (e: { exitCode: number; signal?: number }) => void): unknown;
  write(d: string | Buffer): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
}
interface NativeModule {
  spawn(file: string, args: string[], opts: Record<string, unknown>): NativePty;
}

function engineRequire(id: string): unknown {
  return createRequire(path.join(getEngineRoot(), "package.json"))(id);
}

function wrap(mod: NativeModule): PtyFactory {
  return (file, args, opts) => {
    const p = mod.spawn(file, args, {
      name: opts.env.TERM || "xterm-256color",
      cols: opts.cols,
      rows: opts.rows,
      cwd: opts.cwd,
      env: opts.env,
      encoding: null,
    });
    return {
      pid: p.pid,
      onData: (fn) =>
        void p.onData((d) => fn(Buffer.isBuffer(d) ? d : Buffer.from(d))),
      onExit: (fn) =>
        void p.onExit((e) => fn({ exitCode: e.exitCode, signal: e.signal })),
      write: (d) => p.write(d),
      resize: (c, r) => p.resize(c, r),
      kill: (signal) => {
        try {
          process.kill(-p.pid, signal as NodeJS.Signals);
        } catch {
          try {
            p.kill(signal);
          } catch {
            /* empty */
          }
        }
      },
      close: () => {
        const sock = p._socket;
        if (sock && !sock.destroyed)
          try {
            sock.destroy();
          } catch {
            /* empty */
          }
      },
    };
  };
}

function major(rdev: number, platform: NodeJS.Platform): number {
  if (platform === "darwin") return Math.floor(rdev / 2 ** 24) & 0xff;
  return (
    (Math.floor(rdev / 2 ** 8) & 0xfff) | (Math.floor(rdev / 2 ** 32) & ~0xfff)
  );
}

export function countPtyMasters(
  platform: NodeJS.Platform = process.platform,
): number | null {
  let want: number;
  let fds: string[];
  try {
    want = major(fs.statSync("/dev/ptmx").rdev, platform);
    fds = fs.readdirSync("/dev/fd");
  } catch {
    return null;
  }
  let n = 0;
  for (const f of fds) {
    const fd = Number(f);
    if (!Number.isInteger(fd)) continue;
    try {
      const st = fs.fstatSync(fd);
      if (st.isCharacterDevice() && major(st.rdev, platform) === want) n++;
    } catch {
      /* empty */
    }
  }
  return n;
}

let memo: PtyLoad | null = null;

export interface PtyModuleInfo {
  path: string;
  version: string | null;
  id: string | null;
}

export function fileIdentity(file: string): string | null {
  try {
    return `sha256:${createHash("sha256").update(fs.readFileSync(file)).digest("hex")}`;
  } catch {
    return null;
  }
}

export function installedPtyModule(
  root: string = getEngineRoot(),
  platform: string = process.platform,
  arch: string = process.arch,
): PtyModuleInfo | null {
  const dir = packageDir(path.join(root, "package.json"), PTY_MODULE);
  if (!dir) return null;
  let version: string | null = null;
  try {
    const v = (
      JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf-8")) as {
        version?: unknown;
      }
    ).version;
    version = typeof v === "string" ? v : null;
  } catch {
    /* empty */
  }
  const prebuilt = path.join("prebuilds", `${platform}-${arch}`, "pty.node");
  const candidates: string[] = [];
  const plat = packageDir(
    path.join(dir, "package.json"),
    `${PTY_MODULE}-${platform}-${arch}`,
  );
  if (plat)
    candidates.push(path.join(plat, prebuilt), path.join(plat, "pty.node"));
  candidates.push(
    path.join(dir, prebuilt),
    path.join(dir, "build", "Release", "pty.node"),
  );
  for (const c of candidates) {
    const id = fileIdentity(c);
    if (id) return { path: c, version, id };
  }
  return null;
}

function packageDir(from: string, name: string): string | null {
  let dirs: string[] | null = null;
  try {
    dirs = createRequire(from).resolve.paths(name);
  } catch {
    return null;
  }
  for (const d of dirs ?? []) {
    const dir = path.join(d, name);
    if (fs.existsSync(path.join(dir, "package.json"))) return dir;
  }
  return null;
}

let loaded: PtyModuleInfo | null = null;

export function loadedPtyModule(): PtyModuleInfo | null {
  return loaded;
}

export function ptyInfoOrNull(
  f: () => PtyModuleInfo | null,
): PtyModuleInfo | null {
  try {
    return f();
  } catch {
    return null;
  }
}

export function loadPty(req?: (id: string) => unknown): PtyLoad {
  if (!req && memo) return memo;
  let result: PtyLoad;
  try {
    const mod = (req ?? engineRequire)(PTY_MODULE) as Partial<NativeModule>;
    result =
      typeof mod?.spawn === "function"
        ? { available: true, factory: wrap(mod as NativeModule) }
        : {
            available: false,
            reason: `${PTY_MODULE} loaded but has no spawn(): not a PTY module Den knows`,
          };
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    const own =
      err.code === "MODULE_NOT_FOUND" &&
      String(err.message).includes(`'${PTY_MODULE}'`);
    result = {
      available: false,
      reason: own
        ? `${PTY_MODULE} is not installed (an optional dependency of Den; ` +
          `reinstall without --omit=optional, on a platform it ships binaries for)`
        : String(err.message).split("\n")[0].trim(),
    };
  }
  if (!req) {
    memo = result;
    if (result.available)
      try {
        loaded = installedPtyModule();
      } catch {
        /* empty */
      }
  }
  return result;
}
