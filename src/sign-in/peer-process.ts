import * as fs from "fs";
import { execFile, spawnSync } from "child_process";
import { lookup, lookupTimeouts, LookupTimeoutError } from "../shared/proc-lookup.js";

export const DARWIN_LSOF = "/usr/sbin/lsof";
export const DARWIN_PS = "/bin/ps";

export interface PeerDeps {
  platform?: NodeJS.Platform;
  run?: (cmd: string, args: string[]) => string;
  read?: (p: string) => string;
  readlink?: (p: string) => string;
  readdir?: (p: string) => string[];
  self?: number;
}

const defaults = (d: PeerDeps) => ({
  platform: d.platform ?? process.platform,
  run:
    d.run ??
    ((cmd: string, args: string[]) => {
      try {
        return lookup(cmd, args, spawnSync);
      } catch (e) {
        if (e instanceof LookupTimeoutError) return "";
        throw e;
      }
    }),
  read: d.read ?? ((p: string) => fs.readFileSync(p, "utf8")),
  readlink: d.readlink ?? ((p: string) => fs.readlinkSync(p)),
  readdir: d.readdir ?? ((p: string) => fs.readdirSync(p)),
  self: d.self ?? process.pid,
});

export function loopbackPeerPid(
  port: number,
  d: PeerDeps = {},
  to?: number,
): number | null {
  if (!validPort(port)) return null;
  if (to !== undefined && !validPort(to)) return null;
  const o = defaults(d);
  try {
    if (o.platform === "darwin") return darwinPeer(port, to, o);
    if (o.platform === "linux") return linuxPeer(port, to, o);
  } catch {
    return null;
  }
  return null;
}

const validPort = (p: number) => Number.isInteger(p) && p > 0 && p <= 65535;

const lsofArgs = (port: number) => [
  "-nP",
  "-w",
  `-iTCP:${port}`,
  "-sTCP:ESTABLISHED",
  "-a",
  "-Fpn",
];

function darwinPeer(
  port: number,
  to: number | undefined,
  o: ReturnType<typeof defaults>,
): number | null {
  return one(lsofPids(o.run(DARWIN_LSOF, lsofArgs(port)), port, to, o.self));
}

const one = (found: Set<number>): number | null =>
  found.size === 1 ? [...found][0] : null;

function lsofPids(
  out: string,
  port: number,
  to: number | undefined,
  self: number,
): Set<number> {
  const found = new Set<number>();
  let pid = 0;
  for (const line of out.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (line.startsWith("n") && pid > 0) {
      const [local = "", remote = ""] = line.slice(1).split("->");
      if (
        isLoopbackEnd(local, port) &&
        (to === undefined || isLoopbackEnd(remote, to)) &&
        pid !== self
      )
        found.add(pid);
    }
  }
  return found;
}

function isLoopbackEnd(end: string, port: number): boolean {
  const m = /^(.*):(\d+)$/.exec(end);
  if (!m || Number(m[2]) !== port) return false;
  const host = m[1].replace(/^\[|\]$/g, "");
  return (
    host === "::1" ||
    /^127\.\d+\.\d+\.\d+$/.test(host) ||
    host === "::ffff:127.0.0.1"
  );
}

function linuxPeer(
  port: number,
  to: number | undefined,
  o: ReturnType<typeof defaults>,
): number | null {
  const scan = linuxScan(port, to, o);
  let step = scan.next();
  while (!step.done) step = scan.next();
  return step.value.miss ? null : one(step.value.pids);
}

const SCAN_SLICE_MS = 4;

async function linuxPids(
  port: number,
  to: number | undefined,
  o: ReturnType<typeof defaults>,
): Promise<LinuxFound> {
  const scan = linuxScan(port, to, o);
  let since = performance.now();
  let step = scan.next();
  while (!step.done) {
    if (performance.now() - since >= SCAN_SLICE_MS) {
      await new Promise<void>((r) => setImmediate(r));
      since = performance.now();
    }
    step = scan.next();
  }
  return step.value;
}

type LinuxFound = { pids: Set<number>; miss?: "none" | "several" };

function* linuxScan(
  port: number,
  to: number | undefined,
  o: ReturnType<typeof defaults>,
): Generator<void, LinuxFound> {
  const hex4 = (n: number) => n.toString(16).toUpperCase().padStart(4, "0");
  const hex = hex4(port);
  const toHex = to === undefined ? undefined : hex4(to);
  const inodes = new Set<string>();
  for (const f of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let text = "";
    try {
      text = o.read(f);
    } catch {
      continue;
    }
    for (const line of text.split("\n").slice(1)) {
      const c = line.trim().split(/\s+/);
      if (c.length < 10 || c[3] !== "01") continue;
      const [addr, p] = c[1].split(":");
      if (p !== hex || !linuxLoopback(addr)) continue;
      if (toHex !== undefined) {
        const [raddr, rp] = c[2].split(":");
        if (rp !== toHex || !linuxLoopback(raddr)) continue;
      }
      inodes.add(c[9]);
    }
  }
  if (inodes.size !== 1)
    return { pids: new Set(), miss: inodes.size ? "several" : "none" };
  const want = `socket:[${[...inodes][0]}]`;
  const found = new Set<number>();
  for (const name of o.readdir("/proc")) {
    yield;
    if (!/^\d+$/.test(name)) continue;
    const pid = Number(name);
    if (pid === o.self) continue;
    let fds: string[];
    try {
      fds = o.readdir(`/proc/${name}/fd`);
    } catch {
      continue;
    }
    for (const fd of fds) {
      yield;
      try {
        if (o.readlink(`/proc/${name}/fd/${fd}`) === want) {
          found.add(pid);
          break;
        }
      } catch {
        /* empty */
      }
    }
  }
  return { pids: found };
}

function linuxLoopback(addr: string): boolean {
  if (addr.length === 8) return addr.endsWith("7F");
  return (
    addr === "00000000000000000000000001000000" ||
    /^0000000000000000FFFF0000[0-9A-F]{6}7F$/.test(addr)
  );
}

export function descendsFrom(
  pid: number,
  root: number,
  d: PeerDeps = {},
): boolean {
  if (!(pid > 0) || !(root > 0)) return false;
  const o = defaults(d);
  let parent: (p: number) => number | null;
  try {
    if (o.platform === "linux") parent = procParent(o);
    else if (o.platform === "darwin") {
      const table = psTable(o.run(DARWIN_PS, ["-axo", "pid=,ppid="]));
      parent = (p) => table.get(p) ?? null;
    } else return false;
    let p: number | null = pid;
    for (let i = 0; i < 64 && p !== null && p > 1; i++) {
      if (p === root) return true;
      p = parent(p);
    }
    return p === root;
  } catch {
    return false;
  }
}

export function parentLine(pid: number, d: PeerDeps = {}): number[] | null {
  if (!(pid > 0)) return null;
  const o = defaults(d);
  try {
    let parent: (p: number) => number | null;
    if (o.platform === "linux") parent = procParent(o);
    else if (o.platform === "darwin") {
      const table = psTable(o.run(DARWIN_PS, PS_ARGS));
      if (!table.has(pid)) return null;
      parent = (p) => table.get(p) ?? null;
    } else return null;
    const line = [pid];
    let p = pid;
    for (let i = 0; i < 64; i++) {
      if (p <= 1) return line;
      const q = parent(p);
      if (q === null || !(q >= 0)) return null;
      if (q > 0) line.push(q);
      p = q;
    }
    return null;
  } catch {
    return null;
  }
}

const procParent =
  (o: { read: (p: string) => string }) =>
  (p: number): number | null => {
    const s = o.read(`/proc/${p}/stat`);
    const rest = s.slice(s.lastIndexOf(")") + 2).split(" ");
    const pp = Number(rest[1]);
    return Number.isInteger(pp) ? pp : null;
  };

function psTable(out: string): Map<number, number> {
  const table = new Map<number, number>();
  for (const line of out.split("\n")) {
    const [a, b] = line.trim().split(/\s+/).map(Number);
    if (a > 0 && Number.isInteger(b)) table.set(a, b);
  }
  return table;
}

function lineOf(pid: number, parent: (p: number) => number | null): number[] {
  const line = [pid];
  let p: number | null = pid;
  for (let i = 0; i < 64 && p !== null && p > 1; i++) {
    try {
      p = parent(p);
    } catch {
      p = null;
    }
    if (p !== null && p > 0) line.push(p);
  }
  return line;
}

const PS_ARGS = ["-axo", "pid=,ppid="];
let PS: { at: number; out: Promise<string> } | null = null;

function sharedPs(asked: number): Promise<string> {
  if (PS && PS.at >= asked) return PS.out;
  PS = { at: Date.now(), out: runAsync(DARWIN_PS, PS_ARGS) };
  return PS.out;
}

export interface AsyncPeerDeps extends Omit<PeerDeps, "run"> {
  run?: (cmd: string, args: string[]) => Promise<string>;
}

export async function runAsync(
  cmd: string,
  args: string[],
  timeouts: readonly number[] = lookupTimeouts(),
): Promise<string> {
  for (const timeout of timeouts) {
    const r = await new Promise<{ out: string; timedOut: boolean }>((res) => {
      execFile(cmd, args, { encoding: "utf8", timeout }, (err, stdout) => {
        const e = err as (NodeJS.ErrnoException & { killed?: boolean }) | null;
        res({
          out: e ? "" : stdout,
          timedOut: !!e && (e.killed === true || e.code === "ETIMEDOUT"),
        });
      });
    });
    if (!r.timedOut) return r.out;
  }
  return "";
}

export async function runAsyncStrict(
  cmd: string,
  args: string[],
  timeouts: readonly number[] = lookupTimeouts(),
): Promise<string> {
  for (const timeout of timeouts) {
    const r = await new Promise<
      { out: string } | { timedOut: true } | { error: Error }
    >((res) => {
      execFile(cmd, args, { encoding: "utf8", timeout }, (err, stdout) => {
        if (!err) return res({ out: stdout });
        const { killed, code } = err as { killed?: boolean; code?: unknown };
        if (killed === true || code === "ETIMEDOUT")
          return res({ timedOut: true });
        if (typeof code === "number") return res({ out: stdout ?? "" });
        res({ error: err });
      });
    });
    if ("out" in r) return r.out;
    if ("error" in r) throw r.error;
  }
  throw new LookupTimeoutError(cmd);
}

export type LookupMiss = "timeout" | "failed" | "none" | "several";

export type PeerFind =
  | { line: number[] }
  | { miss: LookupMiss; lines?: number[][] };

function wholeLines(
  pids: Set<number>,
  parent: (p: number) => number | null,
): { lines?: number[][] } {
  const lines = [...pids].sort((a, b) => a - b).map((p) => lineOf(p, parent));
  return lines.every((l) => l[l.length - 1] === 1) ? { lines } : {};
}

const missOf = (e: unknown): LookupMiss =>
  e instanceof LookupTimeoutError ? "timeout" : "failed";

export async function loopbackPeerFind(
  port: number,
  to: number | undefined,
  d: AsyncPeerDeps = {},
): Promise<PeerFind> {
  if (!validPort(port)) return { miss: "none" };
  if (to !== undefined && !validPort(to)) return { miss: "none" };
  const platform = d.platform ?? process.platform;
  const self = d.self ?? process.pid;
  const asked = Date.now();
  if (platform === "darwin") {
    const run = d.run ?? ((c: string, a: string[]) => runAsyncStrict(c, a));
    let pids: Set<number>;
    try {
      pids = lsofPids(await run(DARWIN_LSOF, lsofArgs(port)), port, to, self);
    } catch (e) {
      return { miss: missOf(e) };
    }
    if (!pids.size) return { miss: "none" };
    let table: Map<number, number> | null = null;
    try {
      table = psTable(
        await (d.run ? run(DARWIN_PS, PS_ARGS) : sharedPs(asked)),
      );
    } catch {
      table = null;
    }
    const parent = (p: number) => table?.get(p) ?? null;
    if (pids.size > 1)
      return { miss: "several", ...(table ? wholeLines(pids, parent) : {}) };
    const pid = [...pids][0];
    return { line: table ? lineOf(pid, parent) : [pid] };
  }
  if (platform === "linux") {
    try {
      const o = defaults({ ...d, run: () => "" });
      const f = await linuxPids(port, to, o);
      if (f.miss) return { miss: f.miss };
      if (!f.pids.size) return { miss: "none" };
      if (f.pids.size > 1)
        return { miss: "several", ...wholeLines(f.pids, procParent(o)) };
      return { line: lineOf([...f.pids][0], procParent(o)) };
    } catch {
      return { miss: "failed" };
    }
  }
  return { miss: "failed" };
}

export async function loopbackPeerLine(
  port: number,
  to: number | undefined,
  d: AsyncPeerDeps = {},
): Promise<number[] | null> {
  const f = await loopbackPeerFind(port, to, d);
  return "line" in f ? f.line : null;
}
