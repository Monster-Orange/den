import { z } from "zod";
import { Refusal } from "../ui/mcp/guards.js";
import { HELD, noteArg, askArg, askPerson } from "./approval-ask.js";
import { str, type DenTool } from "./tool-context.js";

export const agentRestartTool: DenTool = {
  name: "agent_restart",
  title: "Restart a batch of agents, keeping their conversations",
  description:
    "Restart agents of your own project (`agents`: a list of { agent, reason }, a one-line reason each), each on the same conversation, so one Allow covers the batch. An idle agent restarts at once; a mid-turn one when its turn ends, and you are told when those are done. The answer says which came back (`restarted`), which still wait for their turn to end (`afterTurn`) and which did not come back and why (`notBack`): one that comes back on a question counts as not back. A stopped agent is not started. Den's own agent is never named, and no other project's agent." +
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
      .describe("The agents to restart, each with its reason"),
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
        "agent_restart: agents is required: a list of { agent, reason }",
      );
    const project = ctx.scope ? ctx.scope.workspace : str(a.project);
    return askPerson(
      "agent_restart",
      "agent_restart",
      { agents: a.agents, project },
      a,
      ctx,
    );
  },
};
