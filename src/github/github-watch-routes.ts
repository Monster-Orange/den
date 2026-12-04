import type * as http from "http";
import { isServerScope } from "../shared/agents/server-agent.js";
import type { GithubWatcher } from "./watch/watcher.js";
import type { WatchFollowUps } from "./watch/follow-up.js";
import { readBody, sendJson } from "../ui/server/http-helpers.js";
import {
  agentPrincipalOf,
  type AgentPrincipal,
} from "../sign-in/request-guard.js";

export const GITHUB_WATCH_PATHS = [
  "/api/agents/self/github-watches",
  "/api/agents/self/github-watches/cancel",
] as const;

export const isGithubWatchPath = (p: string): boolean =>
  (GITHUB_WATCH_PATHS as readonly string[]).includes(p);

export interface GithubWatchRouteDeps {
  watcher: () => GithubWatcher;
  followUps?: () => WatchFollowUps;
  reposOf: (project: string) => string[];
  allRepos?: () => string[];
  principal?: (req: http.IncomingMessage) => AgentPrincipal | null;
}

const STATUS: Record<string, number> = {
  bad_request: 400,
  scope: 403,
  not_found: 404,
  too_many: 409,
  budget_low: 429,
};

const refuse = (
  res: http.ServerResponse,
  status: number,
  code: string,
  error: string,
) => sendJson(res, { ok: false, code, error }, status);

async function jsonBody(
  req: http.IncomingMessage,
): Promise<Record<string, unknown> | null> {
  try {
    const raw = await readBody(req);
    if (raw.length > 4096) return null;
    const v: unknown = JSON.parse(raw || "{}");
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function scopeRepos(p: AgentPrincipal, d: GithubWatchRouteDeps): string[] {
  if (isServerScope(p.workspace) && d.allRepos) return d.allRepos();
  const out: string[] = [];
  for (const ws of [p.workspace, ...(p.grants ?? [])])
    for (const r of d.reposOf(ws)) if (!out.includes(r)) out.push(r);
  return out;
}

export async function handleGithubWatchRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: GithubWatchRouteDeps,
): Promise<boolean> {
  if (!isGithubWatchPath(pathname)) return false;
  const method = (req.method ?? "GET").toUpperCase();
  const p = (d.principal ?? agentPrincipalOf)(req);
  if (!p) {
    refuse(
      res,
      403,
      "agent_only",
      "A GitHub watch is an agent's: Den tells that agent when it finishes. Ask with the MCP tool github_watch.",
    );
    return true;
  }
  const agent = p.actor.slice("agent:".length);
  const w = d.watcher();

  if (pathname === "/api/agents/self/github-watches") {
    if (method === "GET") {
      sendJson(res, {
        ok: true,
        watches: w.list(agent),
        files: d.followUps?.().list(agent) ?? [],
        status: w.status(),
      });
      return true;
    }
    if (method !== "POST") {
      refuse(res, 405, "method", "GET or POST only.");
      return true;
    }
    const b = await jsonBody(req);
    if (!b) {
      refuse(
        res,
        400,
        "bad_request",
        "the body is { repo, pr }, { repo, run } or { file }",
      );
      return true;
    }
    if (typeof b.file === "string" && d.followUps) {
      const f = d.followUps().watchFile({
        agent,
        project: p.workspace,
        file: b.file,
      });
      if (f.ok) sendJson(res, f);
      else refuse(res, STATUS[f.code] ?? 400, f.code, f.error);
      return true;
    }
    const r = await w.create({
      agent,
      project: p.workspace,
      repo: typeof b.repo === "string" ? b.repo.trim() : "",
      pr: typeof b.pr === "number" ? b.pr : undefined,
      run: typeof b.run === "number" ? b.run : undefined,
      allowedRepos: scopeRepos(p, d),
    });
    if (r.ok) sendJson(res, r);
    else refuse(res, STATUS[r.code] ?? 400, r.code, r.error);
    return true;
  }

  if (pathname !== "/api/agents/self/github-watches/cancel") return false;
  if (method !== "POST") {
    refuse(res, 405, "method", "POST only.");
    return true;
  }
  const b = await jsonBody(req);
  const id = typeof b?.id === "string" ? b.id : "";
  if (id.startsWith("fw-") && d.followUps) {
    if (d.followUps().cancel(agent, id)) sendJson(res, { ok: true, id });
    else refuse(res, 404, "not_found", `You have no file watch ${id}.`);
    return true;
  }
  const r = w.cancel(agent, id);
  if (r.ok) sendJson(res, r);
  else refuse(res, 404, "not_found", r.error);
  return true;
}
