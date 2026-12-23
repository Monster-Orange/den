import { z } from "zod";
import { HELD, noteArg, askArg, askPerson } from "./approval-ask.js";
import { str, type DenTool } from "./tool-context.js";

const service = z
  .string()
  .describe("The stack's service, as <stack>/<service>");
const project = z
  .string()
  .optional()
  .describe("Its project (default: the one you work in)");
const sqlFiles = (what: string) =>
  z.array(z.string()).describe(`SQL files that ${what}, in order`);

export const dbRollbackRehearseTool: DenTool = {
  name: "db_rollback_rehearse",
  title: "Rehearse a database rollback on a copy",
  description:
    "Rehearse a rollback on a throwaway copy before a deploy: build the service's new image, restore `dump` into a scratch Postgres, run the `apply` SQL files, then the `undo` SQL files, check the schema is as before, and start the image the service runs now against the copy until its health check passes. Paths are inside the stack's repo. The running stack is not touched, no port is published, and everything made is removed afterwards. The answer gives each step's result, never command output." +
    HELD,
  action: true,
  shape: {
    service,
    database: z
      .string()
      .optional()
      .describe("The database's service name (default: compose.database)"),
    dump: z
      .string()
      .describe("A plain SQL file, or a custom-format Postgres dump"),
    apply: sqlFiles("apply the migration"),
    undo: sqlFiles("undo it"),
    role: z
      .string()
      .optional()
      .describe("The database role the apply and undo files run as"),
    timeout_minutes: z
      .number()
      .optional()
      .describe("Time limit for the whole run (default 15, at most 30)"),
    project,
    note: noteArg,
    ask: askArg,
  },
  async run(a, ctx) {
    return askPerson(
      "db_rollback_rehearse",
      "db_rollback_rehearse",
      {
        service: str(a.service),
        database: str(a.database),
        dump: str(a.dump),
        apply: a.apply,
        undo: a.undo,
        role: str(a.role),
        timeout_minutes: a.timeout_minutes,
        project: ctx.scope ? ctx.scope.workspace : str(a.project),
      },
      a,
      ctx,
    );
  },
};

export const imageRollbackKeepTool: DenTool = {
  name: "image_rollback_keep",
  title: "Keep the running image as a rollback image",
  description:
    "Tag the image a stack's service runs now, so a bad deploy can go back to it. Nothing restarts. Den keeps the newest 3 rollback images per service; the approval card names any older tag it would remove. The answer names the tag and the image." +
    HELD,
  action: true,
  shape: { service, project, note: noteArg, ask: askArg },
  async run(a, ctx) {
    return askPerson(
      "image_rollback_keep",
      "image_rollback_keep",
      {
        service: str(a.service),
        project: ctx.scope ? ctx.scope.workspace : str(a.project),
      },
      a,
      ctx,
    );
  },
};
