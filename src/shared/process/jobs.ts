import { execFileSync } from "child_process";
import { PS_MAX_BUFFER } from "./ps-buffer.js";
import { redactSecrets } from "../../secrets/redact.js";
import { ENV_HOLD_END } from "../agents/env-hold.js";

export interface ProcessRow {
  pid: number;
  ppid: number;
  secs?: number;
  command: string;
}

export function etimeSecs(v: string): number | undefined {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(v.trim());
  if (!m) return undefined;
  return (+(m[1] ?? 0) * 24 + +(m[2] ?? 0)) * 3600 + +m[3] * 60 + +m[4];
}

export function readProcesses(): ProcessRow[] {
  try {
    const out = execFileSync("ps", ["-A", "-o", "pid=,ppid=,etime=,command="], {
      encoding: "utf-8",
      maxBuffer: PS_MAX_BUFFER,
      timeout: 5_000,
    });
    const rows: ProcessRow[] = [];
    for (const line of out.split("\n")) {
      const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
      if (!m) continue;
      const secs = etimeSecs(m[3]);
      rows.push({
        pid: +m[1],
        ppid: +m[2],
        ...(secs !== undefined ? { secs } : {}),
        command: m[4],
      });
    }
    return rows;
  } catch {
    return [];
  }
}

function afterEnvHold(command: string): string | null {
  const at = command.indexOf(ENV_HOLD_END);
  return at < 0 ? null : command.slice(at + ENV_HOLD_END.length);
}

function onlyEnvHold(command: string): boolean {
  const rest = afterEnvHold(command)
    ?.replace(/\\012/g, " ")
    .replace(/\bexport \w+=(?:'[^']*'|"[^"$`\\]*"|[\w./:@%+=,-]*)/g, "")
    .replace(/\\?<\s*\/dev\/null/, "")
    .replace(/&&\s*pwd -P >\|\s*[\w./+-]+/, "")
    .replace(/[\s;&|]+/g, "");
  return rest === "";
}

export function jobsUnder(
  root: number,
  job: RegExp,
  rows: readonly ProcessRow[],
): ProcessRow[] {
  const kids = new Map<number, ProcessRow[]>();
  for (const r of rows) {
    const k = kids.get(r.ppid);
    if (k) k.push(r);
    else kids.set(r.ppid, [r]);
  }
  const out: ProcessRow[] = [];
  const seen = new Set<number>([root]);
  const todo = [root];
  while (todo.length) {
    for (const r of kids.get(todo.pop()!) ?? []) {
      if (seen.has(r.pid)) continue;
      seen.add(r.pid);
      if (job.test(r.command) && !onlyEnvHold(r.command)) out.push(r);
      todo.push(r.pid);
    }
  }
  return out;
}

export const JOB_COMMAND_MAX = 80;

export function jobCommandOf(command: string): string {
  const m = /\beval '((?:[^']|'\\''|'"'"')*)'/.exec(
    afterEnvHold(command) ?? command,
  );
  const raw = m
    ? m[1].replace(/'\\''|'"'"'/g, "'")
    : command.replace(
        /^\S*sh\s+-c\s+(?:-l\s+)?(?:\.|source)\s+\S*shell-snapshots\/\S+\s*(?:;|&&)\s*/,
        "",
      );
  const one = redactSecrets(raw)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return one.length > JOB_COMMAND_MAX
    ? `${one.slice(0, JOB_COMMAND_MAX - 1)}…`
    : one;
}
