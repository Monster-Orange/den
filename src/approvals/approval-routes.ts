import { actorFromHeaders } from "../sign-in/agent-actor.js";
import { agentsThereAtAsk, startedAnotherWay } from "./held-start.js";
import { asFiltered } from "../shared/process/login-env.js";
import type * as http from "http";
import { agentTokenLive } from "../sign-in/actor-token.js";
import {
  APPROVAL_TICKET_HEADER,
  ApprovalQueue,
  approverAllowed,
  claimantIsPerson,
  newApprovalTicket,
  type Approval,
  type AskedBy,
  type Decision,
} from "./approvals.js";
import {
  criticalWhy,
  isCriticalWrite,
  type CriticalArea,
  type PolicyKind,
  type SettingCategory,
} from "./approval-policy.js";
import type { InstallMode } from "../shared/den-config.js";
import type { NotificationStore } from "../notifications/notifications.js";
import { recordAction } from "../logs-audit/audit.js";
import { autoDecision } from "./approval-auto.js";
import { DONT_ASK, isKindRow, type DontAsk } from "./dont-ask.js";
import { readBody, sendJson } from "../ui/server/http-helpers.js";
import { allowLink } from "../shared/agent-links.js";
import {
  agentPrincipalOf,
  auditActorOf,
  operatorActOf,
  principalOf,
  type GuardResult,
} from "../sign-in/request-guard.js";
import {
  OPERATOR_HELD_ACTIONS,
  OPERATOR_PRINCIPAL,
} from "../test-installs/test-operator.js";

export type HeldCheck =
  | {
      ok: true;
      args: Record<string, unknown>;
      summary: string;
      params: Record<string, string>;
      details: string[];
      detailKeys?: ({ key: string; vars?: Record<string, string> } | null)[];
      personOnly?: boolean;
      selfEnd?: boolean;
      areas?: CriticalArea[];
      category?: SettingCategory;
      ownMode?: { agent: string; mode: string }[];
      choices?: string[];
    }
  | { ok: false; error: string };

export function chosenOf(
  a: Pick<Approval, "choices">,
  raw: unknown,
): { ok: true; chosen: Record<string, true> } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, chosen: {} };
  if (typeof raw !== "object" || Array.isArray(raw))
    return { ok: false, error: "choices is an object: { <choice>: true }." };
  const chosen: Record<string, true> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!a.choices?.includes(k))
      return { ok: false, error: `This request offers no choice "${k}".` };
    if (typeof v !== "boolean")
      return { ok: false, error: `choices.${k} is true or false.` };
    if (v) chosen[k] = true;
  }
  return { ok: true, chosen };
}

export interface HeldAsker {
  agent?: string;
  project?: string;
}

export interface HeldAction {
  check(
    args: Record<string, unknown>,
    who?: HeldAsker,
    o?: { again?: boolean },
  ): Promise<HeldCheck> | HeldCheck;
  run(args: Record<string, unknown>, asked?: AskedBy): Promise<unknown>;
}

export type HeldActions = Readonly<Record<string, HeldAction>>;

export function createApprovalQueue(
  actions: HeldActions,
  stateDir: () => string,
  o: {
    ttlMs?: number | (() => number);
    now?: () => number;
    onExpire?: (a: Approval) => void;
    file?: string;
    onLost?: (a: Approval | null, why: string) => void;
  } = {},
): ApprovalQueue {
  return new ApprovalQueue({
    ...o,
    knownAction: (action) => Object.hasOwn(actions, action),
    thereAtAsk: (action) => agentsThereAtAsk(stateDir(), action),
    doneAlready: (a) => startedAnotherWay(stateDir(), a),
    actorLive: (actor) =>
      !actor.startsWith("agent:") ||
      agentTokenLive(stateDir(), actor.slice("agent:".length)),
    run: async (action, args, asked) => {
      const a = actions[action];
      if (!a) return { ok: false, error: `no action ${action}` };
      const again = await a.check({ ...args }, undefined, { again: true });
      if (!again.ok) return { ok: false, error: again.error };
      return asFiltered(() => a.run(again.args, asked));
    },
  });
}
const ONE_PATH = /^\/api\/approvals\/([A-Za-z0-9_-]{16})$/;
const DECIDE_PATH = /^\/api\/approvals\/([A-Za-z0-9_-]{16})\/decide$/;
const WITHDRAW_REASON_MAX = 200;
const WITHDRAW_PATH = /^\/api\/approvals\/([A-Za-z0-9_-]{16})\/withdraw$/;

export function isApprovalPath(pathname: string): boolean {
  return (
    pathname === "/api/approvals" ||
    ONE_PATH.test(pathname) ||
    DECIDE_PATH.test(pathname) ||
    WITHDRAW_PATH.test(pathname)
  );
}

function changed(deps: { changed?: () => void }): void {
  try {
    deps.changed?.();
  } catch {
    /* empty */
  }
}

function askerOf(req: http.IncomingMessage): string {
  return principalOf(req) ?? "loopback";
}

function claimedAgentOf(req: http.IncomingMessage): { claimedAs?: string } {
  if (!claimantIsPerson(principalOf(req))) return {};
  const c = actorFromHeaders(req.headers);
  return c?.kind === "agent" && c.agent ? { claimedAs: c.agent } : {};
}

function resultFor(a: Approval, asker: boolean): unknown {
  const r = a.result as Record<string, unknown> | undefined;
  if (!r || typeof r !== "object" || !("forAsker" in r)) return a.result;
  const { forAsker, ...rest } = r;
  return asker && forAsker && typeof forAsker === "object"
    ? { ...rest, ...(forAsker as Record<string, unknown>) }
    : rest;
}

export function forgetForAsker(a: Pick<Approval, "result">): void {
  const r = a.result as Record<string, unknown> | undefined;
  if (r && typeof r === "object" && "forAsker" in r) delete r.forAsker;
}

export function approvalView(
  a: Approval,
  o: { asker?: boolean } = {},
): Record<string, unknown> {
  return {
    id: a.id,
    action: a.action,
    ...(a.agent ? { agent: a.agent } : {}),
    ...(a.claimedAs && claimantIsPerson(a.actor)
      ? { claimedAs: a.claimedAs }
      : {}),
    summary: a.summary,
    ...(a.params ? { params: a.params } : {}),
    ...(a.details ? { details: a.details } : {}),
    ...(a.detailKeys ? { detailKeys: a.detailKeys } : {}),
    ...(a.note ? { note: a.note } : {}),
    ...(a.ownMode ? { ownMode: a.ownMode } : {}),
    ...(a.choices ? { choices: a.choices } : {}),
    ...(a.chosen ? { chosen: a.chosen } : {}),
    state: a.state,
    requestedAt: new Date(a.requestedAt).toISOString(),
    expiresAt: new Date(a.expiresAt).toISOString(),
    ...(a.decidedAt ? { decidedAt: new Date(a.decidedAt).toISOString() } : {}),
    ...(a.result !== undefined
      ? { result: resultFor(a, o.asker === true) }
      : {}),
    ...(a.endedBecause ? { endedBecause: a.endedBecause } : {}),
    ...(a.state === "expired"
      ? {
          reason:
            "Lapsed unanswered: the person did not answer before it expired. Nothing ran. Ask again if it is still needed.",
        }
      : {}),
    ...(a.ended &&
    (a.state === "done" || a.state === "denied" || a.state === "withdrawn")
      ? {
          reason: `${a.state === "done" ? "Done" : a.state === "denied" ? "Denied" : "Withdrawn"} at ${new Date(a.decidedAt ?? a.expiresAt).toISOString()}. Den keeps how it ended and whether it worked, not what it returned.`,
        }
      : {}),
    ...(a.state === "lost"
      ? {
          reason: `Lost at a restart: ${a.lostBecause ?? "Den could not bring it back."} Nothing ran from here. Ask again if it is still needed.`,
        }
      : {}),
  };
}

function allowLinkOf(
  a: Pick<Approval, "agent" | "state">,
  project: string | undefined,
  webUrl: (() => string | null) | undefined,
): { allowLink?: string } {
  if (!a.agent || a.state !== "pending" || !webUrl) return {};
  let url: string | null;
  try {
    url = webUrl();
  } catch {
    return {};
  }
  const link = allowLink(url, a.agent, project);
  return link ? { allowLink: link } : {};
}

export function forgetOnce(a: Pick<Approval, "result">): void {
  const r = a.result as Record<string, unknown> | undefined;
  if (r && typeof r === "object" && "once" in r) delete r.once;
}

async function jsonBody(
  req: http.IncomingMessage,
): Promise<Record<string, unknown> | null> {
  try {
    const raw = await readBody(req);
    if (raw.length > 32 * 1024) return null;
    const v: unknown = JSON.parse(raw || "{}");
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const refuse = (
  res: http.ServerResponse,
  status: number,
  code: string,
  error: string,
): void => sendJson(res, { ok: false, code, error }, status);

export async function askHeld(
  req: http.IncomingMessage,
  deps: ApprovalRouteDeps,
  body: Record<string, unknown> | null,
  opts: { coach?: unknown } = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const agent = agentPrincipalOf(req);
  const refused = (status: number, code: string, error: string) => ({
    status,
    body: { ok: false, code, error } as Record<string, unknown>,
  });
  let on: boolean;
  try {
    on = deps.enabled ? deps.enabled() : true;
  } catch {
    on = false;
  }
  if (!on) {
    return refused(
      403,
      "approvals_off",
      "This distribution turned the held writes off (mcp.approvals: false).",
    );
  }
  if (!body) {
    return refused(
      400,
      "bad_body",
      "The body must be JSON: { action, args, note? }.",
    );
  }
  const extra = Object.keys(body).filter(
    (k) => k !== "action" && k !== "args" && k !== "note" && k !== "ask",
  );
  if (extra.length) {
    return refused(400, "unknown_field", `Unknown field: ${extra.join(", ")}.`);
  }
  if (body.ask !== undefined && typeof body.ask !== "boolean") {
    return refused(400, "bad_body", "ask is true or false.");
  }
  const askAnyway = body.ask === true;
  if (
    askAnyway &&
    !(typeof body.note === "string" && body.note.trim().length > 0)
  ) {
    return refused(
      400,
      "ask_needs_note",
      "Asking anyway needs a note: one line for the person on why.",
    );
  }
  const action = typeof body.action === "string" ? body.action : "";
  const held = Object.hasOwn(deps.actions, action)
    ? deps.actions[action]
    : undefined;
  if (!held) {
    return refused(
      400,
      "unknown_action",
      `Den holds ${Object.keys(deps.actions).join(", ")} for the person; not "${action}".`,
    );
  }
  const args =
    body.args && typeof body.args === "object" && !Array.isArray(body.args)
      ? (body.args as Record<string, unknown>)
      : {};
  const checked = await held.check(
    args,
    agent
      ? {
          agent: agent.actor.slice("agent:".length),
          project: agent.workspace,
        }
      : {},
  );
  if (!checked.ok) {
    recordAction(
      auditActorOf(req),
      {
        verb: "approval-ask",
        detail: action,
        outcome: "refused",
        reason: checked.error,
      },
      principalOf(req),
    );
    return refused(400, "invalid_args", checked.error);
  }
  const stored = { ...checked.args };
  for (const k of checked.choices ?? []) delete stored[k];
  const project =
    typeof stored.project === "string" ? stored.project : agent?.workspace;
  let ran: { kind: PolicyKind; from: string } | null = null;
  let heldBy: string | undefined;
  let mode: InstallMode = "strict";
  try {
    mode = deps.installMode?.() ?? "strict";
  } catch {
    mode = "strict";
  }
  const choices = [...(checked.choices ?? [])];
  if (
    agent &&
    deps.policy &&
    !isCriticalWrite(action, checked.personOnly === true, checked.areas, mode)
  ) {
    try {
      const p = deps.policy(action, project, checked.personOnly === true, {
        args: stored,
        ...(checked.areas?.length ? { areas: checked.areas } : {}),
        ...(checked.category ? { category: checked.category } : {}),
      });
      if (p.kind !== "ask") {
        if (!askAnyway || isKindRow(action, p.from)) ran = p;
      } else if (!askAnyway) heldBy = p.from;
    } catch {
      ran = null;
    }
  }
  const widens = checked.personOnly === true;
  if (
    agent &&
    !ran &&
    !isCriticalWrite(action, widens, checked.areas, mode) &&
    deps.dontAsk?.offered(action, project, widens, {
      args: stored,
      ...(checked.areas?.length ? { areas: checked.areas } : {}),
      ...(checked.category ? { category: checked.category } : {}),
    })
  )
    choices.push(DONT_ASK);
  const ticket = agent ? null : newApprovalTicket();
  let a: Approval;
  try {
    a = deps.queue.request({
      ...(ticket ? { ticketHash: ticket.hash } : {}),
      actor: askerOf(req),
      ...(agent ? { agent: agent.actor.slice("agent:".length) } : {}),
      ...(agent ? {} : claimedAgentOf(req)),
      action,
      args: stored,
      summary: checked.summary,
      params: checked.params,
      details: checked.details,
      ...(checked.detailKeys?.length ? { detailKeys: checked.detailKeys } : {}),
      ...(checked.ownMode?.length ? { ownMode: checked.ownMode } : {}),
      ...(choices.length ? { choices } : {}),
      note: typeof body.note === "string" ? body.note : undefined,
      ...(opts.coach ? { coach: opts.coach } : {}),
    });
  } catch (e) {
    return refused(429, "too_many_waiting", (e as Error).message);
  }
  recordAction(
    auditActorOf(req),
    { verb: "approval-ask", detail: `${action}: ${a.summary} [${a.id}]` },
    principalOf(req),
  );
  const auto = autoDecision(deps, {
    ran,
    heldBy,
    askAnyway,
    action,
    checked,
    agent: a.agent,
    workspace: agent?.workspace,
  });
  if (auto) {
    const r = await deps.queue.decide(a.id, "allow", `auto:${auto}`);
    recordAction(
      auditActorOf(req),
      r.ok
        ? {
            verb: "approval-decide",
            detail: `auto-allow ${action}: ${a.summary} [${a.id}] (${auto})`,
          }
        : {
            verb: "approval-decide",
            detail: `auto-allow ${action} [${a.id}] (${auto})`,
            outcome: "refused",
            reason: r.code,
          },
      principalOf(req),
    );
    if (r.ok) a = r.approval;
    const failed = (a.result as { ok?: unknown } | undefined)?.ok === false;
    if (r.ok && ran?.kind === "notify" && !failed)
      try {
        deps.notify?.(a, project, ran.from);
      } catch {
        /* empty */
      }
  } else if (a.agent && a.state === "pending")
    try {
      deps.held?.(a.agent, project);
    } catch {
      /* empty */
    }
  changed(deps);
  return {
    status: 202,
    body: {
      ok: true,
      ...approvalView(a),
      ...(a.state === "pending" && a.agent && !askAnyway
        ? {
            askedBecause:
              heldBy ??
              criticalWhy(
                action,
                checked.personOnly === true,
                checked.areas,
                mode,
              ) ??
              undefined,
          }
        : {}),
      ...(ticket ? { ticket: ticket.ticket } : {}),
      ...allowLinkOf(a, agent?.workspace, deps.webUrl),
    },
  };
}

export async function handleApprovalRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  guard: Extract<GuardResult, { ok: true }>,
  deps: {
    queue: ApprovalQueue;
    actions: HeldActions;
    enabled?: () => boolean;
    autoAllow?: (
      action: string,
      agent: string,
      workspace: string | undefined,
    ) => string | null;
    policy?: (
      action: string,
      project: string | undefined,
      widens: boolean,
      ask?: {
        args: Record<string, unknown>;
        areas?: CriticalArea[];
        category?: SettingCategory;
      },
    ) => { kind: PolicyKind; from: string };
    installMode?: () => InstallMode;
    dontAsk?: DontAsk;
    notify?: (a: Approval, project: string | undefined, from: string) => void;
    held?: (agent: string, project: string | undefined) => void;
    changed?: () => void;
    withdrawn?: (a: Approval, reason: string, by: string) => void;
    webUrl?: () => string | null;
    testBedAsker?: (actor: string) => boolean;
  },
): Promise<boolean> {
  if (!isApprovalPath(pathname)) return false;
  const method = (req.method ?? "GET").toUpperCase();
  res.setHeader("Cache-Control", "no-store");
  const agent = agentPrincipalOf(req);

  if (pathname === "/api/approvals" && method === "POST") {
    const r = await askHeld(req, deps, await jsonBody(req));
    sendJson(res, r.body, r.status);
    return true;
  }

  if (
    pathname === "/api/approvals" &&
    (method === "GET" || method === "HEAD")
  ) {
    if (agent) {
      sendJson(res, {
        ok: true,
        mine: deps.queue.ofActor(agent.actor).map((x) => approvalView(x)),
      });
      return true;
    }
    const mineOf = principalOf(req);
    if (
      new URL(req.url ?? "/", "http://x").searchParams.get("mine") === "1" &&
      mineOf
    ) {
      sendJson(res, {
        ok: true,
        mine: deps.queue.ofActor(mineOf).map((x) => approvalView(x)),
      });
      return true;
    }
    if (new URL(req.url ?? "/", "http://x").searchParams.get("count") === "1") {
      sendJson(res, { ok: true, waiting: deps.queue.pending().length });
      return true;
    }
    const who = approverAllowed(req, guard, "read");
    if (!who.ok) {
      sendJson(
        res,
        {
          ok: false,
          code: who.code,
          error:
            "What waits for the person is theirs to see: a signed-in browser holding its approval key.",
          waiting: deps.queue.pending().length,
        },
        403,
      );
      return true;
    }
    sendJson(res, {
      ok: true,
      pending: deps.queue.pending().map((x) => approvalView(x)),
    });
    return true;
  }

  const one = ONE_PATH.exec(pathname);
  if (one && (method === "GET" || method === "HEAD")) {
    const a = deps.queue.get(one[1]);
    const ticket = req.headers[APPROVAL_TICKET_HEADER];
    const mayRead =
      !!a &&
      (a.unknown === true ||
        (agent
          ? a.actor === agent.actor
          : deps.queue.ticketMatches(
              a.id,
              typeof ticket === "string" ? ticket : undefined,
            ) || approverAllowed(req, guard, "read").ok));
    if (!a || !mayRead) {
      refuse(
        res,
        404,
        "not_found",
        "No such request (it may have ended at a restart).",
      );
      return true;
    }
    const asker = agent
      ? a.actor === agent.actor
      : deps.queue.ticketMatches(
          a.id,
          typeof ticket === "string" ? ticket : undefined,
        );
    sendJson(res, {
      ok: true,
      ...approvalView(a, { asker }),
      ...(agent ? allowLinkOf(a, agent.workspace, deps.webUrl) : {}),
    });
    if (asker && a.state === "done" && method === "GET") forgetForAsker(a);
    return true;
  }

  async function operatorMayRun(a: Approval): Promise<boolean> {
    try {
      const act = Object.hasOwn(deps.actions, a.action)
        ? deps.actions[a.action]
        : undefined;
      if (!act) return false;
      const again = await act.check({ ...a.args }, undefined, { again: true });
      if (!again.ok || again.personOnly === true) return false;
      const mode = deps.installMode?.() ?? "strict";
      return !isCriticalWrite(a.action, false, again.areas, mode);
    } catch {
      return false;
    }
  }

  const dec = DECIDE_PATH.exec(pathname);
  if (dec && method === "POST") {
    const opAllow = operatorActOf(req) === "approval-allow";
    const who: ReturnType<typeof approverAllowed> = opAllow
      ? { ok: true, session: OPERATOR_PRINCIPAL }
      : approverAllowed(req, guard);
    let opBody: Awaited<ReturnType<typeof jsonBody>> = null;
    if (opAllow) {
      opBody = await jsonBody(req);
      const body = opBody;
      const held = deps.queue.get(dec[1]);
      let bed = false;
      try {
        bed = !!held && deps.testBedAsker?.(held.actor) === true;
      } catch {
        bed = false;
      }
      let refusal: string | null =
        body?.decision !== "allow"
          ? "operator_allow_only"
          : !bed
            ? "operator_not_test_bed"
            : !OPERATOR_HELD_ACTIONS.includes(held!.action)
              ? "operator_action_not_allowed"
              : null;
      if (!refusal && !(await operatorMayRun(held!))) {
        refusal = "operator_action_not_allowed";
      }
      if (refusal) {
        recordAction(
          auditActorOf(req),
          {
            verb: "approval-decide",
            detail: dec[1],
            outcome: "refused",
            reason: refusal,
          },
          principalOf(req),
        );
        refuse(
          res,
          403,
          refusal,
          refusal === "operator_allow_only"
            ? "The test operator may only Allow."
            : refusal === "operator_action_not_allowed"
              ? "The test operator may Allow only a routine setting change: this one is the person's."
              : "The test operator may Allow only what a test bed's own agent asked for.",
        );
        return true;
      }
    }
    if (!who.ok) {
      recordAction(
        auditActorOf(req),
        {
          verb: "approval-decide",
          detail: dec[1],
          outcome: "refused",
          reason: who.code,
        },
        principalOf(req),
      );
      refuse(res, 403, who.code, who.error);
      return true;
    }
    const body = opAllow ? opBody : await jsonBody(req);
    const decision = body?.decision;
    if (decision !== "allow" && decision !== "deny") {
      refuse(res, 400, "bad_decision", 'decision is "allow" or "deny".');
      return true;
    }
    const found = deps.queue.get(dec[1]);
    const pick = found
      ? chosenOf(found, body?.choices)
      : { ok: true as const, chosen: {} };
    if (!pick.ok) {
      refuse(res, 400, "bad_choice", pick.error);
      return true;
    }
    const r = await deps.queue.decide(
      dec[1],
      decision as Decision,
      who.session,
      pick.chosen,
    );
    const again =
      r.ok && !r.repeat && decision === "allow" && pick.chosen[DONT_ASK]
        ? deps.dontAsk?.stop(r.approval)
        : undefined;
    if (!(r.ok && r.repeat))
      recordAction(
        auditActorOf(req),
        r.ok
          ? {
              verb: "approval-decide",
              detail: `${decision} ${r.approval.action}: ${r.approval.summary} [${dec[1]}]`,
            }
          : {
              verb: "approval-decide",
              detail: `${decision} [${dec[1]}]`,
              outcome: "refused",
              reason: r.code,
            },
        principalOf(req),
      );
    changed(deps);
    if (r.ok) {
      sendJson(res, {
        ok: true,
        ...approvalView(r.approval),
        ...(again ? { dontAsk: again } : {}),
      });
      forgetOnce(r.approval);
    } else
      refuse(
        res,
        r.code === "not_found"
          ? 404
          : r.code === "expired" || r.code === "lost"
            ? 410
            : 409,
        r.code,
        r.error,
      );
    return true;
  }

  const wd = WITHDRAW_PATH.exec(pathname);
  if (wd && method === "POST") {
    const asker = agent ? agent.actor : principalOf(req);
    const refused = (status: number, code: string, error: string) => {
      recordAction(
        auditActorOf(req),
        {
          verb: "approval-withdraw",
          detail: wd[1],
          outcome: "refused",
          reason: code,
        },
        principalOf(req),
      );
      refuse(res, status, code, error);
      return true;
    };
    if (!asker)
      return refused(
        403,
        "not_asker",
        "Only the one that asked may withdraw a request: sign in, or use the asking agent's token.",
      );
    const body = await jsonBody(req);
    const given = body?.reason;
    if (
      body === null ||
      (given !== undefined &&
        (typeof given !== "string" ||
          /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(given) ||
          given.trim().length > WITHDRAW_REASON_MAX))
    )
      return refused(
        400,
        "bad_reason",
        `A reason is one line, at most ${WITHDRAW_REASON_MAX} characters.`,
      );
    const reason = typeof given === "string" ? given.trim() : "";
    const r = deps.queue.withdraw(wd[1], asker);
    if (!r.ok)
      return refused(
        r.code === "not_found"
          ? 404
          : r.code === "not_asker"
            ? 403
            : r.code === "expired" || r.code === "lost"
              ? 410
              : 409,
        r.code,
        r.error,
      );
    recordAction(
      auditActorOf(req),
      {
        verb: "approval-withdraw",
        detail: `withdrawn by ${asker}: ${r.approval.action}: ${r.approval.summary}${reason ? `: ${reason}` : ""} [${wd[1]}]`,
      },
      principalOf(req),
    );
    changed(deps);
    if (reason)
      try {
        deps.withdrawn?.(r.approval, reason, asker);
      } catch (bellError) {
        void bellError;
      }
    sendJson(res, { ok: true, ...approvalView(r.approval) });
    return true;
  }

  res.writeHead(405, { Allow: "GET, POST" });
  res.end();
  return true;
}

export const UNDOABLE_ACTIONS: ReadonlySet<string> = new Set([
  "setting_change",
  "project_event_feed_add",
  "project_event_feed_remove",
]);

export function notePolicyRun(
  store: Pick<NotificationStore, "add">,
  a: Pick<Approval, "id" | "agent" | "summary"> &
    Partial<Pick<Approval, "action" | "result">>,
  project: string | undefined,
): void {
  const name = a.agent ?? "An agent";
  const undoable =
    UNDOABLE_ACTIONS.has(a.action ?? "") &&
    (a.result as { ok?: unknown } | undefined)?.ok === true;
  store.add({
    ...(undoable ? { undo: { approval: a.id } } : {}),
    kind: "service",
    subject: `record:approval-${a.id}`,
    scope: `workspace/${project ?? "den-server"}`,
    text: `${name} did this without your Allow: ${a.summary}`,
    msg: { key: "bell.m.policyRan", vars: { name, what: a.summary } },
    link: "/agents",
  });
}
export function noteDontAsk(
  store: Pick<NotificationStore, "add">,
  a: { action: string; id: string },
  project: string | undefined,
): void {
  store.add({
    kind: "service",
    subject: `record:dont-ask-${a.id}`,
    scope: `workspace/${project ?? "den-server"}`,
    text: `You stopped Den asking about ${a.action}. It runs and tells you now.`,
    msg: { key: "bell.m.dontAsk", vars: { kind: a.action } },
    link: `/?settings=agents.approvals_writes.${a.action}`,
  });
}
export type ApprovalRouteDeps = Parameters<typeof handleApprovalRoutes>[4];
