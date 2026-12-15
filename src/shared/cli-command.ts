import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";

export interface CliResolveDeps {
  pathEnv?: string;
  isExecutable?: (file: string) => boolean;
  realpath?: (file: string) => string | null;
  home?: string;
  readHead?: (file: string) => string | null;
}

const defaultExecutable = (file: string): boolean => {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const defaultReadHead = (file: string): string | null => {
  try {
    const fd = fs.openSync(file, "r");
    try {
      const buf = Buffer.alloc(4096);
      const n = fs.readSync(fd, buf, 0, buf.length, 0);
      return buf.subarray(0, n).toString("utf8");
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
};
const defaultRealpath = (file: string): string | null => {
  try {
    return fs.realpathSync(file);
  } catch {
    return null;
  }
};

export function distributionBin(
  cli: string,
  distRoot: string,
  engineRoot: string,
  isExecutable: (file: string) => boolean = defaultExecutable,
): string | null {
  for (const f of [
    path.join(distRoot, "bin", cli),
    path.join(engineRoot, "bin", "den"),
  ])
    if (isExecutable(f)) return f;
  return null;
}

export function findOnPath(
  name: string,
  pathEnv: string,
  isExecutable: (file: string) => boolean = defaultExecutable,
): string | null {
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir)) continue;
    const f = path.join(dir, name);
    if (isExecutable(f)) return f;
  }
  return null;
}

export function cliPrefix(
  cli: string,
  distRoot: string,
  engineRoot: string,
  deps: CliResolveDeps = {},
): string {
  const isExec = deps.isExecutable ?? defaultExecutable;
  const real = deps.realpath ?? defaultRealpath;
  const bin = distributionBin(cli, distRoot, engineRoot, isExec);
  if (!bin) return cli;
  const b = real(bin);
  const runsBin = (f: string | null): boolean => {
    if (!f || b === null) return false;
    if (real(f) === b) return true;
    const head = (deps.readHead ?? defaultReadHead)(f);
    return (
      head !== null &&
      head.startsWith("#!") &&
      new RegExp(`(^|\\s)exec\\s+"?(${esc(bin)}|${esc(b)})"?(\\s|$)`, "m").test(head)
    );
  };
  const hit = findOnPath(cli, deps.pathEnv ?? process.env.PATH ?? "", isExec);
  if (hit) return runsBin(hit) ? cli : bin;
  const home = deps.home ?? os.homedir();
  const own = findOnPath(
    cli,
    [path.join(home, "bin"), path.join(home, ".local", "bin")].join(":"),
    isExec,
  );
  return runsBin(own) ? cli : bin;
}

export function shellQuote(s: string): string {
  if (s !== "" && /^[A-Za-z0-9_@%+=:,./-]+$/.test(s)) return s;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

export function cliCommand(prefix: string, ...args: string[]): string {
  return [prefix, ...args].map(shellQuote).join(" ");
}

export function sshCommand(target: string, remote: string): string {
  return `ssh ${shellQuote(target)} ${shellQuote(remote)}`;
}

export function hostOfHeader(host: string | undefined): string {
  const h = String(host ?? "")
    .trim()
    .toLowerCase();
  if (!h) return "";
  const v6 = /^\[([^\]]+)\](?::\d+)?$/.exec(h);
  if (v6) return v6[1];
  return h.replace(/:\d+$/, "").replace(/\.$/, "");
}

export function isIpLiteral(host: string): boolean {
  return net.isIP(host.replace(/^\[|\]$/g, "")) !== 0;
}

export function sshTarget(
  hostHeader: string | undefined,
  fallback: string,
): string {
  const h = hostOfHeader(hostHeader);
  return /^[a-z0-9._:-]+$/.test(h) && !h.startsWith("-") ? h : fallback;
}

const SSH_USER_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/;

export function parseSshUser(v: unknown): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string" || (v.trim() !== "" && !SSH_USER_RE.test(v.trim())))
    throw new Error(
      `web.ssh_user must be an account name (letters, digits, ".", "_", "-"), or "" to leave it off; got ${JSON.stringify(v)}`,
    );
  return v.trim();
}

export function sshUser(setting: string | undefined, osUser: string): string {
  if (setting !== undefined) return setting;
  return SSH_USER_RE.test(osUser) ? osUser : "";
}

export function sshLogin(target: string, user: string): string {
  return user ? `${user}@${target}` : target;
}

export function sshBlock(target: string, user: string, cmd: string) {
  const login = sshLogin(target, user);
  return {
    target,
    user,
    name: !isIpLiteral(target),
    login: sshCommand(login, cmd),
    connect: cliCommand("ssh", login),
  };
}

export function shortHostname(hostname: string): string {
  const h = hostname.trim();
  if (!h || isIpLiteral(h)) return h;
  return h.split(".")[0] || h;
}

export const MACHINE_NAME_MAX = 64;

export function parseMachineName(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string")
    throw new Error(
      `web.machine_name must be a name (text), got ${JSON.stringify(v)}`,
    );
  const s = v.trim();
  if (!s) return null;
  if (
    s.length > MACHINE_NAME_MAX ||
    [...s].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)
  )
    throw new Error(
      `web.machine_name must be one line of at most ${MACHINE_NAME_MAX} characters`,
    );
  return s;
}

export function machineLabel(
  machineName: string | null | undefined,
  hostname: string,
): string {
  const m = (machineName ?? "").trim();
  return m || shortHostname(hostname) || "this machine";
}

export function patchMachineName(
  target: object,
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  const user = target as Record<string, unknown>;
  let name: string | null;
  try {
    name = parseMachineName(v);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  const web = { ...((user.web as Record<string, unknown>) ?? {}) };
  if (name) web.machine_name = name;
  else delete web.machine_name;
  if (Object.keys(web).length) user.web = web;
  else delete user.web;
  return { ok: true };
}

export function machineNameSetting(user: {
  web?: Record<string, unknown>;
}): string | null {
  try {
    return parseMachineName(user.web?.machine_name);
  } catch {
    return null;
  }
}

export function sshMachineName(hostname: string): string {
  const h = String(hostname).trim().replace(/\.$/, "");
  const short = h.replace(/\.(localdomain|local)$/i, "");
  return short.includes(".") ? h : `${short}.local`;
}
