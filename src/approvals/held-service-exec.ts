import { recordAction } from "../logs-audit/audit.js";
import {
  assertExecable,
  checkExecArgs,
  execInService,
  execTimeout,
  type ExecOutcome,
} from "../projects/stacks/exec.js";
import type { StackContext } from "../projects/stacks/runtime.js";
import { loadStackContext } from "../projects/stacks/status.js";
import type { StackConfig } from "../projects/stacks/types.js";
import type { HeldAction, HeldCheck } from "./approval-routes.js";
import { line, reviewLines } from "./review-lines.js";

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export interface ServiceExecDeps {
  context: (workspace?: string) => StackContext;
  assertExecable: (ctx: StackContext, s: StackConfig, service: string) => void;
  exec: (
    ctx: StackContext,
    s: StackConfig,
    service: string,
    argv: readonly string[],
    timeoutSeconds: number,
  ) => ExecOutcome;
}

const realDeps: ServiceExecDeps = {
  context: (workspace) => loadStackContext(workspace),
  assertExecable,
  exec: (ctx, s, service, argv, timeoutSeconds) =>
    execInService(ctx, s, service, argv, { timeoutSeconds, capture: true }),
};

const word = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

function target(
  d: ServiceExecDeps,
  a: Record<string, unknown>,
): {
  ctx: StackContext;
  s: StackConfig;
  stack: string;
  service: string;
  argv: string[];
  timeout: number;
  workspace?: string;
} {
  const stack = word(a.stack);
  if (!stack) throw new Error("give stack: the stack's name");
  const service = word(a.service);
  const argv = checkExecArgs(service, a.argv);
  const workspace = word(a.workspace);
  if (workspace !== undefined && !NAME_RE.test(workspace))
    throw new Error(
      `project "${workspace}" needs at least one letter or digit`,
    );
  const timeout = execTimeout(a.timeout);
  const ctx = d.context(workspace);
  const s = ctx.stacks[stack];
  if (!s)
    throw new Error(
      `there is no stack "${stack}" (known: ${Object.keys(ctx.stacks).join(", ")})`,
    );
  d.assertExecable(ctx, s, service!);
  return {
    ctx,
    s,
    stack,
    service: service!,
    argv,
    timeout,
    ...(workspace ? { workspace } : {}),
  };
}

export function serviceExecAction(d: ServiceExecDeps = realDeps): HeldAction {
  return {
    check(a): HeldCheck {
      let t: ReturnType<typeof target>;
      try {
        t = target(d, a);
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
      const shown = JSON.stringify(t.argv);
      return {
        ok: true,
        args: {
          stack: t.stack,
          service: t.service,
          argv: t.argv,
          ...(t.workspace ? { workspace: t.workspace } : {}),
          ...(a.timeout === undefined ? {} : { timeout: t.timeout }),
        },
        summary: `run ${t.argv[0]} in ${t.stack}/${t.service}`,
        params: { stack: t.stack, service: t.service, argv: shown },
        areas: ["secrets"],
        ...reviewLines([
          line(
            `Runs one command inside the running service "${t.service}" of the stack "${t.stack}": no shell, no terminal.`,
            "ap.det.service_exec.what",
            { stack: t.stack, service: t.service },
          ),
          line(
            `The exact command, one item per argument: ${shown}`,
            "ap.det.service_exec.argv",
            { argv: shown },
          ),
          line(
            "Den reports the exit code and the output, secrets redacted, at most 64 KB of each.",
            "ap.det.service_exec.reports",
          ),
        ]),
      };
    },
    async run(a) {
      let t: ReturnType<typeof target>;
      try {
        t = target(d, a);
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
      const r = d.exec(t.ctx, t.s, t.service, t.argv, t.timeout);
      recordAction(null, {
        verb: "stack-exec",
        detail: `${t.stack}/${t.service} ${t.argv[0]} (exit ${r.exitCode})`,
      });
      return {
        ok: r.exitCode === 0,
        exitCode: r.exitCode,
        ...(r.timedOut ? { timedOut: true } : {}),
        stdout: r.stdout,
        stderr: r.stderr,
        truncated: r.truncated,
      };
    },
  };
}
