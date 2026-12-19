import { z } from "zod";
import { type Args, type ToolContext } from "./tool-context.js";
import {
  askArg,
  askPerson,
  HELD,
  needArg,
  noteArg,
  projectMcpProject,
  refuseScoped,
} from "./approval-ask.js";
import type { DenTool } from "./tools.js";

export function hostTools(): DenTool[] {
  return [
    ...(["install", "uninstall"] as const).map((verb) => {
      const tool = `host_login_agent_${verb}`;
      return {
        name: tool,
        title:
          verb === "install"
            ? "Install a repo's macOS login agent"
            : "Remove a repo's macOS login agent",
        description: `Issue 3077: ${verb} the macOS login agent (LaunchAgent) a repo names in the login_agent entry of its manifest (label, script, plist). On the person's Allow Den runs exactly <script> --${verb} on this Mac, with no agent markers in its environment, and answers with the exit code and the last lines of its output. The script and the plist must be committed with no local changes. The Allow is for the entry, the files and the commit the card shows: anything changed since runs nothing, so ask again. It takes no command and no arguments. Always the person's own Allow.${HELD}`,
        action: true,
        shape: {
          project: z
            .string()
            .optional()
            .describe("The project; a project's agent: always its own"),
          repo: z.string().describe("The repo in that project"),
          note: noteArg,
          ask: askArg,
        },
        async run(a: Args, ctx: ToolContext) {
          const project = projectMcpProject(tool, a, ctx);
          const repo = needArg(tool, a, "repo", "the repo");
          return askPerson(tool, tool, { project, repo }, a, ctx);
        },
      };
    }),
    {
      name: "host_restart",
      title: "Restart the terminal host when agents are idle",
      description:
        "Issue 731: doctor's fix when its terminal host row says a restart is needed and Den's own restart of it failed or is not known to have run. On the person's Allow, Den waits until no agent is mid-turn (at most sessions.host_restart_wait_seconds), restarts the terminal host on the installed Den, resumes the agents it ran and records it in the activity trail (terminal-host). Open terminals end. Never stop the terminal host any other way: that stops every agent at once. Refused while Den is already waiting to restart it (doctor says since when). Den's own agent only; always the person's own Allow." +
        HELD,
      action: true,
      shape: {
        note: noteArg,
        ask: askArg,
      },
      async run(a, ctx) {
        refuseScoped("host_restart", ctx.scope);
        return askPerson("host_restart", "host_restart", {}, a, ctx);
      },
    },
  ];
}
