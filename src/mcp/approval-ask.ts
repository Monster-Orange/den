import {
  type ToolContext,
  type Args,
  ActionFailed,
  str,
  HELD_WAIT,
} from "./tool-context.js";
import { type DenApi, DenHttpError } from "../ui/mcp/api.js";
import { Refusal } from "../ui/mcp/guards.js";
import { peopleAddress } from "../shared/agent-links.js";
import { ScopeRefusal, type McpScope } from "../ui/mcp/scope.js";
import { z } from "zod";

const APPROVAL_WAIT: NonNullable<ToolContext["approvalWait"]> = {
  intervalMs: 2_000,
  waitMs: 120_000,
};

const TICKETS = new Map<string, string>();
const MAX_TICKETS = 200;
function keepTicket(id: string, ticket: unknown): void {
  if (typeof ticket !== "string" || !ticket) return;
  TICKETS.set(id, ticket);
  while (TICKETS.size > MAX_TICKETS)
    TICKETS.delete(TICKETS.keys().next().value as string);
}
export function getApproval(api: DenApi, id: string): Promise<unknown> {
  const t = TICKETS.get(id);
  return api.get(
    `/api/approvals/${id}`,
    {},
    "GET",
    undefined,
    t ? { "X-Den-Approval-Ticket": t } : undefined,
  );
}

export async function askPerson(
  tool: string,
  action: string,
  args: Args,
  own: { note?: unknown; ask?: unknown },
  ctx: ToolContext,
  lostAfterAsk?: string,
  waiting: (id: string) => string = waitingText,
): Promise<unknown> {
  const clean = Object.fromEntries(
    Object.entries(args).filter(([, v]) => v !== undefined && v !== ""),
  );
  const note = own.note;
  let asked: { id?: unknown; ticket?: unknown; allowLink?: unknown };
  try {
    asked = (await ctx.api.get("/api/approvals", {}, "POST", {
      action,
      args: clean,
      ...(typeof note === "string" && note.trim() ? { note: note.trim() } : {}),
      ...(own.ask === true ? { ask: true } : {}),
    })) as { id?: unknown; ticket?: unknown; allowLink?: unknown };
  } catch (e) {
    if (e instanceof DenHttpError && [400, 403, 409, 429].includes(e.status))
      throw new Refusal(`${tool}: ${e.body}`);
    throw e;
  }
  const id = String(asked?.id ?? "");
  keepTicket(id, asked?.ticket);
  const allowLink =
    typeof asked?.allowLink === "string" && peopleAddress(asked.allowLink)
      ? asked.allowLink
      : null;
  const waitingWithLink = allowLink
    ? (x: string) => `${waiting(x)} The person Allows it at ${allowLink}`
    : waiting;
  try {
    return await waitForPerson(tool, id, asked, ctx, waitingWithLink);
  } catch (e) {
    if (
      lostAfterAsk &&
      !(e instanceof Refusal) &&
      !(e instanceof ActionFailed) &&
      !(e instanceof DenHttpError)
    )
      return `${lostAfterAsk} (request ${id})`;
    throw e;
  }
}

function waitingText(id: string): string {
  return `Waiting for the person to approve in Den (request ${id}). Den types their decision to you when they answer: don't poll (approval_check reads it).`;
}

async function waitForPerson(
  tool: string,
  id: string,
  asked: unknown,
  ctx: ToolContext,
  waiting: (id: string) => string = waitingText,
): Promise<unknown> {
  const w = ctx.approvalWait ?? APPROVAL_WAIT;
  const sleep =
    w.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const until = Date.now() + w.waitMs;
  let running = false;
  let first: unknown = [
    "done",
    "denied",
    "expired",
    "withdrawn",
    "lost",
  ].includes(String((asked as { state?: unknown })?.state))
    ? asked
    : null;
  for (;;) {
    const a = (first ?? (await getApproval(ctx.api, id))) as {
      state?: string;
      result?: unknown;
      endedBecause?: string;
    };
    first = null;
    if (a.state === "done") {
      const result = a.result as { ok?: unknown } | undefined;
      const out = { approved: true, id, result };
      if (result && result.ok === false) throw new ActionFailed(out);
      return out;
    }
    if (a.state === "denied")
      throw new Refusal(
        a.endedBecause === "actor_gone"
          ? `${tool}: the agent that asked was stopped before the person allowed it (request ${id}); nothing ran.`
          : `${tool}: the person denied it (request ${id}); nothing ran.`,
      );
    if (a.state === "expired")
      throw new Refusal(
        `${tool}: nobody answered in time (request ${id}); nothing ran. Ask again when the person is at Den.`,
      );
    if (a.state === "withdrawn")
      throw new Refusal(
        `${tool}: the request was withdrawn by the one that asked (request ${id}); nothing ran.`,
      );
    if (a.state === "lost" && (a as { interrupted?: true }).interrupted)
      throw new Refusal(
        `${tool}: Den restarted while it ran (request ${id}): the result is unknown and it may still be running. Look before you ask again.`,
      );
    if (a.state === "lost")
      throw new Refusal(
        `${tool}: the request was lost at a restart (request ${id}); nothing ran from it. Ask again if it is still needed.`,
      );
    running = a.state === "running";
    if (Date.now() >= until) break;
    await sleep(w.intervalMs);
  }
  return running
    ? `Allowed, and still running (request ${id}). Den types the result to you when it ends: don't poll (approval_check reads it).`
    : waiting(id);
}

export function needArg(
  tool: string,
  a: Args,
  k: string,
  what: string,
): string {
  const v = str(a[k])?.trim();
  if (!v) throw new Refusal(`${tool}: give ${k} (${what}).`);
  return v;
}

export function projectMcpProject(
  tool: string,
  a: Args,
  ctx: ToolContext,
): string {
  const project = ctx.scope
    ? (str(a.project) ?? ctx.scope.workspace)
    : needArg(tool, a, "project", "the project");
  if (ctx.scope && project !== ctx.scope.workspace)
    throw new ScopeRefusal(
      `${tool}: you work in project "${ctx.scope.workspace}" and can change it only, not project "${project}"; nothing was asked.`,
    );
  return project;
}

export const noteArg = z
  .string()
  .max(500)
  .optional()
  .describe(
    'One line for the person on why (shown quoted as "Agent says"; Den writes the request itself)',
  );

export const askArg = z
  .boolean()
  .optional()
  .describe(
    "true: wait for the person's Allow even when the approval policy would run it at once. Give note: why",
  );

export function refuseScoped(tool: string, scope: McpScope | undefined): void {
  if (scope)
    throw new ScopeRefusal(
      `${tool}: this MCP server is scoped to project "${scope.workspace}" (${scope.actor}), and ${tool} changes Den beyond it; nothing was asked. Den's own unscoped MCP server does onboarding.`,
    );
}

export const RESTART_NEXT =
  'End your turn now. When Den is back it types "Server is back on <version> (pid …)" to you.'; // words-ok: SRV-1's own line, for the agent

export const updateWaitingScoped = (id: string): string =>
  `Held for a person's Allow: Den is not updated until a person Allows it in Den's browser (the Allow dialog, and Needs you in the bell) (request ${id}). Carry on with other work: Den types their decision to you when they answer, so don't poll (approval_check reads it). Once it is allowed, Den updates, restarts and tells you when it is back.`;

export const UPDATE_NEXT =
  'End your turn now. When Den is back it types "Server is back on <version> (pid …)" to you. On the new version Den commits and pushes the new pin (package.json, package-lock.json) itself; commit it yourself only when server_agent.pin_commit is off. If Den says it rolled back, commit nothing and tell your person why.'; // words-ok: SRV-1's own line, for the agent

export const HELD = ` Den's approval policy decides: a change that widens what an agent may do waits for the person's Allow in Den's browser dialog; others may run at once (the answer says done). Give ask: true and a note saying why to wait for the Allow anyway. A request waits up to ${HELD_WAIT} for the person (held_writes.wait_minutes); this call waits up to 2 minutes for the answer, then returns the request id; Den types the decision to you when it comes, so don't poll.`;

export function personaShape(update: boolean) {
  const need = <T extends z.ZodTypeAny>(t: T) => (update ? t.optional() : t);
  return {
    ...(update
      ? { id: z.string().describe("The persona's id (personas lists them)") }
      : {}),
    displayName: z
      .string()
      .max(40)
      .optional()
      .describe("Its name; the id comes from it"),
    role: need(z.string().describe("A role from personas' roles")),
    category: need(z.string().describe("A category from personas' categories")),
    description: need(z.string().max(200).describe("One line: what it does")),
    instructions: need(
      z.string().describe("What it is told at every start (its prompt)"),
    ),
    runtime: need(z.string().describe("A runtime id (personas lists them)")),
    model: z.string().optional().describe("One of the runtime's models"),
    version: z
      .string()
      .optional()
      .describe("latest (the default) or one of the model's versions"),
    permission: z
      .enum(["ask", "edits", "auto", "all"])
      .optional()
      .describe("Its mode: ask (the default), edits, auto or all"),
    allowedCommands: z
      .array(z.string())
      .optional()
      .describe("Commands it may run without asking"),
    project: z
      .string()
      .optional()
      .describe(
        "A project to keep it in, as a file in its repo (.den/personas); a project's agent: always its own",
      ),
    repo: z
      .string()
      .optional()
      .describe("Which of the project's repos (default: its first)"),
    note: noteArg,
    ask: askArg,
  };
}

const PERSONA_FIELDS = [
  "project",
  "repo",
  "displayName",
  "role",
  "category",
  "description",
  "instructions",
  "runtime",
  "model",
  "version",
  "permission",
  "allowedCommands",
] as const;

export function personaArgs(a: Args): Args {
  return Object.fromEntries(
    PERSONA_FIELDS.filter((k) => a[k] !== undefined).map((k) => [k, a[k]]),
  );
}
