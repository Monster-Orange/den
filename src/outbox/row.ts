import * as fs from "node:fs";
import {
  cannotResumeRuntime,
  isCannotResumeWords,
} from "../shared/agents/cannot-resume.js";
import { hubMessages } from "./hub-queue.js";
import { fileStore, outboxFiles } from "./outbox-file-store.js";
import type { OutboxMsg, OutboxState } from "./outbox.js";

export const CHOSEN_REASONS: ReadonlySet<string> = new Set([
  "taken-back",
  "declined",
]);

const WENT: ReadonlySet<string> = new Set(["delivered", "sent-not-confirmed"]);

export type RowMessages = {
  waiting?: number;
  failed?: { n: number; reason: string; runtime?: string };
  unconfirmed?: true;
};

const CAUSES = new Set(["agent-not-resumable", "agent-removed"]);

export const whyFailed = (
  m: OutboxMsg,
): { reason: string; runtime?: string } => {
  if (isCannotResumeWords(m.detail))
    return { reason: "cannot-resume", runtime: cannotResumeRuntime(m.detail) };
  const reason = m.reason ?? "failed";
  return reason === "no-route" && CAUSES.has(m.detail ?? "")
    ? { reason: m.detail! }
    : { reason };
};

export const messagesOf = (list: OutboxMsg[]): RowMessages | undefined => {
  const settled = (m: OutboxMsg): number => m.settledAt ?? m.createdAt;
  const arrived = Math.max(
    0,
    ...list.filter((m) => WENT.has(m.state)).map(settled),
  );
  const failed = list
    .filter(
      (m) =>
        m.state === "failed" &&
        !CHOSEN_REASONS.has(m.reason ?? "") &&
        settled(m) > arrived,
    )
    .sort((a, b) => settled(a) - settled(b));
  const waiting = list.filter(
    (m) => m.state === "waiting" || m.state === "handed",
  ).length;
  const newest = [...list].sort((a, b) => a.createdAt - b.createdAt).at(-1);
  const out: RowMessages = {
    ...(waiting ? { waiting } : {}),
    ...(failed.length
      ? { failed: { n: failed.length, ...whyFailed(failed.at(-1)!) } }
      : {}),
    ...(!waiting && !failed.length && newest?.state === "sent-not-confirmed"
      ? { unconfirmed: true as const }
      : {}),
  };
  return Object.keys(out).length ? out : undefined;
};

const loaded = new Map<string, { stamp: string; state: OutboxState }>();

const stateAt = (file: string): OutboxState => {
  const at = fs.statSync(file, { throwIfNoEntry: false });
  if (!at) return {};
  const stamp = `${at.ino}:${at.mtimeMs}:${at.size}`;
  const had = loaded.get(file);
  if (had?.stamp === stamp) return had.state;
  const state = fileStore(file).load();
  loaded.set(file, { stamp, state });
  return state;
};

export const rowMessages = (
  stateDir: string,
): ((agent: string) => RowMessages | undefined) => {
  const state = stateAt(outboxFiles(stateDir).messages);
  const hub = hubMessages(stateDir);
  return (agent) => {
    const list = state[agent] ?? [];
    const typed = new Set(list.flatMap((m) => m.id.split("|")));
    return messagesOf([...list, ...hub(agent).filter((m) => !typed.has(m.id))]);
  };
};
