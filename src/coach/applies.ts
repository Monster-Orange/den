import * as fs from "fs";
import * as path from "path";
import { writePrivate, type AgentRecord } from "../shared/agents/records.js";
import type { ApplyUndo } from "./undo-types.js";
import { redactSecrets } from "../secrets/redact.js";

export interface ApplyLink {
  approval: string;
  at: string;
  was?: number;
  undo?: ApplyUndo;
  reads?: ReadAsk[];
}

export interface ReadAsk {
  approval: string;
  path: string;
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

const isReadAsk = (v: unknown): v is ReadAsk =>
  !!v &&
  typeof (v as ReadAsk).approval === "string" &&
  typeof (v as ReadAsk).path === "string";

const isText = (v: unknown) => v === null || typeof v === "string";

const isUndo = (v: unknown): v is ApplyUndo => {
  const u = v as ApplyUndo | undefined;
  return (
    !!u &&
    typeof u.persona === "string" &&
    typeof u.workspace === "string" &&
    isText(u.before) &&
    isText(u.after) &&
    (u.record === undefined ||
      (typeof u.record.agent === "string" && Array.isArray(u.record.added)))
  );
};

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
        ...(isUndo(v.undo) ? { undo: v.undo } : {}),
        ...(Array.isArray(v.reads) ? { reads: v.reads.filter(isReadAsk) } : {}),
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
  undo?: ApplyUndo,
  reads?: ReadAsk[],
): void {
  if (BAD_KEYS.has(id)) return;
  const links = readApplyLinks(stateDir);
  links[id] = {
    approval,
    at,
    ...(was === undefined ? {} : { was }),
    ...(undo ? { undo } : {}),
    ...(reads?.length ? { reads } : {}),
  };
  saveLinks(stateDir, links);
}

export function updateApplyUndo(
  stateDir: string,
  id: string,
  undo: ApplyUndo,
): void {
  const links = readApplyLinks(stateDir);
  if (!Object.hasOwn(links, id)) return;
  links[id] = { ...links[id], undo };
  saveLinks(stateDir, links);
}

export function unlinkApply(stateDir: string, id: string): void {
  const links = readApplyLinks(stateDir);
  delete links[id];
  saveLinks(stateDir, links);
}

function saveLinks(stateDir: string, links: Record<string, ApplyLink>): void {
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

export function subagentModelChangedAt(
  stateDir: string,
  rec: Pick<AgentRecord, "persona" | "workspace" | "subagents">,
): number | undefined {
  const { model, from } = rec.subagents ?? {};
  if (from !== "persona" || !model || model.includes("opus")) return undefined;
  const times = Object.entries(readApplyLinks(stateDir))
    .filter(
      ([id, l]) =>
        id.startsWith("subagent_opus:") &&
        l.undo?.persona === rec.persona &&
        l.undo?.workspace === rec.workspace,
    )
    .map(([, l]) => Date.parse(l.at))
    .filter(Number.isFinite);
  return times.length ? Math.max(...times) : undefined;
}
