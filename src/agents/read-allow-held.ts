import * as path from "path";
import { line, reviewLines } from "../approvals/review-lines.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import { addReadGrant, readGrantRefused, realPath } from "./read-grants.js";

export const AGENT_READ_ALLOW_ACTION = "agent_read_allow";

export interface ReadAllowDeps {
  stateDir: string;
  home: string;
  record: (
    id: string,
    project?: string,
  ) => {
    id: string;
    workspace: string;
    displayName?: string;
    stoppedAt?: string;
  };
  restart: (id: string, project: string) => Promise<unknown>;
  now: () => string;
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

function parse(d: ReadAllowDeps, raw: Record<string, unknown>) {
  const id = text(raw.agent);
  if (!id) throw new Error("agent is required (the agent's id)");
  const target = text(raw.path);
  if (!path.isAbsolute(target)) throw new Error("path must be absolute");
  if (readGrantRefused(target, d))
    throw new Error("no setting can open this path");
  const rec = d.record(id, text(raw.project) || undefined);
  return {
    rec,
    args: {
      agent: id,
      project: rec.workspace,
      path: realPath(path.resolve(target)),
      ...(raw.file === true ? { file: true as const } : {}),
    },
  };
}

export function checkReadAllow(
  d: ReadAllowDeps,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string } = {},
) {
  try {
    const { rec, args } = parse(d, raw);
    if (
      who.project &&
      !isServerScope(who.project) &&
      who.project !== rec.workspace
    )
      throw new Error(
        `${who.agent ?? "this agent"} works in project ${who.project}: it can ask for that project's agents only`,
      );
    const agent = rec.displayName ?? rec.id;
    const shown = args.path.startsWith(d.home + path.sep)
      ? `~/${args.path.slice(d.home.length + 1)}`
      : args.path;
    const settings = "Settings";
    const r = reviewLines([
      line(
        `This lets ${agent} (project ${rec.workspace}) read ${shown}.`,
        "ap.det.agent_read_allow.what",
        { agent, path: shown, project: rec.workspace },
      ),
      rec.stoppedAt
        ? line(
            `It is stopped: its next start has the change. Remove it in ${settings} at any time.`,
            "ap.det.agent_read_allow.stopped",
            { id: rec.id, project: rec.workspace, settings },
          )
        : line(
            `It restarts after its turn, on the same conversation, to read it. Remove it in ${settings} at any time.`,
            "ap.det.agent_read_allow.then",
            { id: rec.id, project: rec.workspace, settings },
          ),
    ]);
    return {
      ok: true as const,
      personOnly: true,
      summary: `${agent}: read ${shown}`,
      params: { agent, path: shown },
      details: r.details,
      detailKeys: r.detailKeys,
      args,
    };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function runReadAllow(
  d: ReadAllowDeps,
  raw: Record<string, unknown>,
) {
  try {
    const { args } = parse(d, raw);
    if (args.path !== text(raw.path))
      throw new Error("this path now leads somewhere else");
    addReadGrant(
      d.stateDir,
      { workspace: args.project, agent: args.agent },
      {
        path: args.path,
        ...(args.file ? { file: true as const } : {}),
        by: "coach",
        at: d.now(),
      },
    );
    if (!d.record(args.agent, args.project).stoppedAt)
      void d.restart(args.agent, args.project).catch(() => undefined);
    return { ok: true as const, agent: args.agent, path: args.path };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}
