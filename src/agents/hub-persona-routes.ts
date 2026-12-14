import type * as http from "http";
import {
  copyToLinkedHub,
  currentHubPane,
  refreshHubPersonas,
  type CopyCode,
} from "../hub-link/hub-persona-pane.js";
import { recordAction } from "../logs-audit/audit.js";
import { listRecords } from "../shared/agents/records.js";
import {
  agentPrincipalOf,
  auditActorOf,
  principalOf,
} from "../sign-in/request-guard.js";
import { readBodyCapped, sendJson } from "../ui/server/http-helpers.js";
import type { AgentsResolved } from "./agent-ops.js";
import {
  setHubPersonaOverride,
  type HubOverrideRefusal,
} from "./hub-persona-override.js";
import { installPermissionOf } from "./permission-modes.js";
import { personas } from "./personas-cli.js";
import { agentsConfig } from "./rows-cli.js";

export const COPY_TO_HUB_PATH = /^\/api\/personas\/([^/]+)\/copy-to-hub$/;

export const HUB_OVERRIDE_PATH = /^\/api\/personas\/([^/]+)\/hub-override$/;

const MAX_OVERRIDE_BODY = 16_384;

const OVERRIDE_STATUS: Record<HubOverrideRefusal, number> = {
  person_only: 403,
  no_persona: 404,
  strict_locked: 409,
  invalid: 400,
};

const STATUS: Record<CopyCode, number> = {
  hub_unlinked: 409,
  hub_rejected: 409,
  persona_exists: 409,
  persona_forbidden: 403,
  persona_invalid: 400,
  hub_no_personas: 502,
  hub_unreachable: 502,
};

function paneBody(d: AgentsResolved) {
  const agentCounts: Record<string, number> = {};
  for (const r of listRecords(d.stateDir()))
    agentCounts[r.persona] = (agentCounts[r.persona] ?? 0) + 1;
  const installMode = installPermissionOf(d);
  return {
    hub: currentHubPane(d.stateDir()),
    agentCounts,
    ...(installMode ? { installMode } : {}),
  };
}

async function copy(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  id: string,
  d: AgentsResolved,
): Promise<void> {
  const p = personas(d, agentsConfig(d)).get(id);
  if (!p || p.origin === "hub")
    return sendJson(res, { ok: false, code: "no_persona" }, 404);
  const r = await copyToLinkedHub(p);
  recordAction(
    auditActorOf(req),
    {
      verb: "agents",
      detail: `persona copy to Hub ${id}`,
      ...(r.ok ? {} : { outcome: "refused" as const, reason: r.code }),
    },
    principalOf(req),
  );
  sendJson(res, r, r.ok ? 201 : STATUS[r.code]);
}

async function override(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  id: string,
  d: AgentsResolved,
): Promise<void> {
  const text = await readBodyCapped(req, MAX_OVERRIDE_BODY);
  let body: Record<string, unknown>;
  try {
    body = { ...(JSON.parse(text ?? "") as object) };
  } catch {
    return sendJson(res, { ok: false, code: "invalid" }, 400);
  }
  const r = setHubPersonaOverride(d, { ...body, id });
  recordAction(
    auditActorOf(req),
    {
      verb: "agents",
      detail: `persona Hub override ${id}`,
      ...(r.ok ? {} : { outcome: "refused" as const, reason: r.code }),
    },
    principalOf(req),
  );
  sendJson(res, r, r.ok ? 200 : OVERRIDE_STATUS[r.code]);
}

export async function hubPersonaRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: () => AgentsResolved,
): Promise<boolean> {
  const copied = COPY_TO_HUB_PATH.exec(pathname);
  const overridden = HUB_OVERRIDE_PATH.exec(pathname);
  const reads = pathname === "/api/hub/personas";
  if (!copied && !overridden && !reads && pathname !== "/api/hub/personas/read")
    return false;
  const method = req.method ?? "GET";
  if (reads ? method !== "GET" && method !== "HEAD" : method !== "POST") {
    res.setHeader("Allow", reads ? "GET" : "POST");
    sendJson(res, { ok: false, code: "method_not_allowed" }, 405);
    return true;
  }
  const actor = auditActorOf(req);
  if (agentPrincipalOf(req) || (actor && !actor.unverified)) {
    sendJson(res, { ok: false, code: "person_only" }, 403);
    return true;
  }
  try {
    if (copied) await copy(req, res, decodeURIComponent(copied[1]), deps());
    else if (overridden)
      await override(req, res, decodeURIComponent(overridden[1]), deps());
    else {
      if (!reads) await refreshHubPersonas();
      sendJson(res, { ok: true, ...paneBody(deps()) });
    }
  } catch (e) {
    sendJson(res, { ok: false, error: (e as Error).message }, 500);
  }
  return true;
}
