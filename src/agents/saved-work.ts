import * as fs from "fs";
import * as path from "path";
import { handoffParts } from "../shared/agents/handoff.js";
import { agentFilesDir, type AgentRecord } from "../shared/agents/records.js";
import { handoffFile } from "../shared/agents/rotation.js";
import { NOTIFICATIONS_FILE } from "../notifications/notifications.js";

export type SavedWork =
  | "handoff"
  | "message"
  | "question"
  | "watch"
  | "issue"
  | "work"
  | "unreadable";

const EMPTY = /^(?:[-*]\s*)?(?:none|nothing|n\/a|-)?\.?$/i;

function read(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf-8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

function json<T>(file: string): T | null {
  const text = read(file);
  return text === null ? null : (JSON.parse(text) as T);
}

function openHandoff(stateDir: string, id: string): boolean {
  const text = read(handoffFile(agentFilesDir(stateDir, id)));
  if (text === null) return false;
  const parts = handoffParts(text);
  return (["Open items", "Next step"] as const).some((p) =>
    (parts.get(p) ?? []).some((line) => !EMPTY.test(line)),
  );
}

function openMessage(stateDir: string, id: string): boolean {
  const held = json<{
    held?: {
      queue?: Record<string, unknown[]>;
      active?: Record<string, unknown>;
    };
  }>(path.join(stateDir, "hub", "deliveries-seen.json"))?.held;
  return Boolean(held?.queue?.[id]?.length || held?.active?.[id]);
}

function openQuestion(stateDir: string, id: string): boolean {
  const store = json<{
    items?: {
      subject?: string;
      settled?: unknown;
      msg?: { key?: string };
    }[];
  }>(path.join(stateDir, NOTIFICATIONS_FILE));
  return (store?.items ?? []).some(
    (n) =>
      n.subject === `agent:${id}` &&
      !n.settled &&
      n.msg?.key === "bell.m.asked",
  );
}

function openWatch(stateDir: string, id: string): boolean {
  const dir = path.join(stateDir, "github");
  const prs = json<{ watches?: { agent?: string; phase?: string }[] }>(
    path.join(dir, "watches.json"),
  );
  const files = json<{
    files?: { agent?: string; doneAt?: number; delivered?: boolean }[];
  }>(path.join(dir, "follow-ups.json"));
  return (
    (prs?.watches ?? []).some((w) => w.agent === id && w.phase !== "done") ||
    (files?.files ?? []).some(
      (f) => f.agent === id && (!f.doneAt || !f.delivered),
    )
  );
}

export function savedWork(stateDir: string, rec: AgentRecord): SavedWork[] {
  const out: SavedWork[] = [];
  const sources = [
    ["handoff", openHandoff],
    ["message", openMessage],
    ["question", openQuestion],
    ["watch", openWatch],
  ] as const;
  for (const [code, open] of sources)
    try {
      if (open(stateDir, rec.id)) out.push(code);
    } catch {
      if (!out.includes("unreadable")) out.push("unreadable");
    }
  return out;
}
