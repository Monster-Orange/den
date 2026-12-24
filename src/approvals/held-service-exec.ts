import { recordAction } from "../logs-audit/audit.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import { scopeReaches } from "../shared/agents/scope-rule.js";
import {
  assertExecable,
  checkExecArgs,
  execInService,
  execTimeout,
  shownArgv,
  shownProgram,
  type ExecOutcome,
} from "../projects/stacks/exec.js";
import type { StackContext } from "../projects/stacks/runtime.js";
import { loadStackContext } from "../projects/stacks/status.js";
import type { StackConfig } from "../projects/stacks/types.js";
import { getWorkspaceByName } from "../projects/environment-manager/workspaces.js";
import type { HeldAction, HeldAsker, HeldCheck } from "./approval-routes.js";
import { startedRun } from "./held-later.js";
import { line, reviewLines } from "./review-lines.js";

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export interface ServiceExecDeps {
  context: (workspace?: string) => StackContext;
  workspaceExists: (name: string) => boolean;
  assertExecable: (ctx: StackContext, s: StackConfig, service: string) => void;
  exec: (
    ctx: StackContext,
    s: StackConfig,
    service: string,
    argv: readonly string[],
    timeoutSeconds: number,
  ) => Promise<ExecOutcome>;
}

const realDeps: ServiceExecDeps = {
  context: (workspace) => loadStackContext(workspace),
  workspaceExists: (name) => !!getWorkspaceByName(name),
  assertExecable,
  exec: execInService,
};

const word = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

function target(
  d: ServiceExecDeps,
  a: Record<string, unknown>,
  who?: HeldAsker,
) {
  const stack = word(a.stack);
  if (!stack) throw new Error("give stack: the stack's name");
  const service = word(a.service);
  const argv = checkExecArgs(service, a.argv);
  const named = word(a.workspace);
  if (!named && (!who?.project || isServerScope(who.project)))
    throw new Error(
      "name the project the stack is in, in `workspace`: there is no project of your own here to take it from",
    );
  const asked = named ?? who?.project;
  if (asked !== undefined && !NAME_RE.test(asked))
    throw new Error(`project "${asked}" needs at least one letter or digit`);
  if (
    asked !== undefined &&
    who?.project &&
    !scopeReaches({ workspace: who.project, grants: who.grants }, asked)
  )
    throw new Error(
      `a project's agent runs commands in the stacks of its own project (${who.project}) or one it has a grant for, not ${asked}`,
    );
  if (asked !== undefined && !d.workspaceExists(asked))
    throw new Error(`there is no project "${asked}"`);
  const timeout = execTimeout(a.timeout);
  const ctx = d.context(asked);
  const workspace = ctx.denWorkspace ?? asked;
  if (!workspace) throw new Error("name the project the stack is in");
  const s = ctx.stacks[stack];
  if (!s)
    throw new Error(
      `there is no stack "${stack}" in project "${workspace}" (known: ${Object.keys(ctx.stacks).join(", ")})`,
    );
  d.assertExecable(ctx, s, service!);
  return { ctx, s, stack, service: service!, argv, timeout, workspace };
}

function outcomeOf(r: ExecOutcome, timeout: number) {
  return {
    ok: r.exitCode === 0,
    exitCode: r.exitCode,
    ...(r.timedOut
      ? {
          error: `stopped after ${timeout} seconds; the command may still be running`,
          timedOut: true,
          note: `Stopped after ${timeout} seconds, but only the docker client was killed: the command may still be running in the container. Look before you start it again.`,
        }
      : r.exitCode === 0
        ? {}
        : { error: `exit code ${r.exitCode}` }),
    stdout: r.stdout,
    stderr: r.stderr,
    truncated: r.truncated,
  };
}

export function serviceExecAction(d: ServiceExecDeps = realDeps): HeldAction {
  return {
    check(a, who): HeldCheck {
      let t: ReturnType<typeof target>;
      try {
        t = target(d, a, who);
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
      const shown = shownArgv(t.argv);
      const program = shownProgram(t.argv[0]!);
      return {
        ok: true,
        args: {
          stack: t.stack,
          service: t.service,
          argv: t.argv,
          workspace: t.workspace,
          ...(a.timeout === undefined ? {} : { timeout: t.timeout }),
        },
        summary: `run ${program} in ${t.stack}/${t.service}`,
        params: {
          stack: t.stack,
          service: t.service,
          project: t.workspace,
          program,
        },
        areas: ["secrets"],
        ...reviewLines([
          line(
            `Runs one command inside the running service "${t.service}" of the stack "${t.stack}" in the project "${t.workspace}": no shell, no terminal.`,
            "ap.det.service_exec.what",
            { stack: t.stack, service: t.service, project: t.workspace },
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
      return startedRun(
        d.exec(t.ctx, t.s, t.service, t.argv, t.timeout).then((r) => {
          recordAction(null, {
            verb: "stack-exec",
            detail: `${t.stack}/${t.service} ${shownProgram(t.argv[0]!)} (exit ${r.exitCode})`,
          });
          return outcomeOf(r, t.timeout);
        }),
      );
    },
  };
}
