import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import type { RecordedProcessGroup } from "./process-group.js";
import { PS_MAX_BUFFER } from "./ps-buffer.js";

const C_ENV = { ...process.env, LC_ALL: "C", LANG: "C" };

function run(cmd: string, args: string[]): string | null {
  try {
    return execFileSync(cmd, args, {
      env: C_ENV,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
      maxBuffer: PS_MAX_BUFFER,
    });
  } catch (e) {
    const out = (e as { stdout?: unknown }).stdout;
    return typeof out === "string" ? out : null;
  }
}

export interface LegacyProbe {
  listeners(port: number): number[];
  cwd(pid: number): string | null;
  processes(): ProcRow[];
}

export interface ProcRow {
  pid: number;
  pgid: number;
  lstart: string;
  command: string;
}

export const hostProbe: LegacyProbe = {
  listeners(port) {
    const out = run("lsof", ["-nP", `-tiTCP:${port}`, "-sTCP:LISTEN"]) ?? "";
    return out
      .split("\n")
      .map((l) => Number(l.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
  },
  cwd(pid) {
    const out = run("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"]);
    const line = out?.split("\n").find((l) => l.startsWith("n"));
    return line ? line.slice(1) : null;
  },
  processes() {
    const out = run("ps", ["-A", "-o", "pid=,pgid=,stat=,lstart=,command="]);
    const rows: ProcRow[] = [];
    for (const line of (out ?? "").split("\n")) {
      const m = line
        .trim()
        .match(
          /^(\d+)\s+(\d+)\s+(\S+)\s+(\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s+(.*)$/,
        );
      if (!m || m[3].startsWith("Z")) continue;
      rows.push({
        pid: Number(m[1]),
        pgid: Number(m[2]),
        lstart: m[4].replace(/\s+/g, " "),
        command: m[5],
      });
    }
    return rows;
  },
};

export function shellWords(cmd: string): string[] {
  const words: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cmd))) words.push(m[1] ?? m[2] ?? m[3]);
  return words;
}

const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;

export function upTokens(upCommand: string): string[] {
  const words = shellWords(upCommand);
  let i = 0;
  while (i < words.length && ASSIGN.test(words[i])) i++;
  if (words[i] === "npx") {
    i++;
    while (i < words.length && words[i].startsWith("-")) i++;
  } else if (words[i] === "npm" && words[i + 1] === "exec") i += 2;
  return words.slice(i);
}

function inArgv(token: string, command: string): boolean {
  if (/\s/.test(token)) return command.includes(token);
  return shellWords(command).some(
    (w) => w === token || w.endsWith(`/${token}`) || w === `--${token}`,
  );
}

export function servicePort(svc: {
  port?: unknown;
  healthUrl?: string | null;
  upCommand?: string | null;
}): number | null {
  const ok = (n: number): number | null =>
    Number.isInteger(n) && n > 0 && n < 65536 ? n : null;
  if (svc.port !== undefined && svc.port !== null) {
    const p = ok(Number(svc.port));
    if (p) return p;
  }
  if (svc.healthUrl) {
    try {
      const u = new URL(svc.healthUrl);
      if (u.port) {
        const p = ok(Number(u.port));
        if (p) return p;
      }
    } catch {
      /* empty */
    }
  }
  const words = shellWords(svc.upCommand ?? "");
  for (let i = 0; i < words.length; i++) {
    const eq = words[i].match(/^--port=(\d+)$/);
    if (eq) return ok(Number(eq[1]));
    if ((words[i] === "--port" || words[i] === "-p") && words[i + 1]) {
      const p = ok(Number(words[i + 1]));
      if (p) return p;
    }
  }
  return null;
}

function realOrSelf(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

function inside(dir: string, root: string): boolean {
  const d = realOrSelf(dir);
  const r = realOrSelf(root);
  return d === r || d.startsWith(r.endsWith(path.sep) ? r : r + path.sep);
}

export type LegacyVerdict =
  | {
      kind: "adopted";
      group: RecordedProcessGroup;
      pid: number;
      port: number | null;
    }
  | {
      kind: "stale";
      busy?: LegacyBusy;
    };

export interface LegacyBusy {
  port: number;
  pid: number;
  cwd: string | null;
  reason: "outside" | "own-group" | "init";
}

export function busyListenerText(
  busy: LegacyBusy,
  repoPath: string,
  address: string,
): string {
  const head =
    `port ${busy.port} is in use by pid ${busy.pid}` +
    (busy.cwd ? ` (cwd ${busy.cwd})` : "");
  if (busy.reason === "own-group")
    return `${head}, in Den's own process group; not adopted`;
  if (busy.reason === "init")
    return `${head}, in process group 1 (init); not adopted`;
  return `${head}, outside ${repoPath}: not ${address}, left alone`;
}

function groupOf(
  member: ProcRow,
  rows: ProcRow[],
): RecordedProcessGroup | null {
  if (member.pgid <= 1) return null;
  const own = rows.find((r) => r.pid === process.pid);
  if (own && own.pgid === member.pgid) return null;
  const leader = rows.find((r) => r.pid === member.pgid);
  if (!leader) {
    return { pgid: member.pgid, startedAt: member.lstart };
  }
  return { pgid: member.pgid, startedAt: leader.lstart };
}

export function adoptLegacyProcess(
  rec: {
    repoPath: string;
    pid?: number;
    port: number | null;
    upCommand: string | null;
  },
  probe: LegacyProbe = hostProbe,
): LegacyVerdict {
  let rows: ProcRow[] | null = null;
  const procs = (): ProcRow[] => (rows ??= probe.processes());
  let busy: LegacyBusy | undefined;

  if (rec.port) {
    for (const pid of probe.listeners(rec.port)) {
      const cwd = probe.cwd(pid);
      const row = procs().find((r) => r.pid === pid);
      let reason: LegacyBusy["reason"] = "outside";
      if (cwd && row && inside(cwd, rec.repoPath)) {
        const group = groupOf(row, procs());
        if (group) return { kind: "adopted", group, pid, port: rec.port };
        reason = row.pgid <= 1 ? "init" : "own-group";
      }
      busy ??= { port: rec.port, pid, cwd, reason };
    }
  }

  if (typeof rec.pid === "number" && rec.pid > 0 && rec.upCommand) {
    const row = procs().find((r) => r.pid === rec.pid);
    const tokens = upTokens(rec.upCommand);
    if (row && tokens.length) {
      const members = procs().filter((r) => r.pgid === row.pgid);
      if (tokens.every((t) => members.some((m) => inArgv(t, m.command)))) {
        const group = groupOf(row, procs());
        if (group) return { kind: "adopted", group, pid: row.pid, port: null };
      }
    }
  }

  return busy ? { kind: "stale", busy } : { kind: "stale" };
}
