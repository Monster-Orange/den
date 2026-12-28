import { z } from "zod";
import { assertLocalEnv, Refusal } from "../ui/mcp/guards.js";
import { HELD, noteArg, askArg, askPerson } from "./approval-ask.js";
import { envOf, str, workspaceArg, type DenTool } from "./tool-context.js";

export const serviceExecTool: DenTool = {
  name: "service_exec",
  title: "Run one command in a stack service",
  description:
    "Run one command inside a running service of a stack this Den started (an app's own admin or repair script, say), in place of a hand-run docker exec. `argv` is the program and its arguments, one item each: it goes to the container as it is, with no shell, so a `;` or `$(...)` in an item is just text, and there is no terminal. Always waits for the person's Allow, whatever the approval policy says: the Allow shows the stack, the service and the exact argv. Refused: a stack this Den doesn't own, a service that isn't running, an empty argv, an env other than local. The Allow answers as soon as the command starts; when it takes longer than this call waits, Den types the result to you when it ends. Answers with exitCode, stdout and stderr (each at most 64 KB, `truncated` says which was cut, secrets redacted); `timeout_seconds` (default 300, at most 3600) stops only the docker client, exit code 124 and `timedOut: true`: the command may still be running in the container, so look before you start it again. `argv` must be short enough for the Allow to show in full (about 1500 characters as a list; refused otherwise): put a long job in a script in the service and run that. The Allow names the project: it is the one you give (default: yours), fixed when you ask." +
    HELD,
  action: true,
  shape: {
    stack: z.string().describe("The stack's name (see `stacks`)"),
    service: z.string().describe("One service of the stack, running now"),
    argv: z
      .array(z.string())
      .min(1)
      .describe("The program, then its arguments: no shell reads them"),
    workspace: workspaceArg,
    timeout_seconds: z
      .number()
      .int()
      .optional()
      .describe("Stop it after this many seconds (default 300, at most 3600)"),
    env: z.string().optional().describe("Must be local (the default)"),
    note: noteArg,
    ask: askArg,
  },
  async run(a, ctx) {
    assertLocalEnv(envOf(a));
    const stack = str(a.stack);
    const service = str(a.service);
    if (!stack || !service)
      throw new Refusal(
        "service_exec: give stack and service; nothing was asked.",
      );
    if (
      !Array.isArray(a.argv) ||
      a.argv.length === 0 ||
      a.argv.some((x) => typeof x !== "string")
    )
      throw new Refusal(
        "service_exec: give argv, the program and its arguments as a non-empty list of strings; nothing was asked.",
      );
    return askPerson(
      "service_exec",
      "service_exec",
      {
        stack,
        service,
        argv: a.argv,
        workspace: str(a.workspace),
        timeout: a.timeout_seconds,
      },
      a,
      ctx,
    );
  },
};
