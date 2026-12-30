import * as crypto from "crypto";
import { z } from "zod";
import { Refusal } from "../ui/mcp/guards.js";
import { ScopeRefusal } from "../ui/mcp/scope.js";
import { getStateDir } from "../shared/paths.js";
import {
  ASK_TEXT_MAX,
  appendLog,
  askDir,
  denIdOf,
  liveDens,
  resolveLead,
  sendAsk,
} from "../shared/den-ask/store.js";
import { answerAsk } from "../shared/den-ask/watch.js";
import type { DenTool, ToolContext } from "./tool-context.js";

const WHY: Record<string, string> = {
  no_such_project: "no Den on this machine has that project",
  own_den: "that project is in your own Den: use your own agents",
  ambiguous_project: "more than one Den has a project of that name",
  no_lead: "that project has no lead agent",
  lead_not_running: "that project's lead agent is not running",
  agent_not_running: "that project has no running agent of that name",
  cannot_name_agent:
    "that Den has not updated yet, so only its lead can be asked",
};

function me(ctx: ToolContext, tool: string): string {
  const actor = ctx.scope?.actor ?? "";
  if (!actor.startsWith("agent:"))
    throw new Refusal(
      `${tool}: not_an_agent: this MCP server isn't an agent's (no --actor agent:<id>).`,
    );
  return actor.slice("agent:".length);
}

const where = (ctx: ToolContext) => ({
  dir: ctx.ask?.dir ?? askDir(),
  den: ctx.ask?.den ?? denIdOf(ctx.cli, ctx.install ?? getStateDir()),
  now: ctx.ask?.now ?? Date.now,
});

export const DEN_ASK_TOOLS: DenTool[] = [
  {
    name: "den_ask",
    title: "Ask another Den's agent to act",
    description:
      "Issue 2978: ask the lead agent of a project in another Den on this machine to do something, when that project has no Hub group. Give `project` (its name), `text` (what to do, at most 2000 characters) and `why`; `ref` is an optional issue or PR; `agent` is an optional running agent of that project, for example the one that asked you. Without `agent` the ask goes to the project's lead; a project with no lead role and one running agent gives it to that agent; with several, the no_lead refusal lists their names. Den finds them in the machine's registry and puts your ask in front of that agent, marked as an ask from another Den's agent. It acts with its own tools, under its own Den's approval policy: your ask approves nothing, and a held action still waits for that Den's person. The answer comes back to you as a typed message `[den-ask <id>]` with outcome done, refused or held, and after 30 minutes with no answer you are told no_answer. No secrets in an ask. Refusals name a code: not_an_agent, no_such_project, own_den, ambiguous_project, no_lead, lead_not_running, agent_not_running, cannot_name_agent. The other Den can switch asks off (then you get refused_by_setting with a link to that setting). For Dens on other machines, and for projects that have a Hub group, use hub_group_send.",
    action: true,
    shape: {
      project: z
        .string()
        .min(1)
        .max(100)
        .describe("The project whose agent to ask"),
      agent: z
        .string()
        .min(1)
        .max(100)
        .optional()
        .describe("A running agent of that project; default its lead"),
      text: z
        .string()
        .min(1)
        .max(ASK_TEXT_MAX)
        .describe("What it should do"),
      why: z.string().min(1).max(500).describe("Why, in a sentence or two"),
      ref: z
        .string()
        .max(200)
        .optional()
        .describe("An issue or PR, e.g. owner/repo#12"),
    },
    async run(a, ctx) {
      const agent = me(ctx, "den_ask");
      const w = where(ctx);
      const project = String(a.project);
      if (String(a.text).length > ASK_TEXT_MAX)
        throw new Refusal(
          `den_ask: text_too_long: at most ${ASK_TEXT_MAX} characters; nothing was sent.`,
        );
      const r = resolveLead(
        liveDens(w.dir, w.now()),
        project,
        w.den,
        typeof a.agent === "string" ? a.agent : undefined,
      );
      if (!r.ok) {
        const names = r.agents?.length
          ? `. Running agents, pick one with \`agent\`: ${r.agents.join(", ")}`
          : "";
        throw new ScopeRefusal(
          `den_ask: ${r.code}: ${WHY[r.code]}${names}; nothing was sent.`,
        );
      }
      const id = `a${crypto.randomBytes(6).toString("hex")}`;
      sendAsk(w.dir, {
        id,
        from: { den: w.den, agent, project: ctx.scope?.workspace ?? "" },
        to: {
          den: r.den,
          project,
          lead: r.lead,
          ...(r.named ? { named: true } : {}),
        },
        text: String(a.text),
        why: String(a.why),
        ...(typeof a.ref === "string" ? { ref: a.ref } : {}),
        at: w.now(),
      });
      appendLog(w.dir, w.den, {
        at: w.now(),
        code: "ask_sent",
        id,
        agent,
        detail: `${r.den}/${project}`,
      });
      return { ask_id: id, to: { den: r.den, lead: r.lead } };
    },
  },
  {
    name: "den_ask_reply",
    title: "Answer an ask from another Den",
    description:
      "Issue 2978: answer an ask that came to you from another Den's agent (it was typed to you as `[den-ask <id>]`). Give `ask_id`, `outcome` (done, refused or held) and a short `text`. Only the agent that got the ask can answer it (not_your_ask); an id this Den never gave you is unknown_ask. The answer is typed to the asking agent.",
    action: true,
    shape: {
      ask_id: z
        .string()
        .min(1)
        .max(100)
        .describe("The id in the `[den-ask <id>]` line"),
      outcome: z.enum(["done", "refused", "held"]).describe("How it went"),
      text: z
        .string()
        .min(1)
        .max(ASK_TEXT_MAX)
        .describe("What happened, briefly"),
    },
    async run(a, ctx) {
      const agent = me(ctx, "den_ask_reply");
      const w = where(ctx);
      const res = answerAsk(w.dir, {
        den: w.den,
        agent,
        id: String(a.ask_id),
        outcome: a.outcome as "done" | "refused" | "held",
        text: String(a.text),
        now: w.now(),
      });
      if (!res.ok)
        throw new ScopeRefusal(`den_ask_reply: ${res.code}: nothing was sent.`);
      appendLog(w.dir, w.den, {
        at: w.now(),
        code: "ask_replied",
        id: String(a.ask_id),
        agent,
        detail: String(a.outcome),
      });
      return { ask_id: String(a.ask_id), sent: true };
    },
  },
];

export const DEN_ASK_TOOL_NAMES: readonly string[] = DEN_ASK_TOOLS.map(
  (t) => t.name,
);
