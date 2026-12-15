import * as fs from "fs";
import * as path from "path";
import { writePrivate } from "../shared/agents/records.js";
import { redactSecrets } from "../secrets/redact.js";

export interface ApplyLink {
  approval: string;
  at: string;
  was?: number;
}

export type ApplyState = "waiting" | "applied" | "denied" | "failed";

function appliesFile(stateDir: string): string {
  return path.join(stateDir, "coach", "applies.json");
}

const isLink = (v: unknown): v is ApplyLink =>
  !!v &&
  typeof v === "object" &&
  typeof (v as ApplyLink).approval === "string" &&
  typeof (v as ApplyLink).at === "string";

const BAD_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function readApplyLinks(stateDir: string): Record<string, ApplyLink> {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(appliesFile(stateDir), "utf-8"));
  } catch {
    return {};
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, ApplyLink> = Object.create(null);
  for (const [id, v] of Object.entries(raw as Record<string, unknown>))
    if (!BAD_KEYS.has(id) && isLink(v))
      out[id] = {
        approval: v.approval,
        at: v.at,
        ...(typeof v.was === "number" ? { was: v.was } : {}),
      };
  return out;
}

export function applyLinkOf(stateDir: string, id: string): ApplyLink | null {
  const links = readApplyLinks(stateDir);
  return Object.hasOwn(links, id) ? links[id] : null;
}

export function linkApply(
  stateDir: string,
  id: string,
  approval: string,
  at: string,
  was?: number,
): void {
  if (BAD_KEYS.has(id)) return;
  const links = readApplyLinks(stateDir);
  links[id] = { approval, at, ...(was === undefined ? {} : { was }) };
  fs.mkdirSync(path.dirname(appliesFile(stateDir)), { recursive: true });
  writePrivate(appliesFile(stateDir), JSON.stringify(links, null, 2) + "\n");
}

export function applyStateOf(
  a: { state: string; result?: unknown } | null,
): ApplyState {
  if (!a) return "failed";
  if (a.state === "pending" || a.state === "running") return "waiting";
  if (a.state === "done")
    return (a.result as { ok?: unknown } | undefined)?.ok === false
      ? "failed"
      : "applied";
  if (a.state === "denied" || a.state === "expired" || a.state === "withdrawn")
    return "denied";
  return "failed";
}

export interface ApplyView {
  state: ApplyState;
  decidedAt?: string;
  by?: string;
  reason?: string;
}

const MAX_REASON = 200;

export function applyViewOf(
  a: {
    state: string;
    result?: unknown;
    decidedBy?: string;
    decidedAt?: number;
  } | null,
  owner?: string,
): ApplyView {
  const state = applyStateOf(a);
  if (!a || state === "waiting") return { state };
  const v: ApplyView = { state };
  if (typeof a.decidedAt === "number" && Number.isFinite(a.decidedAt))
    v.decidedAt = new Date(a.decidedAt).toISOString();
  if (owner && a.decidedBy && !a.decidedBy.startsWith("auto:")) v.by = owner;
  const err = (a.result as { error?: unknown } | undefined)?.error;
  if (state === "failed" && typeof err === "string" && err.trim())
    v.reason = redactSecrets(err.trim()).slice(0, MAX_REASON);
  return v;
}
