import type { HandOver, Route } from "./outbox.js";

export type TypingDeps = {
  state(agent: string): Promise<"missing" | "stopped" | "busy" | "idle">;
  hasDraft(agent: string): boolean;
  type(agent: string, text: string): Promise<boolean | "not-ready">;
};

export const typingRoute = (deps: TypingDeps): Route => ({
  id: "typing",
  canConfirm: false,
  async ready(agent: string): Promise<boolean> {
    if (deps.hasDraft(agent)) return false;
    const state = await deps.state(agent);
    return state !== "busy" && state !== "stopped";
  },
  async handOver(agent: string, _id: string, text: string): Promise<HandOver> {
    const state = await deps.state(agent);
    if (state === "missing") return { ok: false, reason: "agent-removed" };
    if (state === "stopped") return { ok: false, reason: "agent-stopped", later: true };
    const typed = await deps.type(agent, text);
    return typed === true ? { ok: true } : { ok: false, reason: "typing-refused" };
  },
  async seen(): Promise<boolean> {
    return false;
  },
});
