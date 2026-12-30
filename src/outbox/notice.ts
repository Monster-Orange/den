import { isCannotResumeWords } from "../shared/agents/cannot-resume.js";
import type { OutboxMsg, Sender } from "./outbox.js";

export const failureNotice = (agent: string, msg: OutboxMsg): string =>
  `[den:${msg.id} failed] to ${agent}: ${isCannotResumeWords(msg.detail) ? msg.detail : (msg.reason ?? "failed")}`;

export const noticeSender =
  (type: (agent: string, text: string) => Promise<unknown>) =>
  (agent: string, msg: OutboxMsg): void => {
    if (msg.sender.kind !== "agent") return;
    void type(msg.sender.name, failureNotice(agent, msg)).catch(() => undefined);
  };

type NoticeQueue = {
  send(agent: string, text: string, sender: Sender): string;
  tick(agent: string): Promise<void>;
};

export const noticeViaOutbox = (queue: NoticeQueue) =>
  noticeSender(async (agent, text) => {
    queue.send(agent, text, { kind: "den" });
    await queue.tick(agent);
  });
