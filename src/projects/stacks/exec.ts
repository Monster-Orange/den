import { spawnSync } from "child_process";
import * as os from "os";
import { redactSecrets } from "../../secrets/redact.js";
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
const CAPTURE_LIMIT = 16 * 1024 * 1024;
const TIMED_OUT = 124;
const SERVICE_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

export interface ExecOutcome {
  exitCode: number;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  truncated: { stdout: boolean; stderr: boolean };
}

export function checkExecArgs(service: unknown, argv: unknown): string[] {
  if (typeof service !== "string" || !SERVICE_RE.test(service))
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
  if (!list[0] || list[0].startsWith("-"))
    throw new Error(
      "argv[0] must be the program to run, not an option or empty",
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
  if (!projectOwnership(ctx, s).known)
    throw new Error(
      `stack ${s.name}: the containers of ${project} could not be listed, so whose they are is not known: refused`,
    );
  assertStackOwned(ctx, s, "exec");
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
    { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] },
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

function capped(text: string): { text: string; truncated: boolean } {
  const bytes = Buffer.from(redactSecrets(text), "utf-8");
  return bytes.length > EXEC_OUTPUT_CAP
    ? {
        text: bytes.subarray(0, EXEC_OUTPUT_CAP).toString("utf-8"),
        truncated: true,
      }
    : { text: bytes.toString("utf-8"), truncated: false };
}

export function execInService(
  ctx: StackContext,
  s: StackConfig,
  service: string,
  argv: readonly string[],
  o: { timeoutSeconds?: number; capture: boolean },
): ExecOutcome {
  const r = spawnSync(
    "docker",
    [...baseArgs(ctx, s), "exec", "-T", service, ...argv],
    {
      cwd: repoDir(s),
      env: { ...process.env, ...interpolationEnv(ctx, s) },
      encoding: "utf-8",
      stdio: o.capture
        ? ["ignore", "pipe", "pipe"]
        : ["ignore", "inherit", "inherit"],
      timeout: (o.timeoutSeconds ?? EXEC_TIMEOUT_SECONDS) * 1000,
      killSignal: "SIGKILL",
      maxBuffer: CAPTURE_LIMIT,
    },
  );
  const err = r.error as NodeJS.ErrnoException | undefined;
  const timedOut = err?.code === "ETIMEDOUT";
  if (err && !timedOut && err.code !== "ENOBUFS")
    throw new Error(`docker: ${err.message}`);
  const out = capped(String(r.stdout ?? ""));
  const errOut = capped(String(r.stderr ?? ""));
  return {
    exitCode: timedOut
      ? TIMED_OUT
      : (r.status ??
        128 + (os.constants.signals[r.signal as NodeJS.Signals] ?? 0)),
    timedOut,
    stdout: out.text,
    stderr: errOut.text,
    truncated: {
      stdout: out.truncated || err?.code === "ENOBUFS",
      stderr: errOut.truncated,
    },
  };
}
