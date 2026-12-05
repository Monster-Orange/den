import { z } from "zod";
import { Refusal } from "../ui/mcp/guards.js";
import { HELD, noteArg, askArg, askPerson } from "./approval-ask.js";
import { str, type DenTool } from "./tool-context.js";

export const agentStopTool: DenTool = {
  name: "agent_stop",
  title: "Stop a batch of agents",
  description:
    "Stop agents of your own project (`agents`: a list of { agent, reason }, a one-line reason each), so one Allow covers the batch. The Allow shows each agent, its reason, and whether it is mid-turn: a mid-turn agent stops after its turn. A stopped agent stays resumable; `remove: true` stops each and then removes it (its history stays in the audit), and refuses an agent with a pending held write or an open ask, saying which. Self-end: your own id alone needs no Allow: Den stops you after your turn ends (and removes you with `remove: true`); that is how a worker ends once its PR merges. Den's own agent is never named, and no other project's agent." +
    HELD,
  action: true,
  shape: {
    agents: z
      .array(
        z.object({
          agent: z.string().describe("The agent's id"),
          reason: z.string().describe("Why, in one line"),
        }),
      )
      .describe("The agents to stop, each with its reason"),
    remove: z
      .boolean()
      .optional()
      .describe("Remove each agent after it stops (default: false)"),
    project: z
      .string()
      .optional()
      .describe("Their project (default: the one you work in)"),
    note: noteArg,
    ask: askArg,
  },
  async run(a, ctx) {
    if (!Array.isArray(a.agents) || a.agents.length === 0)
      throw new Refusal(
        "agent_stop: agents is required: a list of { agent, reason }",
      );
    const project = ctx.scope ? ctx.scope.workspace : str(a.project);
    return askPerson(
      "agent_stop",
      "agent_stop",
      {
        agents: a.agents,
        remove: a.remove === true ? true : undefined,
        project,
      },
      a,
      ctx,
    );
  },
};
