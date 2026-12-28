import {
  assertExecable,
  checkExecArgs,
  EXEC_MAX_TIMEOUT_SECONDS,
  execInServiceForCli,
  execTimeout,
} from "./stacks/exec.js";
import { loadStackContext } from "./stacks/status.js";
import { isAgentEnv } from "../gate/cli/gate-command.js";
import { product } from "../shared/product.js";

export interface StackExecArgs {
  stack: string;
  service: string;
  command: string[];
  timeoutSeconds?: number;
}

function usage(): Error {
  return new Error(
    `Usage: ${product().cli} stack exec <stack> <service> [-w <project>] [--timeout <seconds>] -- <command…>  ` +
      `(no shell: the words after -- go to the program as they are; no terminal; up to ${EXEC_MAX_TIMEOUT_SECONDS} seconds, 300 by default)`,
  );
}

export function parseStackExec(argv: string[]): StackExecArgs {
  const end = argv.indexOf("--");
  if (end === -1) throw usage();
  const own = argv.slice(0, end);
  const command = argv.slice(end + 1);
  const words: string[] = [];
  let timeoutSeconds: number | undefined;
  for (let i = 0; i < own.length; i++) {
    const a = own[i];
    const m = /^--timeout(?:=(.*))?$/.exec(a);
    if (m) {
      const v = m[1] ?? own[++i];
      if (v === undefined || !/^\d+$/.test(v)) throw usage();
      timeoutSeconds = Number(v);
    } else if (a.startsWith("-")) throw usage();
    else words.push(a);
  }
  if (words.length !== 2) throw usage();
  return {
    stack: words[0],
    service: words[1],
    command,
    ...(timeoutSeconds === undefined ? {} : { timeoutSeconds }),
  };
}

export async function cmdStackExec(argv: string[]): Promise<void> {
  if (isAgentEnv(process.env))
    throw new Error(
      "stack exec is a person's command: an agent runs a command in a stack with the service_exec tool, which asks the person first",
    );
  const p = parseStackExec(argv);
  const timeout = execTimeout(p.timeoutSeconds);
  const ctx = loadStackContext();
  const s = ctx.stacks[p.stack];
  if (!s)
    throw new Error(
      `Unknown stack "${p.stack}" (known: ${Object.keys(ctx.stacks).join(", ")})`,
    );
  checkExecArgs(p.service, p.command);
  assertExecable(ctx, s, p.service);
  const r = execInServiceForCli(ctx, s, p.service, p.command, timeout);
  if (r.timedOut)
    console.error(
      `stack exec: stopped after ${timeout} s; the command may still be running in the container`,
    );
  process.exitCode = r.exitCode;
}
