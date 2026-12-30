import type * as http from "http";
import { adoptedAnswer } from "./adopted-guard.js";
import { edgeUpLine, type EdgeUpOutcome } from "./spec.js";

export interface EdgeUpDeps {
  isAgent: (req: http.IncomingMessage) => boolean;
  run: () => Promise<EdgeUpOutcome>;
  log?: (line: string) => void;
  sendJson: (res: http.ServerResponse, body: unknown, status?: number) => void;
}

let inFlight = false;

export function handleEdgeUpRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: EdgeUpDeps,
): boolean {
  if (pathname !== "/api/edge/up" || req.method !== "POST") return false;
  if (d.isAgent(req)) {
    d.sendJson(res, { ok: false, error: "only a person starts the edge" }, 403);
    return true;
  }
  if (inFlight) {
    d.sendJson(
      res,
      { ok: false, error: "The edge is already starting. Wait for it." },
      409,
    );
    return true;
  }
  inFlight = true;
  void (async () => {
    try {
      const outcome = await d.run();
      const line = edgeUpLine(outcome);
      d.log?.(`edge up (Settings, by a person): ${line}`);
      d.sendJson(res, { ok: true, outcome, line });
    } catch (e) {
      const error = String((e as Error)?.message ?? e).trim() || "failed";
      d.log?.(`edge up (Settings) failed: ${error}`);
      const adopted = adoptedAnswer(e);
      if (!res.headersSent)
        d.sendJson(res, adopted ?? { ok: false, error }, adopted ? 409 : 500);
    } finally {
      inFlight = false;
    }
  })();
  return true;
}
