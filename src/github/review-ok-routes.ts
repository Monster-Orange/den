import type * as http from "http";
import { readBody, sendJson } from "../ui/server/http-helpers.js";
import { agentPrincipalOf } from "../sign-in/request-guard.js";
import { runReviewOk, type ReviewOkDeps } from "./review-ok.js";

export const REVIEW_OK_PATH = "/api/agents/self/review-ok";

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

export async function handleReviewOkRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: ReviewOkDeps,
): Promise<boolean> {
  if (pathname !== "/api/agents/self/review-ok") return false;
  if ((req.method ?? "GET").toUpperCase() !== "POST") {
    sendJson(res, { ok: false, code: "method", error: "POST only." }, 405);
    return true;
  }
  const agent = agentPrincipalOf(req);
  if (!agent) {
    sendJson(
      res,
      {
        ok: false,
        code: "agent_only",
        error: "Only an agent's own token gives an OK here.",
      },
      403,
    );
    return true;
  }
  const b = await jsonBody(req);
  if (!b) {
    sendJson(
      res,
      { ok: false, code: "bad_body", error: "a JSON object, under 4 KB" },
      400,
    );
    return true;
  }
  const a = await runReviewOk(
    deps,
    { agent: agent.actor.slice("agent:".length), workspace: agent.workspace },
    b,
  );
  sendJson(res, a.body, a.status);
  return true;
}
