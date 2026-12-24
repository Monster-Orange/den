import { redactSecrets, safeLine } from "../secrets/redact.js";

export interface HeldDecision {
  held_id: string;
  kind: string;
  decision: "allowed" | "denied" | "expired" | "withdrawn";
  by: string | null;
  at: string;
  note: string | null;
  why?: string;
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
const OUTPUT_KEYS = ["stdout", "stderr"];

export const clean = (v: string) => safeLine(v).slice(0, MAX_STRING);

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

export function resultOf(raw: unknown): Record<string, unknown> {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;
  const head = {
    ok: r.ok !== false,
    ...(typeof r.error === "string" ? { error: clean(r.error) } : {}),
  };
  const long = OUTPUT_KEYS.filter(
    (k) => typeof r[k] === "string" && (r[k] as string).length > MAX_STRING,
  );
  const shown = Object.fromEntries(
    Object.entries(r).filter(([k]) => !long.includes(k)),
  );
  const full = {
    ...(scrub(shown, 0) as Record<string, unknown>),
    ...head,
    ...("forAsker" in r || long.length ? { read_with: READ_WITH } : {}),
  };
  return JSON.stringify(full).length > MAX_RESULT
    ? { ...head, read_with: READ_WITH }
    : full;
}

export function heldLine(h: HeldDecision): string {
  return `held: ${JSON.stringify(h)}`;
}

export function heldThen(h: HeldDecision): string {
  const then =
    h.decision === "allowed" && !h.result
      ? "It was allowed (result_unknown): Den has no result to show."
      : h.decision !== "allowed"
        ? "Nothing ran."
        : h.result?.already === "started"
          ? "It was started another way, so Den ran nothing."
          : h.result?.ok === false
            ? "It was allowed, and the call failed."
            : "It was allowed, and the call ran.";
  return `${then} Den sends this once: don't poll or ask anyone to relay it.`;
}

const DECISIONS = new Set(["allowed", "denied", "expired", "withdrawn"]);

export function readHeldObject(
  v: unknown,
  safeUrl: (u: unknown) => string,
): HeldDecision | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const str = (x: unknown) => (typeof x === "string" ? clean(x) : "");
  const id = str(r.held_id);
  const decision = str(r.decision);
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(id) || !DECISIONS.has(decision))
    return null;
  const url = safeUrl(r.result_url);
  return {
    held_id: id,
    kind: str(r.kind),
    decision: decision as HeldDecision["decision"],
    by: str(r.by) || null,
    at: str(r.at),
    note: str(r.note) || null,
    ...(str(r.why) ? { why: str(r.why) } : {}),
    asked: str(r.asked),
    result_url: url || null,
    ...(decision === "allowed" &&
    typeof (r.result as { ok?: unknown } | null)?.ok === "boolean"
      ? { result: resultOf(r.result) }
      : {}),
  };
}

export function readHeld(
  r: Record<string, unknown>,
  decided: "allowed" | "denied" | undefined,
  safeUrl: (u: unknown) => string,
): {
  heldId?: string;
  heldState?: "applied" | "failed" | "refused";
  heldObject?: HeldDecision;
  decision?: "allowed" | "denied";
} {
  const held =
    r.held && typeof r.held === "object"
      ? (r.held as Record<string, unknown>)
      : null;
  const hid = typeof r.held_id === "string" ? r.held_id : held?.id;
  const ho = readHeldObject(r.held, safeUrl);
  const id =
    typeof hid === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(hid)
      ? hid
      : ho?.held_id;
  const state = held?.state;
  const verdict = ho?.decision;
  return {
    ...(id ? { heldId: id } : {}),
    ...(state === "applied" || state === "failed" || state === "refused"
      ? { heldState: state }
      : {}),
    ...(ho ? { heldObject: ho } : {}),
    ...(!decided && (verdict === "allowed" || verdict === "denied")
      ? { decision: verdict }
      : {}),
  };
}

export function heldRaw(d: {
  heldId?: string;
  heldState?: string;
  heldObject?: HeldDecision;
}): Record<string, unknown> {
  return {
    ...(d.heldId ? { held_id: d.heldId } : {}),
    ...(d.heldState || d.heldObject
      ? {
          held: {
            ...(d.heldState ? { state: d.heldState } : {}),
            ...d.heldObject,
          },
        }
      : {}),
  };
}
