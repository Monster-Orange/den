import { AsyncLocalStorage } from "async_hooks";

import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { execFileSync } from "child_process";
import { CLI_SPAWN_TIMEOUT_MS } from "../shared/constants.js";

import { product } from "../shared/product.js";
let _sudoPassword: string | null = null;
const lockScope = new AsyncLocalStorage<{ closed: boolean }>();

export function inRequestLockScope<T>(fn: () => T): T {
  return lockScope.run({ closed: false }, fn);
}

export function closeLockForThisRequest(): void {
  const s = lockScope.getStore();
  if (s) s.closed = true;
}

export function lockClosedHere(): boolean {
  return lockScope.getStore()?.closed === true;
}
let _sudoDir: string | null = null;
let _askDir: string | null = null;

export function tempParentProblem(
  dir: string,
  uid: number | undefined = process.getuid?.(),
): string | null {
  let st: fs.Stats;
  try {
    st = fs.statSync(dir);
  } catch {
    return "it is missing";
  }
  if (!st.isDirectory()) return "it is not a folder";
  if (uid === undefined || st.uid === uid) return null;
  if (st.uid !== 0) return "someone else owns it";
  if (st.mode & 0o1000) return null;
  if ((st.mode & 0o022) === 0) return null;
  return "others can write to it and it has no sticky bit";
}

function tempCandidates(): string[] {
  const tmp = process.env.TMPDIR?.replace(/\/+$/, "") || os.tmpdir();
  return [...new Set([tmp, os.tmpdir(), "/tmp"])];
}

function safeTempParent(): string | null {
  return tempCandidates().find((d) => tempParentProblem(d) === null) ?? null;
}

function shimDirPrefix(): string {
  const tmp = safeTempParent() ?? tempCandidates()[0];
  return path.join(tmp, `${product().cli}-sudo-`);
}

export function privateDirProblem(
  dir: string,
  uid: number | undefined = process.getuid?.(),
): string | null {
  let st: fs.Stats;
  try {
    st = fs.lstatSync(dir);
  } catch {
    return "it is missing";
  }
  if (st.isSymbolicLink()) return "it is a link";
  if (!st.isDirectory()) return "it is not a folder";
  if (uid !== undefined && st.uid !== uid) return "someone else owns it";
  if ((st.mode & 0o777) !== 0o700) return "its mode isn't 0700";
  return null;
}

function makeShimDir(): string {
  const parent = safeTempParent();
  if (!parent)
    throw new Error(
      `The sudo store's folder can't be made: no temp folder is safe (${tempCandidates()
        .map((d) => `${d}: ${tempParentProblem(d)}`)
        .join("; ")}). Set TMPDIR to a folder only you can write to.`,
    );
  const dir = fs.mkdtempSync(path.join(parent, `${product().cli}-sudo-`));
  fs.chmodSync(dir, 0o700);
  const problem = privateDirProblem(dir);
  if (problem) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* empty */
    }
    throw new Error(`The sudo store's folder can't be used: ${problem}.`);
  }
  fs.writeFileSync(path.join(dir, "pid"), `${process.pid}\n`, {
    mode: 0o600,
    flag: "wx",
  });
  return dir;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function sweepStaleSudoDirs(): void {
  try {
    sweep();
  } catch {
    /* empty */
  }
}

function sweep(): void {
  if (!safeTempParent()) return;
  const prefix = shimDirPrefix();
  const parent = path.dirname(prefix);
  const base = path.basename(prefix);
  let names: string[];
  try {
    names = fs.readdirSync(parent);
  } catch {
    return;
  }
  for (const name of names) {
    if (!name.startsWith(base)) continue;
    const dir = path.join(parent, name);
    if (dir === _sudoDir || dir === _askDir) continue;
    if (privateDirProblem(dir) && !ownFolder(dir)) continue;
    let pid = Number(/^(\d+)(?:-ask)?$/.exec(name.slice(base.length))?.[1]);
    if (!pid) {
      try {
        pid = Number(fs.readFileSync(path.join(dir, "pid"), "utf-8").trim());
      } catch {
        continue;
      }
    }
    if (!Number.isSafeInteger(pid) || pid <= 0 || alive(pid)) continue;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* empty */
    }
  }
}

function ownFolder(dir: string): boolean {
  try {
    const st = fs.lstatSync(dir);
    return (
      !st.isSymbolicLink() &&
      st.isDirectory() &&
      st.uid === (process.getuid?.() ?? st.uid)
    );
  } catch {
    return false;
  }
}

export const SYSTEM_SUDO = "/usr/bin/sudo";

export function systemSudo(env: NodeJS.ProcessEnv = process.env): string {
  const v = env.DEN_SYSTEM_SUDO;
  return v && path.isAbsolute(v) ? v : SYSTEM_SUDO;
}

function isExecutableFile(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

export function realSudoPath(
  envPath: string = process.env.PATH ?? "",
  system: string = systemSudo(),
): string {
  if (isExecutableFile(system)) return system;
  const prefix = shimDirPrefix();
  for (const dir of envPath.split(path.delimiter)) {
    if (!dir || dir.startsWith(prefix)) continue;
    const file = path.join(dir, "sudo");
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch {
      /* empty */
    }
  }
  return system;
}

function shq(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

export function setSudoPassword(password: string): void {
  const dir =
    _sudoDir && !privateDirProblem(_sudoDir) ? _sudoDir : makeShimDir();
  _sudoPassword = password;
  const pwFile = path.join(dir, "pw");
  fs.writeFileSync(pwFile, password + "\n", { mode: 0o600 });
  const wrapper = path.join(dir, "sudo");
  fs.writeFileSync(
    wrapper,
    `#!/bin/sh\nexec ${shq(realSudoPath())} -S "$@" < ${shq(pwFile)}\n`,
    { mode: 0o700 },
  );
  _sudoDir = dir;
}

export const NEEDS_SUDO_MARK = "needs-sudo:";

function askShim(): string {
  const real = shq(realSudoPath());
  const mark = `${product().cli}: ${NEEDS_SUDO_MARK}`;
  return [
    "#!/bin/sh",
    `# ${product().title}: no admin password is held (LK-0).`,
    `REAL=${real}`,
    'case " $* " in *" -S "*) exec "$REAL" "$@";; esac',
    'if "$REAL" -n true >/dev/null 2>&1; then exec "$REAL" -n "$@"; fi',
    'err=$(mktemp "${TMPDIR:-/tmp}/sudo-err.XXXXXX") || exit 1',
    '"$REAL" -n "$@" 2>"$err"; rc=$?',
    'if [ "$rc" -ne 0 ] && grep -qi -e "password is required" -e "terminal is required" "$err"; then',
    '  rm -f "$err"',
    `  printf '%s sudo %s\\n' ${shq(mark)} "$*" >&2`,
    "  exit 1",
    "fi",
    'cat "$err" >&2; rm -f "$err"; exit "$rc"',
    "",
  ].join("\n");
}

function ensureAskDir(): string | null {
  if (_askDir) return _askDir;
  try {
    const dir = makeShimDir();
    fs.writeFileSync(path.join(dir, "sudo"), askShim(), { mode: 0o700 });
    _askDir = dir;
  } catch {
    return null;
  }
  return _askDir;
}

export function clearSudoPassword(): void {
  _sudoPassword = null;
  if (_sudoDir) {
    try {
      fs.rmSync(_sudoDir, { recursive: true });
    } catch {
      /* empty */
    }
    _sudoDir = null;
  }
}

export function clearSudoShims(): void {
  clearSudoPassword();
  if (_askDir) {
    try {
      fs.rmSync(_askDir, { recursive: true });
    } catch {
      /* empty */
    }
    _askDir = null;
  }
}

function shimEnv(dir: string | null): NodeJS.ProcessEnv {
  if (!dir) return {};
  const currentPath = process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin";
  return { PATH: `${dir}:${currentPath}` };
}

export function getSudoEnv(): NodeJS.ProcessEnv {
  return lockClosedHere() ? {} : shimEnv(_sudoDir ?? ensureAskDir());
}

export function getAskingSudoEnv(): NodeJS.ProcessEnv {
  return lockClosedHere() ? {} : shimEnv(ensureAskDir());
}

export interface NeedsSudo {
  type: "needs-sudo";
  command?: string;
  step?: string;
}

const MAX_COMMAND = 200;
const NATIVE_ASK =
  /^\s*sudo: (?:a password is required|a terminal is required to read the password)/;

export function needsSudoOf(line: string): { command?: string } | null {
  const i = line.indexOf(NEEDS_SUDO_MARK);
  if (i >= 0) {
    const command = line
      .slice(i + NEEDS_SUDO_MARK.length)
      .trim()
      .slice(0, MAX_COMMAND);
    return command ? { command } : {};
  }
  return NATIVE_ASK.test(line) ? {} : null;
}

export function watchSudo(
  emit: (obj: unknown) => void,
  step?: string,
): (obj: unknown) => void {
  let current = step;
  const said = new Set<string>();
  return (obj) => {
    emit(obj);
    const o = obj as { type?: unknown; text?: unknown } | null;
    if (!o || typeof o.text !== "string") return;
    if (o.type === "label") {
      current = o.text;
      return;
    }
    if (o.type !== "line" && o.type !== "error") return;
    const hit = needsSudoOf(o.text);
    if (!hit) return;
    const key = `${current ?? ""}\u0000${hit.command ?? ""}`;
    if (said.has(key)) return;
    said.add(key);
    const ev: NeedsSudo = {
      type: "needs-sudo",
      ...(hit.command ? { command: hit.command } : {}),
      ...(current ? { step: current } : {}),
    };
    emit(ev);
  };
}

export function prewarmSudo(): void {
  if (!_sudoPassword || lockClosedHere()) return;
  try {
    execFileSync(realSudoPath(), ["-S", "-v"], {
      input: _sudoPassword + "\n",
      stdio: ["pipe", "pipe", "pipe"],
      timeout: CLI_SPAWN_TIMEOUT_MS,
    });
  } catch {
    /* empty */
  }
}

export function hasSudoPassword(): boolean {
  return _sudoDir !== null && !lockClosedHere();
}

let _passwordlessCache: { value: boolean; at: number } | null = null;
const PASSWORDLESS_TTL_MS = 60_000;

export function hasPasswordlessSudo(): boolean {
  if (lockClosedHere()) return false;
  const now = Date.now();
  if (_passwordlessCache && now - _passwordlessCache.at < PASSWORDLESS_TTL_MS) {
    return _passwordlessCache.value;
  }
  let value = false;
  try {
    execFileSync(realSudoPath(), ["-n", "true"], {
      stdio: ["ignore", "ignore", "ignore"],
      timeout: CLI_SPAWN_TIMEOUT_MS,
    });
    value = true;
  } catch {
    value = false;
  }
  _passwordlessCache = { value, at: now };
  return value;
}
