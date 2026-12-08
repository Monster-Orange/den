import type * as http from "http";
import {
  copyToLinkedHub,
  currentHubPane,
  refreshHubPersonas,
  type CopyCode,
} from "../hub-link/hub-persona-pane.js";
import { recordAction } from "../logs-audit/audit.js";
import {
  agentPrincipalOf,
  auditActorOf,
  principalOf,
} from "../sign-in/request-guard.js";
import { sendJson } from "../ui/server/http-helpers.js";
import { listRecords } from "../shared/agents/records.js";
import type { AgentsResolved } from "./agent-ops.js";
import { sendError } from "./agent-route-base.js";
import { methodNotAllowed } from "./agent-route-helpers.js";
import { personas } from "./personas-cli.js";
import { agentsConfig } from "./rows-cli.js";

export const HUB_READ_ROUTE = "/api/hub/personas/read";
export const COPY_TO_HUB_PATH = /^\/api\/personas\/([^/]+)\/copy-to-hub$/;

const STATUS: Record<CopyCode, number> = {
  hub_unlinked: 409,
  hub_rejected: 409,
  persona_exists: 409,
  persona_forbidden: 403,
  persona_invalid: 400,
  hub_no_personas: 502,
  hub_unreachable: 502,
};

export function agentCounts(d: AgentsResolved): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const r of listRecords(d.stateDir()))
    counts[r.persona] = (counts[r.persona] ?? 0) + 1;
  return counts;
}

export async function hubPersonaRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  copyId: string | null,
  d: AgentsResolved,
): Promise<true> {
  if (req.method !== "POST") return methodNotAllowed(res, "POST");
  const actor = auditActorOf(req);
  if (agentPrincipalOf(req) || (actor && !actor.unverified)) {
    sendJson(
      res,
      { ok: false, code: "person_only", error: "Only a person does this." },
      403,
    );
    return true;
  }
  try {
    if (copyId === null) {
      await refreshHubPersonas();
      sendJson(res, { ok: true, hub: currentHubPane(d.stateDir()) });
      return true;
    }
    const p = personas(d, agentsConfig(d)).get(copyId);
    if (!p || p.origin === "hub") {
      sendJson(res, { ok: false, code: "no_persona" }, 404);
      return true;
    }
    const r = await copyToLinkedHub(p);
    recordAction(
      actor,
      {
        verb: "agents",
        detail: `persona copy to Hub ${copyId}`,
        ...(r.ok ? {} : { outcome: "refused" as const, reason: r.code }),
      },
      principalOf(req),
    );
    sendJson(res, r, r.ok ? 201 : STATUS[r.code]);
  } catch (e) {
    sendError(res, e);
  }
  return true;
}
