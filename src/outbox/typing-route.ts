import type { HandOver, Route } from "./outbox.js";
import type { WaitingKind } from "./waiting-on-person.js";

export const WAITING_ON_PERSON = "agent-waiting-on-person";

export type TypingRecord = {
  looks(agent: string): boolean;
  hasId(agent: string, id: string): Promise<boolean | null>;
  countText?(agent: string, text: string, afterMs: number): Promise<number>;
  queuedText?(agent: string, text: string, sinceMs: number): Promise<number>;
  queued?(agent: string, id: string, sinceMs?: number): Promise<boolean>;
  restarted?(agent: string, sinceMs: number): Promise<boolean>;
  held?(agent: string, id: string, sinceMs?: number): Promise<boolean>;
  takenBack?(agent: string, id: string): Promise<boolean>;
  copies?(agent: string, id: string): Promise<number>;
};

export type TypingDeps = {
  record?: TypingRecord;
  state(agent: string): Promise<"missing" | "stopped" | "busy" | "idle">;
  hasDraft(agent: string): boolean;
  waitingOnPerson?(agent: string): Promise<WaitingKind | null>;
  type(
    agent: string,
    text: string,
    incarnation?: string,
    deliveryId?: string,
  ): Promise<boolean | "not-ready">;
  resumable?(agent: string): boolean;
  incarnation?(agent: string): string | undefined;
};

const recordChecks = (record: TypingRecord, deps: TypingDeps): Partial<Route> => ({
  looks: (agent: string) => record.looks(agent),
  ...(record.countText
    ? {
        seenText: async (agent: string, text: string, afterMs: number, nth: number) =>
          (await record.countText!(agent, text, afterMs)) >= nth + 1,
      }
    : {}),
  ...(record.queuedText
    ? {
        queuedText: async (agent: string, text: string, sinceMs: number) =>
          (await deps.state(agent)) !== "idle" && (await record.queuedText!(agent, text, sinceMs)) > 0,
      }
    : {}),
  ...(record.queued ? { queued: (agent: string, id: string, sinceMs?: number) => record.queued!(agent, id, sinceMs) } : {}),
  ...(record.held ? { held: (agent: string, id: string, sinceMs?: number) => record.held!(agent, id, sinceMs) } : {}),
  ...(record.restarted ? { restarted: (agent: string, sinceMs: number) => record.restarted!(agent, sinceMs) } : {}),
  ...(record.takenBack ? { takenBack: (agent: string, id: string) => record.takenBack!(agent, id) } : {}),
  ...(record.copies ? { copies: (agent: string, id: string) => record.copies!(agent, id) } : {}),
});

export const typingRoute = (deps: TypingDeps): Route => ({
  id: "typing",
  canConfirm: false,
  async ready(agent: string): Promise<boolean> {
    if (deps.hasDraft(agent)) return false;
    if (await deps.waitingOnPerson?.(agent)) return false;
    const state = await deps.state(agent);
    if (state === "stopped") return deps.resumable?.(agent) === false;
    return state !== "busy";
  },
  async blocked(agent: string): Promise<string | undefined> {
    return (await deps.waitingOnPerson?.(agent)) ? WAITING_ON_PERSON : undefined;
  },
  async handOver(agent: string, id: string, text: string, incarnation?: string): Promise<HandOver> {
    const state = await deps.state(agent);
    if (state === "missing") return { ok: false, reason: "agent-removed" };
    if (state === "stopped") {
      return deps.resumable?.(agent) === false
        ? { ok: false, reason: "agent-not-resumable" }
        : { ok: false, reason: "agent-stopped", later: true };
    }
    if (await deps.waitingOnPerson?.(agent)) return { ok: false, reason: WAITING_ON_PERSON, later: true };
    if (state === "busy") return { ok: false, reason: "agent-busy", later: true };
    const typed = await deps.type(agent, text, incarnation, id);
    return typed === true ? { ok: true } : { ok: false, reason: "typing-refused", later: true };
  },
  async seen(agent: string, id: string): Promise<boolean | null> {
    return deps.record?.looks(agent) ? deps.record.hasId(agent, id) : false;
  },
  ...(deps.record ? recordChecks(deps.record, deps) : {}),
});
