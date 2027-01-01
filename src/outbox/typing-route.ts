import type { HandOver, Route, Lost } from "./outbox.js";
import type { WaitingKind } from "./waiting-on-person.js";

export const WAITING_ON_PERSON = "agent-waiting-on-person";

export type TypingRecord = {
  looks(agent: string): boolean;
  hasId(agent: string, id: string): Promise<boolean | null>;
  queued?(agent: string, id: string, sinceMs?: number): Promise<boolean>;
  restarted?(agent: string, sinceMs: number): Promise<boolean>;
  held?(agent: string, id: string, sinceMs?: number): Promise<boolean>;
  takenBack?(agent: string, id: string): Promise<boolean>;
  lost?(agent: string, sinceMs: number): Promise<Lost>;
  launch?(agent: string): string;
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
  ): Promise<boolean | "not-ready" | "gave-up">;
  resumable?(agent: string): boolean | Promise<boolean>;
  cannotResume?(
    agent: string,
  ): string | undefined | Promise<string | undefined>;
  incarnation?(agent: string): string | undefined;
};

const recordChecks = (record: TypingRecord): Partial<Route> => ({
  looks: (agent: string) => record.looks(agent),
  ...(record.queued ? { queued: (agent: string, id: string, sinceMs?: number) => record.queued!(agent, id, sinceMs) } : {}),
  ...(record.held ? { held: (agent: string, id: string, sinceMs?: number) => record.held!(agent, id, sinceMs) } : {}),
  ...(record.restarted ? { restarted: (agent: string, sinceMs: number) => record.restarted!(agent, sinceMs) } : {}),
  ...(record.launch ? { launch: (agent: string) => record.launch!(agent) } : {}),
  ...(record.lost ? { lost: (agent: string, sinceMs: number) => record.lost!(agent, sinceMs) } : {}),
  ...(record.takenBack ? { takenBack: (agent: string, id: string) => record.takenBack!(agent, id) } : {}),
});

const notResumable = (cannot: string | undefined): HandOver =>
  cannot
    ? { ok: false, reason: cannot, keepRoute: true }
    : { ok: false, reason: "agent-not-resumable" };

export const typingRoute = (deps: TypingDeps): Route => ({
  id: "typing",
  canConfirm: false,
  async ready(agent: string): Promise<boolean> {
    if (deps.hasDraft(agent)) return false;
    if (await deps.waitingOnPerson?.(agent)) return false;
    const state = await deps.state(agent);
    if (state === "stopped") return (await deps.resumable?.(agent)) === false;
    return state !== "busy";
  },
  async blocked(agent: string): Promise<string | undefined> {
    return (await deps.waitingOnPerson?.(agent)) ? WAITING_ON_PERSON : undefined;
  },
  async handOver(agent: string, id: string, text: string, incarnation?: string): Promise<HandOver> {
    const state = await deps.state(agent);
    if (state === "missing") return { ok: false, reason: "agent-removed" };
    if (state === "stopped") {
      return (await deps.resumable?.(agent)) === false
        ? notResumable(await deps.cannotResume?.(agent))
        : { ok: false, reason: "agent-stopped", later: true };
    }
    if (await deps.waitingOnPerson?.(agent)) return { ok: false, reason: WAITING_ON_PERSON, later: true };
    if (state === "busy") return { ok: false, reason: "agent-busy", later: true };
    const typed = await deps.type(agent, text, incarnation, id);
    if (typed === "gave-up") return { ok: false, reason: "could-not-confirm", keepRoute: true, final: true };
    return typed === true ? { ok: true } : { ok: false, reason: "typing-refused", later: true };
  },
  async seen(agent: string, id: string): Promise<boolean | null> {
    return deps.record?.looks(agent) ? deps.record.hasId(agent, id) : false;
  },
  ...(deps.record ? recordChecks(deps.record) : {}),
});
