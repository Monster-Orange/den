import { spawn, spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { statSettled } from "../stat-settled.js";

export type BinSource =
  | "workspace"
  | "setting"
  | "login-shell"
  | "well-known"
  | "PATH"
  | "interactive-shell";

export const LOGIN_SHELL_ENV = "DEN_LOGIN_SHELL";
export const RUNTIME_DIRS_ENV = "DEN_RUNTIME_DIRS";
export const QUARANTINE_CHECK_ENV = "DEN_QUARANTINE_CHECK";
export const LOGIN_PATH_TIMEOUT_MS = 10_000;

export interface RuntimeFind {
  bins: readonly string[];
  dirs?: (home: string | undefined, env: NodeJS.ProcessEnv) => string[];
  versionArgs?: readonly string[];
}

export interface SearchDir {
  dir: string;
  source: Exclude<BinSource, "setting" | "workspace">;
}

export interface RuntimeCopy {
  path: string;
  source: SearchDir["source"];
  version?: string;
  quarantined?: true;
}

export interface Located {
  available: boolean;
  path?: string;
  source?: BinSource;
  quarantined?: true;
  others?: RuntimeCopy[];
  why?: string;
  searched: string[];
}

function engineOverride(
  name: string,
  env: NodeJS.ProcessEnv,
): string | undefined {
  return env[name] ?? process.env[name];
}


let loginDirs: string[] | null = null;

export function loginPath(): string | undefined {
  return loginDirs ? loginDirs.join(path.delimiter) : undefined;
}

export function setLoginPath(p: string | undefined): void {
  loginDirs = p ? absoluteDirs(p) : null;
}

const BEGIN = "__DEN_PATH_BEGIN__";
const END = "__DEN_PATH_END__";

export interface LoginPathOptions {
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  flags?: "-lc" | "-ilc";
}

function loginShell(env: NodeJS.ProcessEnv): string | null {
  const shell = (
    engineOverride(LOGIN_SHELL_ENV, env) ??
    env.SHELL ??
    ""
  ).trim();
  return shell && shell !== "off" && path.isAbsolute(shell) ? shell : null;
}

export function resolveLoginPath(
  o: LoginPathOptions = {},
): Promise<string | undefined> {
  const env = o.env ?? process.env;
  const shell = loginShell(env);
  if (!shell) return Promise.resolve(undefined);
  const timeoutMs = o.timeoutMs ?? LOGIN_PATH_TIMEOUT_MS;
  return new Promise((resolve) => {
    let out = "";
    let done = false;
    const finish = (v: string | undefined) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(v);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(
        shell,
        [o.flags ?? "-lc", `printf '${BEGIN}%s${END}' "$PATH"`],
        {
          env,
          stdio: ["ignore", "pipe", "ignore"],
        },
      );
    } catch {
      resolve(undefined);
      return;
    }
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        /* empty */
      }
      finish(undefined);
    }, timeoutMs);
    timer.unref?.();
    child.on("error", () => finish(undefined));
    child.stdout?.on("data", (d: Buffer) => {
      out += d.toString("utf-8");
      if (out.length > 256 * 1024) out = out.slice(-128 * 1024);
      const m = new RegExp(`${BEGIN}([^]*?)${END}`).exec(out);
      if (m) {
        const dirs = absoluteDirs(m[1]);
        finish(dirs.length ? dirs.join(path.delimiter) : undefined);
      }
    });
    child.on("close", () => finish(undefined));
  });
}

export async function initLoginPath(o: LoginPathOptions = {}): Promise<void> {
  const p = await resolveLoginPath(o);
  if (p) setLoginPath(p);
}


let interactiveDirs: string[] | null = null;
let interactiveAsked: Promise<void> | null = null;
let interactiveFailed = false;

export function ensureInteractivePath(
  o: Omit<LoginPathOptions, "flags"> = {},
): Promise<void> {
  interactiveAsked ??= resolveLoginPath({ ...o, flags: "-ilc" }).then((p) => {
    if (p) interactiveDirs = absoluteDirs(p);
    else interactiveFailed = !!loginShell(o.env ?? process.env);
  });
  return interactiveAsked;
}

export async function refreshShellPaths(
  o: Omit<LoginPathOptions, "flags"> = {},
): Promise<void> {
  const [login, interactive] = await Promise.all([
    resolveLoginPath(o),
    resolveLoginPath({ ...o, flags: "-ilc" }),
  ]);
  if (login) setLoginPath(login);
  if (interactive) interactiveDirs = absoluteDirs(interactive);
  interactiveFailed = !interactive && !!loginShell(o.env ?? process.env);
  interactiveAsked = Promise.resolve();
}

export function interactivePathAsked(): boolean {
  return interactiveAsked !== null;
}

export function interactivePathFailed(): boolean {
  return interactiveFailed;
}

export function resetInteractivePath(): void {
  interactiveFailed = false;
  interactiveDirs = null;
  interactiveAsked = null;
}


function absoluteDirs(list: string): string[] {
  const out: string[] = [];
  for (const d of list.split(path.delimiter)) {
    const dir = d.trim();
    if (dir && path.isAbsolute(dir) && !out.includes(dir)) out.push(dir);
  }
  return out;
}

export function npmGlobalBins(
  env: NodeJS.ProcessEnv,
  execPath: string = process.execPath,
): string[] {
  const out: string[] = [];
  const prefix = env.npm_config_prefix ?? env.NPM_CONFIG_PREFIX;
  if (prefix && path.isAbsolute(prefix)) out.push(path.join(prefix, "bin"));
  if (execPath && path.isAbsolute(execPath)) out.push(path.dirname(execPath));
  return out;
}

export function systemBinDirs(env: NodeJS.ProcessEnv): string[] {
  return ["/opt/homebrew/bin", "/usr/local/bin", ...npmGlobalBins(env)];
}

export function wellKnownDirs(
  find: RuntimeFind | undefined,
  env: NodeJS.ProcessEnv,
): string[] {
  const override = engineOverride(RUNTIME_DIRS_ENV, env);
  if (override !== undefined) return absoluteDirs(override);
  const home = env.HOME && path.isAbsolute(env.HOME) ? env.HOME : undefined;
  return find?.dirs
    ? absoluteDirs(find.dirs(home, env).join(path.delimiter))
    : [];
}

export function searchDirs(
  find: RuntimeFind | undefined,
  env: NodeJS.ProcessEnv,
): SearchDir[] {
  const out: SearchDir[] = [];
  const add = (dirs: string[], source: SearchDir["source"]) => {
    for (const dir of dirs)
      if (!out.some((x) => x.dir === dir)) out.push({ dir, source });
  };
  add(interactiveDirs ?? [], "interactive-shell");
  add(loginDirs ?? [], "login-shell");
  add(absoluteDirs(env.PATH ?? ""), "PATH");
  add(wellKnownDirs(find, env), "well-known");
  return out;
}

function isExecutableFile(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

export const binSettingKey = (id: string) => `agents.runtimes.${id}.bin`;

export function checkBinSetting(
  id: string,
  value: unknown,
  key: string = binSettingKey(id),
): { path: string } | { why: string } {
  if (
    value &&
    typeof value === "object" &&
    typeof (value as { why?: unknown }).why === "string"
  )
    return { why: (value as { why: string }).why };
  if (typeof value !== "string" || !value.trim())
    return { why: `${key} must be an absolute path (got ${typeof value})` };
  const p = value.trim();
  const shown = p.replace(/[^\x20-\x7e]/g, "?").slice(0, 200);
  if (!path.isAbsolute(p))
    return { why: `${key}: "${shown}" is not an absolute path` };
  if (!fs.existsSync(p)) return { why: `${key}: ${shown} does not exist` };
  if (!isExecutableFile(p))
    return { why: `${key}: ${shown} is not an executable file` };
  return { path: p };
}

export interface BinSetting {
  value: unknown;
  source: "setting" | "workspace";
  key?: string;
}

export function findCopies(
  find: RuntimeFind,
  dirs: readonly SearchDir[],
): { path: string; source: SearchDir["source"] }[] {
  const out: { path: string; source: SearchDir["source"]; real: string }[] = [];
  for (const { dir, source } of dirs)
    for (const bin of find.bins) {
      const file = path.join(dir, bin);
      if (!isExecutableFile(file)) continue;
      const real = realOf(file);
      if (!out.some((c) => c.real === real))
        out.push({ path: file, source, real });
    }
  return out.map(({ path: p, source }) => ({ path: p, source }));
}

function realOf(file: string): string {
  try {
    return fs.realpathSync(file);
  } catch {
    return file;
  }
}

function otherCopies(
  copies: readonly { path: string; source: SearchDir["source"] }[],
  chosen: string,
): RuntimeCopy[] {
  const real = realOf(chosen);
  return copies
    .filter((c) => c.path !== chosen && realOf(c.path) !== real)
    .map((c) => {
      const version = installVersion(c.path);
      return {
        path: c.path,
        source: c.source,
        ...(version ? { version } : {}),
        ...(isQuarantined(c.path) ? { quarantined: true as const } : {}),
      };
    });
}

function chosenCopy(
  file: string,
  source: BinSource,
  copies: readonly { path: string; source: SearchDir["source"] }[],
  searched: string[],
): Located {
  const others = otherCopies(copies, file);
  return {
    available: true,
    path: file,
    source,
    ...(isQuarantined(file) ? { quarantined: true as const } : {}),
    ...(others.length ? { others } : {}),
    searched,
  };
}

export function locateRuntime(
  id: string,
  find: RuntimeFind,
  env: NodeJS.ProcessEnv,
  setting?: unknown,
): Located {
  const set: BinSetting | null =
    setting === undefined || setting === null
      ? null
      : isBinSetting(setting)
        ? setting
        : { value: setting, source: "setting" };
  if (set && set.value !== undefined && set.value !== null) {
    const c = checkBinSetting(id, set.value, set.key);
    return "path" in c
      ? chosenCopy(
          c.path,
          set.source,
          findCopies(find, searchDirs(find, env)),
          [],
        )
      : { available: false, why: c.why, source: set.source, searched: [] };
  }
  const dirs = searchDirs(find, env);
  const copies = findCopies(find, dirs);
  if (copies.length)
    return chosenCopy(
      copies[0].path,
      copies[0].source,
      copies,
      dirs.map((d) => d.dir),
    );
  return {
    available: false,
    why: `${find.bins.join(" or ")} not found (searched ${dirs.length} ${dirs.length === 1 ? "directory" : "directories"})`,
    searched: dirs.map((d) => d.dir),
  };
}

function isBinSetting(v: unknown): v is BinSetting {
  return (
    !!v &&
    typeof v === "object" &&
    "source" in v &&
    "value" in v &&
    ((v as BinSetting).source === "setting" ||
      (v as BinSetting).source === "workspace")
  );
}

export function sessionPath(
  env: NodeJS.ProcessEnv,
  finds: readonly (RuntimeFind | undefined)[],
  extra: readonly string[] = [],
): string | undefined {
  const own = env.PATH;
  const ownDirs = absoluteDirs(own ?? "");
  const before = (loginDirs ?? []).filter((d) => !ownDirs.includes(d));
  const after: string[] = [];
  const seen = new Set([...before, ...ownDirs]);
  const candidates = [
    ...finds.flatMap((f) => wellKnownDirs(f, env)),
    ...extra.filter((d) => path.isAbsolute(d)),
  ];
  for (const d of candidates) {
    if (seen.has(d)) continue;
    seen.add(d);
    try {
      if (fs.statSync(d).isDirectory()) after.push(d);
    } catch {
      /* empty */
    }
  }
  if (!before.length && !after.length) return own;
  return [...before, ...(own ? [own] : []), ...after].join(path.delimiter);
}


export type QuarantineReader = (file: string) => boolean;

export const QUARANTINE_ATTR = "com.apple.quarantine";

export const xattrQuarantineReader: QuarantineReader = (file) => {
  if (process.platform !== "darwin") return false;
  if (process.env[QUARANTINE_CHECK_ENV] === "off") return false;
  try {
    const r = spawnSync("/usr/bin/xattr", ["-p", QUARANTINE_ATTR, file], {
      stdio: ["ignore", "ignore", "ignore"],
      timeout: 2000,
    });
    return r.status === 0;
  } catch {
    return false;
  }
};

let quarantineReader: QuarantineReader | undefined;
const quarantineSeen = new Map<string, { q: boolean; readAt: number }>();

export function setQuarantineReader(r: QuarantineReader | undefined): void {
  quarantineReader = r;
  quarantineSeen.clear();
}

export function isQuarantined(file: string): boolean {
  let real: string;
  let key: string;
  let st: fs.Stats;
  try {
    real = fs.realpathSync(file);
    st = fs.statSync(real);
    key = `${real}\0${st.ino}\0${st.mtimeMs}\0${st.ctimeMs}`;
  } catch {
    return false;
  }
  const seen = quarantineSeen.get(key);
  if (seen !== undefined && statSettled({ mtimeMs: st.mtimeMs }, seen.readAt))
    return seen.q;
  const readAt = Date.now();
  let q = false;
  try {
    q = (quarantineReader ?? xattrQuarantineReader)(real) === true;
  } catch {
    q = false;
  }
  quarantineSeen.set(key, { q, readAt });
  return q;
}

const VERSION_DIR = /^v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)$/;

export function installVersion(file: string): string | undefined {
  const real = realOf(file);
  const parts = real.split(path.sep);
  for (let i = parts.length - 1; i >= Math.max(0, parts.length - 3); i--) {
    const m = VERSION_DIR.exec(parts[i]);
    if (m) return m[1];
  }
  for (let dir = path.dirname(real), i = 0; i < 6; i++) {
    try {
      const pkg = JSON.parse(
        fs.readFileSync(path.join(dir, "package.json"), "utf-8"),
      ) as { version?: unknown };
      if (typeof pkg.version === "string") return pkg.version;
    } catch {
      /* empty */
    }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return undefined;
}


const VERSION_TIMEOUT_MS = 3000;
const versions = new Map<
  string,
  { p: Promise<string | undefined>; readAt: number }
>();

export function parseVersion(out: string): string | undefined {
  const m = /\bv?(\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.-]+)?)\b/.exec(out);
  return m?.[1];
}

export function runtimeVersion(
  bin: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  timeoutMs: number = VERSION_TIMEOUT_MS,
): Promise<string | undefined> {
  if (isQuarantined(bin)) return Promise.resolve(undefined);
  let key: string;
  let st: fs.Stats;
  try {
    st = fs.statSync(bin);
    key = `${bin}\0${st.ino}\0${st.size}\0${st.mtimeMs}\0${args.join(" ")}`;
  } catch {
    return Promise.resolve(undefined);
  }
  const known = versions.get(key);
  if (known && statSettled({ mtimeMs: st.mtimeMs }, known.readAt))
    return known.p;
  const readAt = Date.now();
  const p = new Promise<string | undefined>((resolve) => {
    let out = "";
    let done = false;
    const finish = (v: string | undefined) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(v);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(bin, [...args], {
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch {
      resolve(undefined);
      return;
    }
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        /* empty */
      }
      finish(undefined);
    }, timeoutMs);
    timer.unref?.();
    const take = (d: Buffer) => {
      if (out.length < 4096) out += d.toString("utf-8");
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    child.on("error", () => finish(undefined));
    child.on("close", (code) =>
      finish(code === 0 ? parseVersion(out) : undefined),
    );
  });
  versions.set(key, { p, readAt });
  return p;
}

export function versionOutput(
  bin: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  timeoutMs: number = VERSION_TIMEOUT_MS,
): Promise<{ ok: boolean; out: string; quarantined?: true }> {
  if (isQuarantined(bin))
    return Promise.resolve({ ok: false, out: "", quarantined: true });
  return new Promise((resolve) => {
    let out = "";
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ok, out });
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(bin, [...args], { env, stdio: ["ignore", "pipe", "pipe"] });
    } catch {
      resolve({ ok: false, out: "" });
      return;
    }
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        /* empty */
      }
      finish(false);
    }, timeoutMs);
    timer.unref?.();
    const take = (d: Buffer) => {
      if (out.length < 4096) out += d.toString("utf-8");
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    child.on("error", () => finish(false));
    child.on("close", (code) => finish(code === 0));
  });
}

export function clearVersionCache(): void {
  versions.clear();
}
