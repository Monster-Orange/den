import {
  line as rl,
  reviewLines as review,
  type ReviewLine,
} from "../approvals/review-lines.js";
import {
  isServerScope,
  SERVER_AGENT_ID,
} from "../shared/agents/server-agent.js";
import type { AgentsResolved } from "./deps-cli.js";
import { agentLine, agentRecord } from "./import-create-cli.js";
import {
  agentBusy,
  restartWaitOf,
  stopAgent,
  TURN_POLL_MS,
} from "./lifecycle-cli.js";
import { removeRecords } from "./relaunch-cli.js";
import { agentOnPrompt } from "./screen-dialog.js";
import type { HeldOpCheck } from "./held-ops-cli.js";

export const AGENT_STOP_MAX = 50;
export const AGENT_STOP_REASON_MAX = 200;

export type StopBlocker = "held_write" | "open_ask";

export interface AgentStopDeps {
  blockers: (agent: string) => StopBlocker[];
}

export interface AgentStopEntry {
  agent: string;
  project: string;
  reason: string;
}

export interface AgentStopArgs {
  agents: AgentStopEntry[];
  remove: boolean;
}

export type AgentStopCheck =
  | (Extract<HeldOpCheck<AgentStopArgs>, { ok: true }> & { selfEnd?: boolean })
  | { ok: false; error: string };

function parseEntry(
  item: unknown,
): { id: string; reason: string; project?: string } | { error: string } {
  const e = (item ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(e))
    if (k !== "agent" && k !== "reason" && k !== "project")
      return {
        error: `${k}: unknown field (each agent takes agent and reason)`,
      };
  const id = typeof e.agent === "string" ? e.agent.trim() : "";
  if (!id) return { error: "each agent needs an id" };
  if (id === SERVER_AGENT_ID)
    return { error: "Den's own agent is never stopped by another agent" };
  const reason = typeof e.reason === "string" ? e.reason.trim() : "";
  if (!reason) return { error: `agent ${id} needs a one-line reason` };
  if (reason.length > AGENT_STOP_REASON_MAX)
    return {
      error: `agent ${id}: the reason is at most ${AGENT_STOP_REASON_MAX} characters`,
    };
  const { project } = e;
  if (project !== undefined && (typeof project !== "string" || !project))
    return { error: `agent ${id}: project must be a project's name` };
  return { id, reason, project };
}

export async function checkAgentStop(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string },
  deps: AgentStopDeps,
): Promise<AgentStopCheck> {
  const no = (error: string): AgentStopCheck => ({ ok: false, error });
  if (!Array.isArray(raw.agents) || raw.agents.length === 0)
    return no("agents is required: a list of { agent, reason }");
  if (raw.agents.length > AGENT_STOP_MAX)
    return no(`agents holds at most ${AGENT_STOP_MAX} agents`);
  if (
    raw.remove !== undefined &&
    raw.remove !== null &&
    typeof raw.remove !== "boolean"
  )
    return no("remove must be true or false");
  const remove = raw.remove === true;
  const rawProject =
    typeof raw.project === "string" && raw.project.trim()
      ? raw.project.trim()
      : undefined;
  const entries: AgentStopEntry[] = [];
  const seen = new Set<string>();
  const lines: ReviewLine[] = [];
  const blocked: string[] = [];
  for (const item of raw.agents as unknown[]) {
    const e = parseEntry(item);
    if ("error" in e) return no(e.error);
    const { id, reason } = e;
    if (seen.has(id)) return no(`agent ${id} is listed twice`);
    seen.add(id);
    let rec;
    try {
      rec = agentRecord(d, id, e.project ?? rawProject ?? who.project);
    } catch (err) {
      return no((err as Error).message);
    }
    if (isServerScope(rec.workspace))
      return no("Den's own agent is never stopped by another agent");
    if (
      who.project &&
      !isServerScope(who.project) &&
      who.project !== rec.workspace
    )
      return no(
        `${who.agent ?? "this agent"} works in project ${who.project}: it can stop that project's agents only, not ${id} in project ${rec.workspace}`,
      );
    entries.push({ agent: id, project: rec.workspace, reason });
    const shown = rec.displayName ?? id;
    const running = !rec.stoppedAt;
    const asking = running && (await agentOnPrompt(d, rec.id));
    const mid = running && !asking && (await agentBusy(d, rec)) !== false;
    const blockers = remove ? deps.blockers(id) : [];
    if (blockers.length) blocked.push(`${id}: ${blockers.join(", ")}`);
    lines.push(
      agentLine(shown, id, rec.workspace),
      rl(`Why: ${reason}`, "ap.det.agent_stop.reason", { v: reason }),
      !running
        ? rl("It is already stopped.", "ap.det.agent_stop.stopped")
        : mid
          ? rl(
              "It is mid-turn: Den stops it when its turn ends.",
              "ap.det.agent_stop.midturn",
            )
          : asking
            ? rl(
                "It is waiting on a prompt: Den stops it now.",
                "ap.det.agent_stop.prompt",
              )
            : rl("It is idle: Den stops it now.", "ap.det.agent_stop.idle"),
    );
  }
  if (blocked.length)
    return no(
      `remove refused: an agent with a held write or an open ask can't be removed (${blocked.join("; ")}); settle those first, or stop without remove`,
    );
  const own =
    entries.length === 1 && !!who.agent && entries[0].agent === who.agent;
  const project = entries[0].project;
  const tail = [
    ...(remove
      ? [
          rl(
            "Each is removed after it stops: its history stays in the audit.",
            "ap.det.agent_stop.remove",
          ),
        ]
      : [
          rl(
            "Each stays resumable: this is not remove.",
            "ap.det.agent_stop.resumable",
          ),
        ]),
    ...(who.agent && seen.has(who.agent) && !own
      ? [
          rl(
            "This list includes the agent that asked: it stops too, and its answer to you ends there.",
            "ap.det.agent_stop.self",
          ),
        ]
      : []),
  ];
  return {
    ok: true,
    summary: `${remove ? "stop and remove" : "stop"} ${entries.length} agent${entries.length === 1 ? "" : "s"} in ${project}`,
    params: { count: String(entries.length), project },
    ...review([...lines, ...tail]),
    args: { agents: entries, remove },
    ...(own ? { selfEnd: true } : {}),
  };
}

export interface AgentStopOpts {
  pollMs?: number;
  maxMs?: number;
  wait?: boolean;
  blockers?: (agent: string) => StopBlocker[];
  onLate?: (agent: string, error: string) => void;
}

export type AgentStopResult =
  | {
      ok: true;
      stopped: string[];
      removed: string[];
      afterTurn: string[];
      failed: { agent: string; error: string }[];
    }
  | { ok: false; error: string };

export async function runAgentStop(
  d: AgentsResolved,
  args: AgentStopArgs,
  o: AgentStopOpts = {},
): Promise<AgentStopResult> {
  const stopped: string[] = [];
  const removed: string[] = [];
  const afterTurn: string[] = [];
  const failed: { agent: string; error: string }[] = [];
  const later: Promise<void>[] = [];

  const finish = async (e: AgentStopEntry): Promise<void> => {
    const rec = agentRecord(d, e.agent, e.project);
    if (!rec.stoppedAt || rec.relaunchOwed) {
      const s = await stopAgent(d, e.agent, e.project, { wait: true });
      if (s.stillStopping) {
        failed.push({
          agent: e.agent,
          error: `agent ${e.agent} is still stopping; ask again in a moment`,
        });
        return;
      }
    }
    stopped.push(e.agent);
    if (!args.remove) return;
    const blocked = o.blockers?.(e.agent) ?? [];
    if (blocked.length) {
      failed.push({
        agent: e.agent,
        error: `not removed: ${blocked.join(", ")}`,
      });
      return;
    }
    await removeRecords(d, [agentRecord(d, e.agent, e.project)]);
    removed.push(e.agent);
  };

  const guarded = async (e: AgentStopEntry): Promise<void> => {
    try {
      await finish(e);
    } catch (err) {
      const error = (err as Error).message;
      failed.push({ agent: e.agent, error });
      o.onLate?.(e.agent, error);
    }
  };

  const afterItsTurn = async (e: AgentStopEntry): Promise<void> => {
    const deadline = Date.now() + (o.maxMs ?? restartWaitOf(d));
    let busy: boolean | null = true;
    while (busy !== false) {
      if (Date.now() >= deadline) {
        const error = `agent ${e.agent} was still working when the wait ended; not stopped`;
        failed.push({ agent: e.agent, error });
        o.onLate?.(e.agent, error);
        return;
      }
      await new Promise((r) => setTimeout(r, o.pollMs ?? TURN_POLL_MS));
      try {
        const rec = agentRecord(d, e.agent, e.project);
        busy = (await agentOnPrompt(d, e.agent))
          ? false
          : await agentBusy(d, rec);
      } catch {
        busy = false;
      }
    }
    await guarded(e);
  };

  for (const e of args.agents) {
    let busy: boolean | null = false;
    try {
      const rec = agentRecord(d, e.agent, e.project);
      busy =
        rec.stoppedAt || (await agentOnPrompt(d, e.agent))
          ? false
          : await agentBusy(d, rec);
    } catch (err) {
      failed.push({ agent: e.agent, error: (err as Error).message });
      continue;
    }
    if (busy === false) await guarded(e);
    else {
      afterTurn.push(e.agent);
      later.push(afterItsTurn(e));
    }
  }
  if (o.wait) {
    await Promise.all(later);
    afterTurn.length = 0;
  } else for (const p of later) void p;
  return { ok: true, stopped, removed, afterTurn, failed };
}
