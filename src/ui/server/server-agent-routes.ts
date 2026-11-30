import type * as http from "http";
import { HostError } from "../../sessions/client.js";
import { AgentError, type AgentsDeps } from "../../agents/agent-ops.js";
import {
  answerServerAgentTrust,
  serverAgentTrustPrompt,
} from "../../agents/agent-ops.js";
import {
  serverAgentStatus,
  setServerModel,
  setServerRuntime,
  freshServerAgent,
  startServerAgent,
  type ServerAgentDeps,
} from "../cli/server-agent-ops.js";
import { webDeps } from "../../agents/agent-routes.js";
import { lastUpdate } from "../../updates/den-update.js";
import { getStateDir } from "../../shared/paths.js";
import {
  PROMPT_CHECK_SECONDS_DEFAULT,
  readServerAgentConfig,
} from "../../shared/den-config.js";
import { recordAction } from "../../logs-audit/audit.js";
import { readBody, sendJson } from "./http-helpers.js";
import {
  agentPrincipalOf,
  auditActorOf,
  principalOf,
} from "../../sign-in/request-guard.js";

export interface ServerAgentRouteDeps {
  agents?: AgentsDeps;
  server?: ServerAgentDeps;
  stateDir?: () => string;
  trust?: {
    detect: () => Promise<{ folder: string } | null>;
    answer: () => Promise<boolean>;
  };
}

const MAX_BODY = 4 * 1024;

function sendError(res: http.ServerResponse, e: unknown): void {
  if (e instanceof AgentError) {
    sendJson(
      res,
      {
        ok: false,
        error: e.message,
        ...(e.code ? { code: e.code } : {}),
        ...(e.hints.length ? { hints: e.hints } : {}),
      },
      e.status,
    );
    return;
  }
  if (e instanceof HostError) {
    sendJson(res, { ok: false, error: e.message, code: "session_host" }, 503);
    return;
  }
  sendJson(res, { ok: false, error: (e as Error).message }, 500);
}

async function body(
  req: http.IncomingMessage,
): Promise<{ runtime?: unknown; model?: unknown; answer?: unknown }> {
  const raw = await readBody(req);
  if (raw.length > MAX_BODY)
    throw new AgentError("body too large", { status: 413 });
  if (!raw.trim()) return {};
  let b: unknown;
  try {
    b = JSON.parse(raw);
  } catch {
    throw new AgentError("body must be JSON", { usage: true });
  }
  if (!b || typeof b !== "object" || Array.isArray(b))
    throw new AgentError("body must be an object", { usage: true });
  return b as { runtime?: unknown; model?: unknown; answer?: unknown };
}

export async function handleServerAgentRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: ServerAgentRouteDeps = {},
): Promise<boolean> {
  if (
    pathname !== "/api/server-agent" &&
    pathname !== "/api/server-agent/update" &&
    pathname !== "/api/server-agent/start" &&
    pathname !== "/api/server-agent/fresh" &&
    pathname !== "/api/server-agent/runtime" &&
    pathname !== "/api/server-agent/model" &&
    pathname !== "/api/server-agent/trust"
  )
    return false;
  const method = req.method ?? "GET";
  const d = webDeps(deps.agents);
  const trust = deps.trust ?? {
    detect: () => serverAgentTrustPrompt(d),
    answer: () => answerServerAgentTrust(d),
  };
  if (pathname === "/api/server-agent/update") {
    if (method !== "GET" && method !== "HEAD") {
      res.setHeader("Allow", "GET");
      sendJson(res, { ok: false, error: "method not allowed" }, 405);
      return true;
    }
    sendJson(res, { update: lastUpdate((deps.stateDir ?? getStateDir)()) });
    return true;
  }
  if (pathname === "/api/server-agent") {
    if (method !== "GET" && method !== "HEAD") {
      res.setHeader("Allow", "GET");
      sendJson(res, { ok: false, error: "method not allowed" }, 405);
      return true;
    }
    try {
      const update = lastUpdate((deps.stateDir ?? getStateDir)());
      const status = await serverAgentStatus(d, deps.server);
      const p = await trust.detect().catch(() => null);
      let promptCheckMs = PROMPT_CHECK_SECONDS_DEFAULT * 1000;
      try {
        promptCheckMs = readServerAgentConfig().promptCheckMs;
      } catch {
        /* empty */
      }
      sendJson(res, {
        ...status,
        update,
        prompt: p ? { kind: "trust", folder: p.folder } : null,
        promptCheckMs,
      });
    } catch (e) {
      sendError(res, e);
    }
    return true;
  }
  if (method !== "POST") {
    res.setHeader("Allow", "POST");
    sendJson(res, { ok: false, error: "method not allowed" }, 405);
    return true;
  }
  const actor = auditActorOf(req);
  const verb = pathname.endsWith("/start")
    ? "start"
    : pathname.endsWith("/fresh")
      ? "fresh"
      : pathname.endsWith("/model")
        ? "model"
        : pathname.endsWith("/trust")
          ? "trust"
          : "runtime";
  const audit = (detail: string, reason?: string) =>
    recordAction(
      actor,
      {
        verb: "server-agent",
        detail,
        ...(reason ? { outcome: "refused" as const, reason } : {}),
      },
      principalOf(req),
    );
  try {
    if (agentPrincipalOf(req) || actor)
      throw new AgentError(
        "only a person can start the server agent or pick its runtime or model",
        { status: 403 },
      );
    const b = await body(req);
    if (
      b.runtime !== undefined &&
      b.runtime !== null &&
      typeof b.runtime !== "string"
    )
      throw new AgentError("runtime must be a runtime id", { usage: true });
    if (verb === "trust") {
      if (b.answer !== "yes" && b.answer !== "no")
        throw new AgentError('answer must be "yes" or "no"', { usage: true });
      if (b.answer === "no") {
        audit("trust: not now (nothing typed)");
        sendJson(res, { ok: true, typed: false });
        return true;
      }
      if (!(await trust.answer()))
        throw new AgentError(
          "the agent isn't asking to trust its folder now (answered already, or not running)",
          { status: 409 },
        );
      audit("trust: yes (typed the runtime's accept)");
      sendJson(res, { ok: true, typed: true });
      return true;
    }
    if (verb === "model") {
      if (b.model !== null && typeof b.model !== "string")
        throw new AgentError("model must be a model id or null", {
          usage: true,
        });
      const id = (b.model as string | null) ?? null;
      await setServerModel(d, id, deps.server);
      audit(id ? `model ${id}` : "model cleared");
      sendJson(res, { ok: true, ...(await serverAgentStatus(d, deps.server)) });
      return true;
    }
    if (verb === "runtime") {
      const id = (b.runtime as string | null | undefined) ?? null;
      setServerRuntime(id, deps.server);
      audit(id ? `runtime ${id}` : "runtime cleared");
      sendJson(res, { ok: true, ...(await serverAgentStatus(d, deps.server)) });
      return true;
    }
    if (verb === "fresh") {
      const s = await freshServerAgent(d, deps.server);
      audit(`start fresh: ${s.how} on ${s.runtime}`);
      sendJson(res, { ok: true, ...s });
      return true;
    }
    const s = await startServerAgent(
      d,
      typeof b.runtime === "string" ? { runtime: b.runtime } : {},
      deps.server,
    );
    audit(`${s.how} on ${s.runtime}`);
    sendJson(res, { ok: true, ...s });
  } catch (e) {
    audit(verb, (e as Error).message);
    sendError(res, e);
  }
  return true;
}
