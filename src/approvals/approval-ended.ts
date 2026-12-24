import { redactSecrets } from "../secrets/redact.js";
import type { Approval, ApprovalState } from "./approval-types.js";

export const ID_RE = /^[A-Za-z0-9_-]{16}$/;

export interface EndedRec {
  id: string;
  actor: string;
  agent?: string;
  action: string;
  state: ApprovalState;
  requestedAt: number;
  expiresAt: number;
  decidedAt: number;
  ok?: boolean;
  error?: string;
  lostBecause?: string;
  interrupted?: true;
  endedBecause?: "actor_gone";
  ticketHash?: string;
}

export const ENDED_STATES: ReadonlySet<ApprovalState> = new Set<ApprovalState>([
  "done",
  "denied",
  "expired",
  "withdrawn",
  "lost",
]);

export function endedOf(a: Approval): EndedRec {
  const r = a.result as { ok?: unknown; error?: unknown } | undefined;
  const failed =
    a.state === "done" && !!r && typeof r === "object" && r.ok === false;
  return {
    id: a.id,
    actor: a.actor,
    ...(a.agent ? { agent: a.agent } : {}),
    action: a.action,
    state: a.state,
    requestedAt: a.requestedAt,
    expiresAt: a.expiresAt,
    decidedAt: a.decidedAt ?? a.expiresAt,
    ...(a.state === "done" ? { ok: !failed } : {}),
    ...(failed && typeof r.error === "string"
      ? { error: redactSecrets(r.error).slice(0, 300) }
      : {}),
    ...(a.lostBecause
      ? { lostBecause: redactSecrets(a.lostBecause).slice(0, 300) }
      : {}),
    ...(a.interrupted ? { interrupted: true as const } : {}),
    ...(a.endedBecause ? { endedBecause: a.endedBecause } : {}),
    ...(a.ticketHash ? { ticketHash: a.ticketHash } : {}),
  };
}

export function reviveEnded(raw: unknown): EndedRec | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const str = (k: string) =>
    typeof r[k] === "string" ? (r[k] as string) : undefined;
  const num = (k: string) =>
    typeof r[k] === "number" && Number.isFinite(r[k]) ? (r[k] as number) : NaN;
  const id = str("id");
  const actor = str("actor");
  const action = str("action");
  const state = r.state as ApprovalState;
  if (
    !id ||
    !ID_RE.test(id) ||
    !actor ||
    !action ||
    !ENDED_STATES.has(state) ||
    [num("requestedAt"), num("expiresAt"), num("decidedAt")].some((n) =>
      Number.isNaN(n),
    )
  )
    return null;
  const agent = str("agent");
  const error = str("error");
  const lostBecause = str("lostBecause");
  const ticketHash = str("ticketHash");
  return {
    id,
    actor,
    ...(agent ? { agent } : {}),
    action,
    state,
    requestedAt: num("requestedAt"),
    expiresAt: num("expiresAt"),
    decidedAt: num("decidedAt"),
    ...(typeof r.ok === "boolean" ? { ok: r.ok } : {}),
    ...(error ? { error } : {}),
    ...(lostBecause ? { lostBecause } : {}),
    ...(r.interrupted === true ? { interrupted: true as const } : {}),
    ...(r.endedBecause === "actor_gone"
      ? { endedBecause: "actor_gone" as const }
      : {}),
    ...(ticketHash ? { ticketHash } : {}),
  };
}

export function approvalOfEnded(e: EndedRec): Approval {
  return {
    id: e.id,
    actor: e.actor,
    ...(e.agent ? { agent: e.agent } : {}),
    action: e.action,
    args: {},
    summary: "",
    requestedAt: e.requestedAt,
    expiresAt: e.expiresAt,
    decidedAt: e.decidedAt,
    state: e.state,
    ...(e.ok !== undefined
      ? { result: { ok: e.ok, ...(e.error ? { error: e.error } : {}) } }
      : {}),
    ...(e.lostBecause ? { lostBecause: e.lostBecause } : {}),
    ...(e.interrupted ? { interrupted: true as const } : {}),
    ...(e.endedBecause ? { endedBecause: e.endedBecause } : {}),
    ended: true,
  };
}
