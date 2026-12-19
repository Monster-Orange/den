import * as path from "path";
import { z } from "zod";
import { Refusal } from "../ui/mcp/guards.js";
import { ScopeRefusal } from "../ui/mcp/scope.js";
import { getStateDir } from "../shared/paths.js";
import { journalReach } from "../hub-link/journal-reach.js";
import { agentFactsOf } from "./agent-facts.js";
import {
  JOURNAL_PAGE_DEFAULT,
  JOURNAL_PAGE_MAX,
  journalPage,
} from "../hub-link/hub-delivery-journal.js";
import { type DenTool, read, str } from "./tool-context.js";

export const DELIVERY_JOURNAL_TOOLS: DenTool[] = [
  read(
    "delivery_journal",
    "Your Hub deliveries' journal",
    "Issue 2956: what Den did with your Hub deliveries, from its delivery journal. Give a delivery id (the id of a delivery you got) to see only that delivery's events, for example whether Den typed it once (`counts.typed` 1) and whether a `repeat` came from Hub; leave it out for all of yours. Each event has its time (`at`) and `outcome` (received, held, typed, repeat, done, failed, no-answer, refused, replaced, passed), with `kind`, `version` and a `why` code where there is one. Newest first, `limit` per page (default 50, at most 200); when `next` is there, pass it as `cursor` for the next older page. `counts` are per outcome over every matching event, not just the page. Only your own deliveries; no message text, links or thread ids. Read-only.",
    {
      delivery_id: z
        .string()
        .min(1)
        .max(200)
        .optional()
        .describe("Only this delivery's events"),
      limit: z
        .number()
        .int()
        .min(1)
        .max(JOURNAL_PAGE_MAX)
        .optional()
        .describe(`Events per page (default ${JOURNAL_PAGE_DEFAULT})`),
      cursor: z.string().optional().describe("The `next` of the previous page"),
      agent: z
        .string()
        .min(1)
        .max(200)
        .optional()
        .describe(
          "A lead's own project's agent whose rows to read (a project's lead, or the Den's own agent for any project); leave it out for your own",
        ),
    },
    async (a, ctx) => {
      const actor = ctx.scope?.actor ?? "";
      if (!actor.startsWith("agent:"))
        throw new Refusal(
          "delivery_journal: this MCP server isn't an agent's (no --actor agent:<id>), so there are no deliveries of its own to show.",
        );
      const cursor = str(a.cursor);
      if (cursor !== undefined && !/^[1-9][0-9]{0,9}$/.test(cursor))
        throw new Refusal(
          "delivery_journal: cursor is the `next` of a previous page; leave it out for the newest.",
        );
      const id = str(a.delivery_id);
      const dir = ctx.install ?? path.resolve(getStateDir());
      const asked = str(a.agent);
      const me = actor.slice("agent:".length);
      const reach = journalReach(
        me,
        asked,
        asked === undefined || asked === me
          ? []
          : await (ctx.agents ?? agentFactsOf)(),
      );
      if (!reach.ok)
        throw new ScopeRefusal(
          `delivery_journal: ${reach.code}: you can read the rows of your own agent, or, as a project's lead, of an agent in your own project.`,
        );
      const page = await journalPage(
        path.join(dir, "hub", "deliveries.jsonl"),
        {
          agent: reach.agent,
          ...(id !== undefined ? { id } : {}),
          ...(typeof a.limit === "number" ? { limit: a.limit } : {}),
          ...(cursor !== undefined ? { before: Number(cursor) } : {}),
        },
      );
      return { ...(id !== undefined ? { delivery_id: id } : {}), ...page };
    },
  ),
];
