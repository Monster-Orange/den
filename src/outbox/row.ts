import {
  cannotResumeRuntime,
  isCannotResumeWords,
} from "../shared/agents/cannot-resume.js";
import { hubMessages } from "./hub-queue.js";
import { fileStore, outboxFiles } from "./outbox-file-store.js";
import type { OutboxMsg, OutboxState } from "./outbox.js";
import { readWhenChanged } from "./stamped-read.js";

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

const stateAt = readWhenChanged<OutboxState>(
  (file) => fileStore(file).load(),
  {},
);

export const rowMessages = (
  stateDir: string,
): ((agent: string) => RowMessages | undefined) => {
  const state = stateAt(outboxFiles(stateDir).messages);
  const hub = hubMessages(stateDir);
  return (agent) => {
    const list = state[agent] ?? [];
    const queued = hub(agent);
    const trying = new Set(
      queued.filter((m) => m.state === "waiting").map((m) => m.id),
    );
    const kept = list.filter(
      (m) =>
        m.state !== "failed" || !m.id.split("|").every((id) => trying.has(id)),
    );
    const typed = new Set(kept.flatMap((m) => m.id.split("|")));
    return messagesOf([...kept, ...queued.filter((m) => !typed.has(m.id))]);
  };
};
