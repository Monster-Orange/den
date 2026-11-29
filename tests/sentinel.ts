import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export const SENTINEL_BINS = [
  "claude",
  "op",
  "doppler",
  "security",
  "launchctl",
  "sudo",
  "mkcert",
  "gh",
] as const;

export function sentinelDir(): string | null {
  return process.env.DEN_TEST_SENTINEL || null;
}

function logs(): string[] {
  const dir = sentinelDir();
  if (!dir) return [];
  const base = path.dirname(dir);
  try {
    return fs
      .readdirSync(base)
      .filter((f) => /^sentinel-calls-[\w-]+\.log$/.test(f))
      .map((f) => path.join(base, f));
  } catch {
    return [];
  }
}

function ownLog(): string | null {
  const dir = sentinelDir();
  if (!dir) return null;
  return path.join(
    path.dirname(dir),
    `sentinel-calls-${process.env.JEST_WORKER_ID ?? "0"}.log`,
  );
}

const lines = (f: string): string[] => {
  try {
    return fs
      .readFileSync(f, "utf-8")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
};

export type SentinelMark = Record<string, number>;

const mine = (f: string) => f === ownLog();

export function sentinelMark(): SentinelMark {
  return Object.fromEntries(
    logs()
      .filter(mine)
      .map((f) => [f, lines(f).length]),
  );
}

export function sentinelCalls(mark: SentinelMark = {}): string[] {
  return logs()
    .filter(mine)
    .flatMap((f) => lines(f).slice(mark[f] ?? 0));
}

export function clearSentinel(): void {
  const own = ownLog();
  if (own && fs.existsSync(own)) fs.writeFileSync(own, "");
}

const TMP_ROOTS = [
  os.tmpdir(),
  fs.realpathSync(os.tmpdir()),
  "/tmp",
  "/private/tmp",
];
export const isTmpDir = (p: string): boolean =>
  TMP_ROOTS.some((t) => p === t || p.startsWith(`${t.replace(/\/$/, "")}/`));

export function resolveOn(name: string, dirs: string[]): string | null {
  for (const d of dirs) {
    const f = path.join(d, name);
    try {
      fs.accessSync(f, fs.constants.X_OK);
      if (fs.statSync(f).isFile()) return f;
    } catch {
      /* empty */
    }
  }
  return null;
}

function sentinelFor(dir: string, names: string[]): string {
  if (names.length === SENTINEL_BINS.length) return dir;
  const sub = `${dir}-${names.join("-")}`;
  if (!fs.existsSync(sub)) {
    fs.mkdirSync(sub, { recursive: true });
    for (const n of names)
      fs.copyFileSync(path.join(dir, n), path.join(sub, n));
  }
  return sub;
}

export function withSentinel(PATH: string | undefined): string | undefined {
  const dir = sentinelDir();
  if (!dir) return PATH;
  const parts = (PATH ?? "/usr/bin:/bin").split(path.delimiter).filter(Boolean);
  if (parts.some((p) => p === dir || p.startsWith(`${dir}-`))) return PATH;
  const real = SENTINEL_BINS.filter((n) => {
    const f = resolveOn(n, parts);
    return f !== null && !isTmpDir(path.dirname(f));
  });
  if (!real.length) return PATH;
  let i = 0;
  while (i < parts.length && isTmpDir(parts[i]!)) i++;
  parts.splice(i, 0, sentinelFor(dir, [...real]));
  return parts.join(path.delimiter);
}

const GUARDED = Symbol.for("den.test.sentinelSpawnGuard");
type CP = typeof import("child_process");
const SPAWNERS = [
  "spawn",
  "spawnSync",
  "exec",
  "execSync",
  "execFile",
  "execFileSync",
  "fork",
] as const;

function guardOpts(a: unknown): unknown {
  if (!a || typeof a !== "object" || Array.isArray(a)) return a;
  const o = a as { env?: NodeJS.ProcessEnv };
  if (!o.env) return a;
  const env: NodeJS.ProcessEnv = { ...o.env, PATH: withSentinel(o.env.PATH) };
  if (env.PATH === undefined) delete env.PATH;
  const worker = process.env.JEST_WORKER_ID;
  if (worker && !env.JEST_WORKER_ID) env.DEN_SENTINEL_WORKER ??= worker;
  if (process.env.DEN_SYSTEM_SUDO && !env.DEN_SYSTEM_SUDO)
    env.DEN_SYSTEM_SUDO = process.env.DEN_SYSTEM_SUDO;
  return { ...o, env };
}

export function guardSpawns(cp: CP): void {
  if (!sentinelDir()) return;
  const mod = cp as unknown as Record<string | symbol, unknown>;
  if (mod[GUARDED]) return;
  mod[GUARDED] = true;
  for (const name of SPAWNERS) {
    const orig = mod[name] as (...a: unknown[]) => unknown;
    if (typeof orig !== "function") continue;
    const wrap = (f: (...a: unknown[]) => unknown) =>
      function (this: unknown, ...args: unknown[]) {
        return f.apply(
          this,
          args.map((a, i) => (i === 0 ? a : guardOpts(a))),
        );
      };
    const guarded = wrap(orig) as unknown as Record<symbol, unknown>;
    for (const k of Object.getOwnPropertySymbols(orig)) {
      const v = (orig as unknown as Record<symbol, unknown>)[k];
      guarded[k] =
        typeof v === "function" ? wrap(v as (...a: unknown[]) => unknown) : v;
    }
    mod[name] = guarded;
  }
}
