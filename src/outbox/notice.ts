import type { OutboxMsg } from "./outbox.js";

export const failureNotice = (agent: string, msg: OutboxMsg): string =>
  `[den:${msg.id} failed] to ${agent}: ${msg.reason ?? "failed"}`;

export const noticeSender =
  (type: (agent: string, text: string) => Promise<unknown>) =>
  (agent: string, msg: OutboxMsg): void => {
    if (msg.sender.kind !== "agent") return;
    void type(msg.sender.name, failureNotice(agent, msg)).catch(() => undefined);
  };
