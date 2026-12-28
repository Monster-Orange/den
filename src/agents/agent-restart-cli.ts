import {
  line as rl,
  reviewLines as review,
  type ReviewLine,
} from "../approvals/review-lines.js";
import {
  isServerScope,
  SERVER_AGENT_ID,
} from "../shared/agents/server-agent.js";
import { AgentError, type AgentsResolved } from "./deps-cli.js";
import { agentLine, agentRecord } from "./import-create-cli.js";
import { agentBusy, restartAgent } from "./lifecycle-cli.js";
import { restartMany, type RestartOutcome } from "./restart-many.js";
import { agentScreenShowsDialog } from "./screen-dialog.js";
import type { HeldOpCheck } from "./held-ops-cli.js";

export const AGENT_RESTART_MAX = 50;
export const AGENT_RESTART_REASON_MAX = 200;

export interface AgentRestartEntry {
  agent: string;
  project: string;
  reason: string;
}

export interface AgentRestartArgs {
  agents: AgentRestartEntry[];
}

export type AgentRestartCheck =
  | Extract<HeldOpCheck<AgentRestartArgs>, { ok: true }>
  | { ok: false; error: string };

export type NotBackCode =
  | "stopped"
  | "job"
  | "turn_unknown"
  | "timed_out"
  | "question"
  | "exited"
  | "failed";

export interface NotBack {
  agent: string;
  code: NotBackCode;
  error?: string;
}

export interface AgentRestartResult {
  ok: true;
  restarted: string[];
  afterTurn: string[];
  notBack: NotBack[];
}

export interface AgentRestartTrail {
  agent: string;
  workspace: string;
  by: string;
  reason: string;
  ok: boolean;
  why?: string;
}

export interface AgentRestartOpts {
  pollMs?: number;
  maxMs?: number;
  by?: string;
  trail?: (e: AgentRestartTrail) => void;
  onLate?: (r: AgentRestartResult) => void;
  asks?: (agent: string) => Promise<boolean>;
  slot?: (id: string, workspace: string) => Promise<() => void>;
}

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
    return { error: "Den's own agent is never restarted by another agent" };
  const reason = typeof e.reason === "string" ? e.reason.trim() : "";
  if (!reason) return { error: `agent ${id} needs a one-line reason` };
  if (reason.length > AGENT_RESTART_REASON_MAX)
    return {
      error: `agent ${id}: the reason is at most ${AGENT_RESTART_REASON_MAX} characters`,
    };
  const { project } = e;
  if (project !== undefined && (typeof project !== "string" || !project))
    return { error: `agent ${id}: project must be a project's name` };
  return { id, reason, project };
}

export async function checkAgentRestart(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string },
): Promise<AgentRestartCheck> {
  const no = (error: string): AgentRestartCheck => ({ ok: false, error });
  if (!Array.isArray(raw.agents) || raw.agents.length === 0)
    return no("agents is required: a list of { agent, reason }");
  if (raw.agents.length > AGENT_RESTART_MAX)
    return no(`agents holds at most ${AGENT_RESTART_MAX} agents`);
  const rawProject =
    typeof raw.project === "string" && raw.project.trim()
      ? raw.project.trim()
      : undefined;
  const entries: AgentRestartEntry[] = [];
  const lines: ReviewLine[] = [];
  for (const item of raw.agents as unknown[]) {
    const e = parseEntry(item);
    if ("error" in e) return no(e.error);
    const { id, reason } = e;
    if (entries.some((x) => x.agent === id))
      return no(`agent ${id} is listed twice`);
    let rec;
    try {
      rec = agentRecord(d, id, e.project ?? rawProject ?? who.project);
    } catch (err) {
      return no((err as Error).message);
    }
    if (isServerScope(rec.workspace))
      return no("Den's own agent is never restarted by another agent");
    if (
      who.project &&
      !isServerScope(who.project) &&
      who.project !== rec.workspace
    )
      return no(
        `${who.agent ?? "this agent"} works in project ${who.project}: it can restart that project's agents only, not ${id} in project ${rec.workspace}`,
      );
    entries.push({ agent: id, project: rec.workspace, reason });
    const mid = !rec.stoppedAt && (await agentBusy(d, rec)) !== false;
    lines.push(
      agentLine(rec.displayName ?? id, id, rec.workspace),
      rl(`Why: ${reason}`, "ap.det.agent_restart.reason", { v: reason }),
      rec.stoppedAt
        ? rl(
            "It is stopped: a restart does not start it.",
            "ap.det.agent_restart.stopped",
          )
        : mid
          ? rl(
              "It is mid-turn: Den restarts it when its turn ends.",
              "ap.det.agent_restart.midturn",
            )
          : rl("It is idle: Den restarts it now.", "ap.det.agent_restart.idle"),
    );
  }
  const project = entries[0].project;
  return {
    ok: true,
    summary: `restart ${entries.length} agent${entries.length === 1 ? "" : "s"} in ${project}`,
    params: { count: String(entries.length), project },
    ...review([
      ...lines,
      rl("Each keeps its conversation.", "ap.det.agent_restart.conversation"),
    ]),
    args: { agents: entries },
  };
}

const CODE_OF: Record<RestartOutcome["outcome"], NotBackCode> = {
  restarted: "failed",
  job: "job",
  timedOut: "timed_out",
  failed: "failed",
};

export async function runAgentRestart(
  d: AgentsResolved,
  args: AgentRestartArgs,
  o: AgentRestartOpts = {},
): Promise<AgentRestartResult> {
  const asks = o.asks ?? ((id: string) => agentScreenShowsDialog(d, id));
  const done = new Map<string, NotBack | null>();
  const came = new Map<string, NotBackCode>();
  const waiting = new Map<string, () => void>();
  const byId = new Map(args.agents.map((e) => [e.agent, e]));

  const settle = (id: string, miss: NotBack | null): void => {
    const e = byId.get(id)!;
    done.set(id, miss);
    o.trail?.({
      agent: id,
      workspace: e.project,
      by: o.by ?? "a person",
      reason: e.reason,
      ok: !miss,
      ...(miss ? { why: miss.error ?? miss.code } : {}),
    });
    waiting.get(id)?.();
  };

  const list: { id: string; workspace: string }[] = [];
  for (const e of args.agents) {
    try {
      if (agentRecord(d, e.agent, e.project).stoppedAt)
        settle(e.agent, { agent: e.agent, code: "stopped" });
      else list.push({ id: e.agent, workspace: e.project });
    } catch (err) {
      const error = (err as Error).message;
      settle(e.agent, { agent: e.agent, code: "failed", error });
    }
  }

  const miss = (id: string, code: NotBackCode, message: string): never => {
    came.set(id, code);
    throw new AgentError(message);
  };

  const plan = await restartMany(d, list, {
    ...(o.pollMs !== undefined ? { pollMs: o.pollMs } : {}),
    ...(o.maxMs !== undefined ? { maxMs: o.maxMs } : {}),
    ...(o.slot ? { slot: o.slot } : {}),
    waitHelpers: true,
    restart: async (dd, id, ws, when, opts) => {
      const out = await restartAgent(dd, id, ws, when, opts);
      if (out.early) miss(id, "exited", "exited at once");
      if (await asks(id)) miss(id, "question", "it came back on a question");
      return out;
    },
    onDone: (r) =>
      settle(
        r.id,
        r.outcome === "restarted"
          ? null
          : {
              agent: r.id,
              code: came.get(r.id) ?? CODE_OF[r.outcome],
              ...(r.error ? { error: r.error } : {}),
            },
      ),
  });

  for (const p of plan)
    if (p.state === "job") settle(p.id, { agent: p.id, code: "job" });
    else if (p.state === "unknown")
      settle(p.id, { agent: p.id, code: "turn_unknown" });

  const ids = args.agents.map((e) => e.agent);
  const later = plan.filter((p) => p.state === "turn").map((p) => p.id);
  const when = (some: string[]) =>
    Promise.all(
      some.map((id) =>
        done.has(id)
          ? undefined
          : new Promise<void>((go) => waiting.set(id, go)),
      ),
    );
  const resultOf = (some: string[], afterTurn: string[]) => ({
    ok: true as const,
    restarted: some.filter((id) => done.get(id) === null),
    afterTurn,
    notBack: some.flatMap((id) => done.get(id) ?? []),
  });

  const now = ids.filter((id) => !later.includes(id));
  await when(now);
  if (later.length)
    void when(later).then(() => o.onLate?.(resultOf(later, [])));
  return resultOf(now, later);
}
