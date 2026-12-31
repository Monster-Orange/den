import * as net from "node:net";
import type { HandOver, Route, Lost } from "./outbox.js";
import type { SessionSocket } from "./session-files.js";

export type SocketDeps = {
  locate(agent: string): SessionSocket | null;
  hasId(agent: string, id: string): Promise<boolean | null>;
  copies?(agent: string, id: string): Promise<number>;
  countText?(agent: string, text: string, afterMs: number): Promise<number>;
  queued?(agent: string, id: string, sinceMs?: number): Promise<boolean>;
  queuedText?(agent: string, text: string, sinceMs: number): Promise<number>;
  held?(agent: string, id: string, sinceMs?: number): Promise<boolean>;
  takenBack?(agent: string, id: string): Promise<boolean>;
  lost?(agent: string, sinceMs: number): Promise<Lost>;
  launch?(agent: string): string;
  running(agent: string): Promise<boolean>;
  idle?(agent: string): Promise<boolean>;
  settleMs?: number;
  timeoutMs?: number;
};

const writeLines = (sock: string, lines: string[], settleMs: number, timeoutMs: number): Promise<boolean> =>
  new Promise((resolve) => {
    const c = net.createConnection(sock);
    const done = (ok: boolean): void => {
      c.destroy();
      resolve(ok);
    };
    c.setTimeout(timeoutMs, () => done(false));
    c.on("error", () => done(false));
    c.on("connect", () => {
      c.write(`${lines.join("\n")}\n`, (err) => {
        if (err) return done(false);
        setTimeout(() => done(true), settleMs);
      });
    });
  });

export const socketRoute = (deps: SocketDeps): Route => ({
  id: "socket",
  canConfirm: true,
  together: true,
  async available(agent: string): Promise<boolean> {
    return deps.locate(agent) !== null && (await deps.running(agent));
  },
  async restarted(agent: string, sinceMs: number): Promise<boolean> {
    return (deps.locate(agent)?.startedAt ?? 0) > sinceMs;
  },
  async ready(): Promise<boolean> {
    return true;
  },
  async handOver(agent: string, _id: string, text: string): Promise<HandOver> {
    const session = deps.locate(agent);
    if (!session) return { ok: false, reason: "socket-unreachable" };
    const lines = [
      JSON.stringify({ type: "auth", key: session.key }),
      JSON.stringify({ type: "user", message: { role: "user", content: text } }),
    ];
    const ok = await writeLines(session.path, lines, deps.settleMs ?? 300, deps.timeoutMs ?? 3000);
    return ok ? { ok: true } : { ok: false, reason: "socket-unreachable" };
  },
  async seen(agent: string, id: string): Promise<boolean | null> {
    return deps.hasId(agent, id);
  },
  ...(deps.countText
    ? {
        seenText: async (agent: string, text: string, afterMs: number, nth: number) =>
          (await deps.countText!(agent, text, afterMs)) >= nth + 1,
      }
    : {}),
  ...(deps.queuedText
    ? {
        queuedText: async (agent: string, text: string, sinceMs: number) =>
          !(await deps.idle?.(agent)) && (await deps.queuedText!(agent, text, sinceMs)) > 0,
      }
    : {}),
  ...(deps.launch ? { launch: (agent: string) => deps.launch!(agent) } : {}),
  ...(deps.lost ? { lost: (agent: string, sinceMs: number) => deps.lost!(agent, sinceMs) } : {}),
  ...(deps.takenBack ? { takenBack: (agent: string, id: string) => deps.takenBack!(agent, id) } : {}),
  ...(deps.held ? { held: (agent: string, id: string, sinceMs?: number) => deps.held!(agent, id, sinceMs) } : {}),
  ...(deps.queued ? { queued: (agent: string, id: string, sinceMs?: number) => deps.queued!(agent, id, sinceMs) } : {}),
  ...(deps.copies ? { copies: (agent: string, id: string) => deps.copies!(agent, id) } : {}),
});
