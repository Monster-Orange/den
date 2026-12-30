import type http from "node:http";
import { AgentError, NOT_IN_WORKSPACE } from "./agent-ops.js";
import { HostError } from "../sessions/client.js";
import { sendJson } from "../ui/server/http-helpers.js";

export function methodNotAllowed(
  res: http.ServerResponse,
  allow: string,
): true {
  res.setHeader("Allow", allow);
  sendJson(res, { ok: false, error: "method not allowed" }, 405);
  return true;
}

export function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function sendError(
  res: http.ServerResponse,
  e: unknown,
  ws?: string,
): void {
  if (e instanceof AgentError) {
    const error =
      e.code === NOT_IN_WORKSPACE && ws
        ? `no agent here in project ${ws}`
        : e.message;
    sendJson(
      res,
      {
        ok: false,
        error,
        ...(e.code && e.code !== NOT_IN_WORKSPACE ? { code: e.code } : {}),
        ...(e.hints.length ? { hints: e.hints } : {}),
        ...(e.running ? { running: e.running } : {}),
        ...(e.job ? { job: e.job } : {}),
        ...(e.quarantined ? { quarantined: e.quarantined } : {}),
        ...(e.subject ? { subject: e.subject } : {}),
      },
      e.status,
    );
    return;
  }
  if (e instanceof HostError) {
    sendJson(
      res,
      {
        ok: false,
        error: e.message,
        code: e.code === "spawn" ? "pty_open" : "session_host",
      },
      e.code === "cap" ? 429 : 503,
    );
    return;
  }
  throw e;
}
