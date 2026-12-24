import { spawn, spawnSync, type ChildProcess } from "child_process";
import * as os from "os";
import { withoutAddedOp } from "../../secrets/command-op.js";
import { redactSecrets } from "../../secrets/redact.js";
import { assertStackFree } from "./claims.js";
import { projectName } from "./render.js";
import {
  assertStackOwned,
  baseArgs,
  interpolationEnv,
  projectOwnership,
  repoDir,
  type StackContext,
} from "./runtime.js";
import type { StackConfig } from "./types.js";

export const EXEC_TIMEOUT_SECONDS = 300;
export const EXEC_MAX_TIMEOUT_SECONDS = 3600;
export const EXEC_OUTPUT_CAP = 64 * 1024;
export const EXEC_ARGV_SHOWN_MAX = 1500;
const PROGRAM_MAX = 120;
const NAME_MAX = 63;
const REDACT_SLACK = 4096;
const ASK_TIMEOUT_MS = 5000;
const TIMED_OUT = 124;
const SERVICE_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const HIDDEN: readonly (readonly [number, number])[] = [
  [0x7f, 0x9f],
  [0xad, 0xad],
  [0x61c, 0x61c],
  [0x180e, 0x180e],
  [0x2000, 0x200f],
  [0x2028, 0x202e],
  [0x2060, 0x2069],
  [0x2800, 0x2800],
  [0x3164, 0x3164],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xe0000, 0xe007f],
  [0xe0100, 0xe01ef],
];

export interface ExecOutcome {
  exitCode: number;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  truncated: { stdout: boolean; stderr: boolean };
}

const IGNORABLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}]/u;

function spelled(text: string): string {
  let out = "";
  for (const c of text) {
    const cp = c.codePointAt(0) ?? 0;
    const hex = cp.toString(16);
    out +=
      IGNORABLE.test(c) || HIDDEN.some(([lo, hi]) => cp >= lo && cp <= hi)
        ? cp > 0xffff
          ? `\\u{${hex}}`
          : `\\u${hex.padStart(4, "0")}`
        : c;
  }
  return out;
}

export const shownArgv = (argv: readonly string[]): string =>
  spelled(JSON.stringify(argv));

export const shownProgram = (program: string): string =>
  spelled(JSON.stringify(program).slice(1, -1));

export function checkExecArgs(service: unknown, argv: unknown): string[] {
  if (
    typeof service !== "string" ||
    service.length > NAME_MAX ||
    !SERVICE_RE.test(service)
  )
    throw new Error(
      "give service: the name of one service of the stack's compose project",
    );
  if (
    !Array.isArray(argv) ||
    argv.length === 0 ||
    argv.some((x) => typeof x !== "string" || x.includes("\0"))
  )
    throw new Error(
      "give argv: the command and its arguments, a non-empty list of strings",
    );
  const list = argv as string[];
  if (!list[0] || list[0].startsWith("-") || list[0].length > PROGRAM_MAX)
    throw new Error(
      `argv[0] must be the program to run: not an option, not empty, at most ${PROGRAM_MAX} characters`,
    );
  if (shownArgv(list).length > EXEC_ARGV_SHOWN_MAX)
    throw new Error(
      `argv is too long to show the person in full (${EXEC_ARGV_SHOWN_MAX} characters as a list): put the work in a script in the service and run that`,
    );
  return list;
}

export function execTimeout(raw: unknown): number {
  if (raw === undefined) return EXEC_TIMEOUT_SECONDS;
  if (
    typeof raw !== "number" ||
    !Number.isInteger(raw) ||
    raw < 1 ||
    raw > EXEC_MAX_TIMEOUT_SECONDS
  )
    throw new Error(
      `the timeout is a whole number of seconds, 1 to ${EXEC_MAX_TIMEOUT_SECONDS}`,
    );
  return raw;
}

export function assertExecable(
  ctx: StackContext,
  s: StackConfig,
  service: string,
): void {
  const project = projectName(s.name, ctx.workspace);
  assertStackFree(ctx.edge, s.name, Object.keys(s.routes));
  if (!projectOwnership(ctx, s, ASK_TIMEOUT_MS).known)
    throw new Error(
      `stack ${s.name}: the containers of ${project} could not be listed, so whose they are is not known: refused`,
    );
  assertStackOwned(ctx, s, "exec", ASK_TIMEOUT_MS);
  const r = spawnSync(
    "docker",
    [
      "ps",
      "-q",
      "--filter",
      `label=com.docker.compose.project=${project}`,
      "--filter",
      `label=com.docker.compose.service=${service}`,
      "--filter",
      "status=running",
    ],
    {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: ASK_TIMEOUT_MS,
      env: withoutAddedOp({ ...process.env }),
    },
  );
  if (r.error || r.status !== 0)
    throw new Error(
      `stack ${s.name}: the running containers of ${project} could not be listed: refused`,
    );
  if (!(r.stdout ?? "").trim())
    throw new Error(
      `stack ${s.name}: service ${service} is not running (project ${project}); start the stack first`,
    );
}

function command(
  ctx: StackContext,
  s: StackConfig,
  service: string,
  argv: readonly string[],
) {
  return {
    args: [...baseArgs(ctx, s), "exec", "-T", service, ...argv],
    cwd: repoDir(s),
    env: withoutAddedOp({ ...process.env, ...interpolationEnv(ctx, s) }),
  };
}

const exitCodeOf = (
  code: number | null,
  signal: NodeJS.Signals | null,
  timedOut: boolean,
): number =>
  timedOut
    ? TIMED_OUT
    : (code ?? 128 + (signal ? (os.constants.signals[signal] ?? 0) : 0));

export function execInServiceForCli(
  ctx: StackContext,
  s: StackConfig,
  service: string,
  argv: readonly string[],
  timeoutSeconds: number,
): { exitCode: number; timedOut: boolean } {
  const { args, cwd, env } = command(ctx, s, service, argv);
  const r = spawnSync("docker", args, {
    cwd,
    env,
    stdio: ["ignore", "inherit", "inherit"],
    timeout: timeoutSeconds * 1000,
    killSignal: "SIGKILL",
  });
  const err = r.error as NodeJS.ErrnoException | undefined;
  if (err && err.code !== "ETIMEDOUT")
    throw new Error(`docker: ${err.message}`);
  const timedOut = err?.code === "ETIMEDOUT";
  return { exitCode: exitCodeOf(r.status, r.signal, timedOut), timedOut };
}

const BOUND = EXEC_OUTPUT_CAP + REDACT_SLACK;

function collector() {
  const chunks: Buffer[] = [];
  let size = 0;
  let over = false;
  return {
    add(chunk: Buffer): void {
      const room = BOUND - size;
      if (room <= 0) {
        over = true;
        return;
      }
      if (chunk.length > room) over = true;
      const part = chunk.length > room ? chunk.subarray(0, room) : chunk;
      chunks.push(part);
      size += part.length;
    },
    text: (): { text: string; over: boolean } => ({
      text: Buffer.concat(chunks).toString("utf-8"),
      over,
    }),
  };
}

export function shapeOutput(
  raw: string,
  over: boolean,
): { text: string; truncated: boolean } {
  let text = raw;
  if (over) {
    const at = Math.max(
      text.lastIndexOf("\n"),
      text.lastIndexOf(" "),
      text.lastIndexOf("\t"),
    );
    if (at > text.length - REDACT_SLACK) text = text.slice(0, at);
  }
  const bytes = Buffer.from(redactSecrets(text), "utf-8");
  return bytes.length > EXEC_OUTPUT_CAP
    ? {
        text: bytes.subarray(0, EXEC_OUTPUT_CAP).toString("utf-8"),
        truncated: true,
      }
    : { text: bytes.toString("utf-8"), truncated: over };
}

function killGroup(child: ChildProcess): void {
  try {
    if (!child.pid) throw new Error("no process group");
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

export function execInService(
  ctx: StackContext,
  s: StackConfig,
  service: string,
  argv: readonly string[],
  timeoutSeconds: number,
): Promise<ExecOutcome> {
  const { args, cwd, env } = command(ctx, s, service, argv);
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    const out = collector();
    const err = collector();
    let timedOut = false;
    let settled = false;
    const settle = (code: number | null, signal: NodeJS.Signals | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const o = out.text();
      const e = err.text();
      const so = shapeOutput(o.text, o.over);
      const se = shapeOutput(e.text, e.over);
      resolve({
        exitCode: exitCodeOf(code, signal, timedOut),
        timedOut,
        stdout: so.text,
        stderr: se.text,
        truncated: { stdout: so.truncated, stderr: se.truncated },
      });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child);
      child.stdout?.destroy?.();
      child.stderr?.destroy?.();
      settle(null, "SIGKILL");
    }, timeoutSeconds * 1000);
    child.stdout?.on("data", (c: Buffer) => out.add(c));
    child.stderr?.on("data", (c: Buffer) => err.add(c));
    child.once("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`docker: ${e.message}`));
    });
    child.once("close", settle);
  });
}
