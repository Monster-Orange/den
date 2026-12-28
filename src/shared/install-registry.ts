import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { writeFileAtomic } from "./atomic-write.js";

const ENTRY_MAX_BYTES = 8192;
const MAX_KEY_DIRS = 8;
const UNSAFE_PATH = /[()*?[\]{}"\\\n\r\t\0]/;

export interface RegisteredInstall {
  stateDir: string;
  edgeKeyDirs: string[];
}

export function registryDir(env: NodeJS.ProcessEnv = process.env): string {
  const set = env.DEN_INSTALLS_DIR?.trim();
  if (set) return path.resolve(set);
  const home = env.HOME?.trim() || os.homedir();
  if (process.platform === "darwin")
    return path.join(home, "Library", "Application Support", "den", "installs");
  const xdg = env.XDG_STATE_HOME?.trim();
  return path.join(
    xdg || path.join(home, ".local", "state"),
    "den",
    "installs",
  );
}

type Entry = RegisteredInstall & { dev?: number };

const real = (p: string): string => {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};
const uid = (): number | null =>
  typeof process.getuid === "function" ? process.getuid() : null;
const safePath = (p: unknown): p is string =>
  typeof p === "string" && path.isAbsolute(p) && !UNSAFE_PATH.test(p);

export function isThrowawayState(
  stateDir: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const s = real(stateDir);
  return [os.tmpdir(), env.TMPDIR?.trim(), "/tmp", "/var/tmp"]
    .filter((t): t is string => !!t)
    .map(real)
    .some((t) => s === t || s.startsWith(t + path.sep));
}

export function neverRegisters(
  stateDir: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return !env.DEN_INSTALLS_DIR?.trim() && isThrowawayState(stateDir, env);
}

export function registerInstall(
  dir: string,
  o: RegisteredInstall,
  env: NodeJS.ProcessEnv = process.env,
): { dropped: string[] } {
  const stateDir = real(o.stateDir);
  if (neverRegisters(stateDir, env)) return { dropped: [] };
  if (!safePath(stateDir))
    throw new Error(
      `install registry: refusing the path ${JSON.stringify(stateDir)}`,
    );
  const all = o.edgeKeyDirs.map(real);
  const edgeKeyDirs = all.filter(safePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const id = createHash("sha256").update(stateDir).digest("hex").slice(0, 16);
  writeFileAtomic(
    path.join(dir, `${id}.json`),
    JSON.stringify({ stateDir, edgeKeyDirs, dev: diskOf(stateDir) }) + "\n",
    { mode: 0o600 },
  );
  return { dropped: all.filter((d) => !safePath(d)) };
}

function diskOf(p: string): number | undefined {
  try {
    return fs.statSync(p).dev;
  } catch {
    return undefined;
  }
}

function gone(e: Entry): boolean {
  let at = e.stateDir;
  for (;;) {
    try {
      const st = fs.statSync(at);
      if (at === e.stateDir) return false;
      return e.dev === undefined
        ? isThrowawayState(e.stateDir)
        : st.dev === e.dev;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") return false;
      const up = path.dirname(at);
      if (up === at) return false;
      at = up;
    }
  }
}

export function listOtherInstalls(
  dir: string,
  o: {
    ownStateDir: string;
    home?: string;
    protect?: string[];
  },
): RegisteredInstall[] {
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  const own = real(o.ownStateDir);
  const kept = [own, o.home ?? os.homedir(), ...(o.protect ?? [])].map(real);
  const out: RegisteredInstall[] = [];
  for (const n of names.sort()) {
    const file = path.join(dir, n);
    const e = readEntry(file);
    if (e && gone(e)) forget(file);
    if (!e || !stateDirOk(e.stateDir, own)) continue;
    if (out.some((x) => x.stateDir === e.stateDir)) continue;
    out.push({
      stateDir: e.stateDir,
      edgeKeyDirs: e.edgeKeyDirs
        .filter((d) => keyDirOk(d, kept))
        .slice(0, MAX_KEY_DIRS),
    });
  }
  return out;
}

function forget(file: string): void {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    return;
  }
}

export function isRegistered(dir: string, stateDir: string): boolean {
  const own = real(stateDir);
  const id = createHash("sha256").update(own).digest("hex").slice(0, 16);
  return readEntry(path.join(dir, `${id}.json`))?.stateDir === own;
}

function readEntry(file: string): Entry | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const st = fs.fstatSync(fd);
    if (!st.isFile() || (st.mode & 0o777) !== 0o600) return null;
    if (uid() !== null && st.uid !== uid()) return null;
    if (st.size > ENTRY_MAX_BYTES) return null;
    const buf = Buffer.alloc(st.size);
    fs.readSync(fd, buf, 0, st.size, 0);
    const v = JSON.parse(buf.toString("utf8")) as Record<string, unknown>;
    if (!safePath(v.stateDir)) return null;
    const keys = Array.isArray(v.edgeKeyDirs) ? v.edgeKeyDirs : [];
    return {
      stateDir: v.stateDir,
      edgeKeyDirs: keys.filter(safePath),
      ...(typeof v.dev === "number" ? { dev: v.dev } : {}),
    };
  } catch {
    return null;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function keyDirOk(d: string, kept: string[]): boolean {
  try {
    const st = fs.lstatSync(d);
    if (!st.isDirectory()) return false;
    if (uid() !== null && st.uid !== uid()) return false;
    if (real(d) !== d || d === path.parse(d).root) return false;
    return !kept.some((k) => k === d || k.startsWith(d + path.sep));
  } catch {
    return false;
  }
}

function stateDirOk(stateDir: string, own: string): boolean {
  try {
    const st = fs.lstatSync(stateDir);
    if (!st.isDirectory() || (st.mode & 0o777) !== 0o700) return false;
    if (uid() !== null && st.uid !== uid()) return false;
    if (real(stateDir) !== stateDir || stateDir === own) return false;
    return fs.lstatSync(path.join(stateDir, "web.secret")).isFile();
  } catch {
    return false;
  }
}
