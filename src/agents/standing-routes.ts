import type * as http from "http";
import { AgentError, agentRecord } from "./agent-ops.js";
import {
  jsonBody,
  methodNotAllowed,
  safeDecode,
} from "./agent-route-helpers.js";
import { sendError, webDeps, type AgentRouteDeps } from "./agent-route-base.js";
import { policyResolver } from "./personas-cli.js";
import type { AgentsResolved } from "./deps-cli.js";
import { agentPrincipalOf, auditActorOf } from "../sign-in/request-guard.js";
import { sendJson } from "../ui/server/http-helpers.js";
import { recordAction } from "../logs-audit/audit.js";
import {
  listRecords,
  readConversations,
  type AgentRecord,
} from "../shared/agents/records.js";
import { readPocs, setPoc } from "../shared/agents/standing.js";

const STANDING_PATH = /^\/api\/workspaces\/([^/]+)\/standing$/;

function sessionsOf(d: AgentsResolved, rec: AgentRecord) {
  const list = readConversations(d.stateDir(), rec);
  return list.map((c, i) => {
    const next = list[i + 1];
    if (!next) return { n: i + 1, from: c.from };
    const rotated = rec.rotations?.find((r) => r.conversation === c.id);
    return {
      n: i + 1,
      from: c.from,
      to: c.to ?? next.from,
      why: rotated?.reason ?? next.why,
    };
  });
}

function standingIn(d: AgentsResolved, ws: string) {
  const policyOf = policyResolver(d);
  const agents = listRecords(d.stateDir())
    .filter((r) => r.workspace === ws && policyOf(r)?.standing)
    .map((rec) => {
      const sessions = sessionsOf(d, rec);
      return {
        id: rec.id,
        name: rec.displayName ?? rec.id,
        session: sessions.length || 1,
        sessions,
      };
    });
  const poc = readPocs(d.stateDir())[ws];
  return {
    ok: true,
    poc: agents.some((a) => a.id === poc) ? poc : null,
    agents,
  };
}

function setPointOfContact(
  d: AgentsResolved,
  ws: string,
  body: Record<string, unknown>,
): void {
  const { agent, ...rest } = body;
  const extra = Object.keys(rest)[0];
  if (extra || !(agent === null || typeof agent === "string"))
    throw new AgentError(
      extra ? `${extra}: unknown field` : "agent is an agent id, or null",
      { usage: true },
    );
  if (agent !== null && !policyResolver(d)(agentRecord(d, agent, ws))?.standing)
    throw new AgentError(
      `${agent} is not a standing agent, so it can't be ${ws}'s point of contact`,
      { status: 409, code: "not_standing" },
    );
  setPoc(d.stateDir(), ws, agent);
}

export async function handleStandingRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: AgentRouteDeps = {},
): Promise<boolean> {
  const m = STANDING_PATH.exec(pathname);
  if (!m) return false;
  const ws = safeDecode(m[1]!);
  const d = webDeps(deps.agents);
  try {
    if (req.method === "PUT") {
      const actor = auditActorOf(req);
      if (agentPrincipalOf(req) || actor)
        throw new AgentError(
          "only a person can set a project's point of contact",
          { status: 403 },
        );
      setPointOfContact(d, ws, await jsonBody(req));
      recordAction(actor, {
        verb: "agents",
        detail: `set the point of contact in ${ws}`,
        code: "poc",
      });
    } else if (req.method !== "GET") {
      methodNotAllowed(res, "GET, PUT");
      return true;
    }
    sendJson(res, standingIn(d, ws));
  } catch (e) {
    sendError(res, e, ws);
  }
  return true;
}
