import {
  type DenTool,
  workspaceArg,
  takeOverArg,
  str,
} from "./tool-context.js";
import { HELD, noteArg, askArg, needArg, askPerson } from "./approval-ask.js";
import { z } from "zod";

export const serviceTryTool: DenTool = {
  name: "service_try",
  title: "Start one service",
  description:
    "Start one service locally (`up`, as the Services page does) and report how it went: the exit code and the last lines of output. A `workspace` that is not active is activated on the same Allow. `take_over: true` (default false) carries over a stack's generated secrets from the Den that runs the edge, in a Den with edge.managed: false; the stack must be stopped there and this Den must have none. A take-over always waits for the person's Allow, whatever the approval policy says." +
    HELD,
  action: true,
  shape: {
    service: z.string().describe("The service: <repo> or <repo>/<service>"),
    workspace: workspaceArg,
    take_over: takeOverArg,
    note: noteArg,
    ask: askArg,
  },
  async run(a, ctx) {
    const service = needArg(
      "service_try",
      a,
      "service",
      "<repo> or <repo>/<service>",
    );
    return askPerson(
      "service_try",
      "service_try",
      {
        service,
        workspace: str(a.workspace),
        ...(a.take_over === true ? { take_over: true } : {}),
      },
      a,
      ctx,
    );
  },
};
