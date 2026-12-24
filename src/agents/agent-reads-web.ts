import type * as http from "http";
import { listRecords, readRecord } from "../shared/agents/records.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import { agentPrincipalOf, auditActorOf } from "../sign-in/request-guard.js";
import { sendJson } from "../ui/server/http-helpers.js";
import { agentReadsRoute } from "./agent-reads-routes.js";
import type { AgentsResolved } from "./deps-cli.js";
import { restartAgent } from "./lifecycle-cli.js";

export function handleAgentReads(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  rawWs: string,
  d: AgentsResolved,
): Promise<true> {
  let ws: string;
  try {
    ws = decodeURIComponent(rawWs);
  } catch {
    sendJson(res, { ok: false, code: "not_found" }, 404);
    return Promise.resolve(true);
  }
  return agentReadsRoute(req, res, ws, {
    stateDir: d.stateDir(),
    projectExists: (w) => !isServerScope(w) && d.workspaceExists(w),
    agentsOf: (w) =>
      listRecords(d.stateDir())
        .filter((a) => a.workspace === w)
        .map((a) => ({ id: a.id, name: a.displayName ?? a.id })),
    isAgent: (r) => !!(agentPrincipalOf(r) || auditActorOf(r)),
    restart: (id, w) => restartAgent(d, id, w, "after-turn"),
    stopped: (id) => !!readRecord(d.stateDir(), id)?.stoppedAt,
    log: (line) => console.warn(line),
  });
}
