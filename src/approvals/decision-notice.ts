import { embedDelivery, type Delivery } from "../hub-link/hub-delivery.js";
import { redactSecrets, safeLine } from "../secrets/redact.js";
import type { Approval } from "./approvals.js";

export interface HeldDecision {
  held_id: string;
  kind: string;
  decision: "allowed" | "denied" | "expired";
  by: string | null;
  at: string;
  note: string | null;
  asked: string;
  result_url: string | null;
  result?: Record<string, unknown>;
}

const SECRET_KEY =
  /token|secret|passw|passphrase|credential|cookie|nonce|private|authorization|api_?key|^once$|^forAsker$|^env$/i;
const MAX_STRING = 600;
const MAX_ITEMS = 20;
const MAX_RESULT = 2000;
const MAX_DEPTH = 4;
const READ_WITH = "approval_check";

const clean = (v: string) => safeLine(v).slice(0, MAX_STRING);

function scrub(v: unknown, depth: number): unknown {
  if (typeof v === "string") return clean(v);
  if (!v || typeof v !== "object") return v;
  if (depth >= MAX_DEPTH) return undefined;
  if (Array.isArray(v))
    return v.slice(0, MAX_ITEMS).map((x) => scrub(x, depth + 1));
  return Object.fromEntries(
    Object.entries(v as Record<string, unknown>)
      .filter(([k]) => !SECRET_KEY.test(k))
      .slice(0, MAX_ITEMS)
      .map(([k, x]) => [redactSecrets(k), scrub(x, depth + 1)]),
  );
}

function resultOf(raw: unknown): Record<string, unknown> {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;
  const head = {
    ok: r.ok !== false,
    ...(typeof r.error === "string" ? { error: clean(r.error) } : {}),
  };
  const full = {
    ...(scrub(r, 0) as Record<string, unknown>),
    ...head,
    ...("forAsker" in r ? { read_with: READ_WITH } : {}),
  };
  return JSON.stringify(full).length > MAX_RESULT
    ? { ...head, read_with: READ_WITH }
    : full;
}

export function heldDecision(a: Approval, by: string | null): HeldDecision {
  const decision =
    a.state === "done"
      ? "allowed"
      : a.state === "expired"
        ? "expired"
        : "denied";
  return {
    held_id: a.id,
    kind: a.action,
    decision,
    by:
      decision === "expired" || !by ? null : clean(by.replace(/^person:/, "")),
    at: new Date(a.decidedAt ?? a.expiresAt).toISOString(),
    note: a.endedBecause ?? null,
    asked: clean(a.summary),
    result_url: null,
    ...(decision === "allowed" ? { result: resultOf(a.result) } : {}),
  };
}

export function decisionText(h: HeldDecision): string {
  const then =
    h.decision !== "allowed"
      ? "Nothing ran."
      : h.result?.ok === false
        ? "It was allowed, and the call failed."
        : "It was allowed, and the call ran.";
  return [
    "from: Den, about your own held request",
    `held: ${JSON.stringify(h)}`,
    `${then} Den sends this once: don't poll or ask anyone to relay it.`,
  ].join("\n");
}

export interface DecisionTellerDeps {
  relay: (dv: Delivery) => Promise<boolean>;
  seen: (id: string) => boolean;
  landed: (id: string) => boolean;
  fallback: (agent: string, text: string) => Promise<string>;
  projectOf?: (a: Approval) => string | undefined;
}

export function decisionTeller(d: DecisionTellerDeps) {
  const waiting = new Map<string, string>();

  async function tell(a: Approval, by: string | null): Promise<string> {
    if (!a.actor.startsWith("agent:")) return "not an agent";
    const agent = a.actor.slice("agent:".length);
    const h = heldDecision(a, by);
    const text = decisionText(h);
    let project: string | undefined;
    try {
      project = d.projectOf?.(a);
    } catch {
      project = undefined;
    }
    const dv = embedDelivery({
      id: `held:${a.id}`,
      agent,
      project: project ?? "",
      origin: "den",
      text,
      at: Date.parse(h.at),
    });
    try {
      waiting.set(dv.id, agent);
      if (await d.relay(dv)) return "queued";
      if (d.seen(dv.id)) return "queued";
      waiting.delete(dv.id);
      return await d.fallback(agent, text);
    } catch (e) {
      waiting.delete(dv.id);
      return `not told: ${(e as Error)?.message ?? String(e)}`;
    }
  }

  return {
    decided: (a: Approval, by: string | null) => tell(a, by),
    expired: (a: Approval) => tell(a, null),
    due(): Set<string> {
      for (const id of waiting.keys()) if (d.landed(id)) waiting.delete(id);
      return new Set(waiting.values());
    },
  };
}

export function serverDecisionTeller(
  d: Pick<DecisionTellerDeps, "fallback" | "projectOf">,
) {
  let queue: typeof import("../hub-link/hub-delivery-service.js") | undefined;
  return decisionTeller({
    ...d,
    relay: async (dv) => {
      queue = await import("../hub-link/hub-delivery-service.js");
      return queue.relayMessage(dv);
    },
    seen: (id) => queue?.relaySeen(id) ?? false,
    landed: (id) => queue?.relayLanded(id) ?? false,
  });
}
