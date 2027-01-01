import type * as http from "http";
import {
  copyToLinkedHub,
  currentHubPane,
  linkedHubAdmin,
  refreshHubPersonas,
  refreshHubSkills,
  type CopyCode,
} from "../hub-link/hub-persona-pane.js";
import { recordAction } from "../logs-audit/audit.js";
import { listRecords } from "../shared/agents/records.js";
import {
  agentPrincipalOf,
  auditActorOf,
  principalOf,
} from "../sign-in/request-guard.js";
import { readBody, sendJson } from "../ui/server/http-helpers.js";
import type { Persona } from "../shared/agents/personas.js";
import type { AgentsResolved } from "./agent-ops.js";
import {
  planPersonaCopyAll,
  runPersonaCopyAll,
} from "./hub-persona-copy-all.js";
import { reconcileAgentPersonas } from "./persona-reconcile.js";
import { personas } from "./personas-cli.js";
import { agentsConfig } from "./rows-cli.js";
import { offeredSkills } from "./skills-at-launch.js";
import { hubSkillWaits } from "./hub-skill-waits.js";

function skillsOffered(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  d: AgentsResolved,
): void {
  const q = new URL(req.url ?? "", "http://den").searchParams;
  const ws = q.get("workspace") ?? "";
  const persona = personas(d, ws).get(q.get("persona") ?? "");
  if (!d.workspaceExists(ws) || !persona) {
    sendJson(res, { ok: false, code: "unknown_persona" }, 404);
    return;
  }
  sendJson(res, {
    ok: true,
    ...offeredSkills(d, agentsConfig(d), persona, ws, q.get("runtime") ?? ""),
  });
}

async function skillsWaiting(
  res: http.ServerResponse,
  d: AgentsResolved,
): Promise<void> {
  const got = await refreshHubSkills();
  const reached = got?.state !== "unreachable";
  const rows = hubSkillWaits(d.stateDir());
  const onHub = reached && rows.some((w) => w.kind === "hub");
  sendJson(res, {
    ok: true,
    reached,
    rows,
    admin: onHub && (await linkedHubAdmin()),
  });
}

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

function paneBody(d: AgentsResolved) {
  const agentCounts: Record<string, number> = {};
  for (const r of listRecords(d.stateDir()))
    agentCounts[r.persona] = (agentCounts[r.persona] ?? 0) + 1;
  return { hub: currentHubPane(d.stateDir(), d.agentsConfig()), agentCounts };
}

function findPersona(
  d: AgentsResolved,
  id: string,
  url: URL,
): Persona | undefined {
  const ask = url.searchParams.get("workspace");
  const spaces = ask ? [ask] : d.workspaceNames();
  for (const ws of [undefined, ...spaces]) {
    if (ws && !d.workspaceExists(ws)) continue;
    const p = personas(d, ws).get(id);
    if (p) return p;
  }
  return undefined;
}

async function copy(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  id: string,
  d: AgentsResolved,
): Promise<void> {
  const p = findPersona(d, id, new URL(req.url ?? "", "http://den"));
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

const ACTIONS = ["copy", "rename", "skip_match"];

const isEntry = (v: unknown) => {
  const e = (v ?? {}) as Record<string, unknown>;
  return (
    ["id", "slug", "name", "hash"].every((k) => typeof e[k] === "string") &&
    ACTIONS.includes(e.action as string)
  );
};

function planFrom(body: string): unknown[] | null {
  try {
    const { plan } = JSON.parse(body) as { plan?: unknown };
    return Array.isArray(plan) && plan.every(isEntry) ? plan : null;
  } catch {
    return null;
  }
}

async function copyAll(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  d: AgentsResolved,
): Promise<void> {
  const plan = planFrom(await readBody(req));
  if (!plan) return sendJson(res, { ok: false, code: "bad_request" }, 400);
  const by = principalOf(req);
  const r = await runPersonaCopyAll(
    d,
    { plan },
    by ? { id: "", decidedBy: by } : undefined,
  );
  if ("outcomes" in r) sendJson(res, { ok: true, outcomes: r.outcomes });
  else sendJson(res, r, STATUS[r.code as CopyCode]);
}

export async function hubPersonaRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: () => AgentsResolved,
): Promise<boolean> {
  const copied = COPY_TO_HUB_PATH.exec(pathname);
  const planning = pathname === "/api/hub/personas/copy-all";
  const offers = pathname === "/api/hub/skills/offered";
  const waits = pathname === "/api/hub/skills/waiting";
  const reads = planning || offers || waits || pathname === "/api/hub/personas";
  const copying = pathname === "/api/hub/personas/copy-all/run";
  if (!copied && !reads && !copying && pathname !== "/api/hub/personas/read")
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
    if (planning) {
      const plan = await planPersonaCopyAll(deps());
      sendJson(res, plan, plan.ok ? 200 : STATUS[plan.code as CopyCode]);
    } else if (offers) skillsOffered(req, res, deps());
    else if (waits) await skillsWaiting(res, deps());
    else if (copying) await copyAll(req, res, deps());
    else if (copied)
      await copy(req, res, decodeURIComponent(copied[1]), deps());
    else {
      if (!reads) {
        await refreshHubPersonas();
        reconcileAgentPersonas(deps());
      }
      sendJson(res, { ok: true, ...paneBody(deps()) });
    }
  } catch (e) {
    sendJson(res, { ok: false, error: (e as Error).message }, 500);
  }
  return true;
}
