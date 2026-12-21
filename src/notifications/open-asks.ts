import { NotificationStore, isOpenAsk } from "./notifications.js";

export function openAsksNote(stateDir: string, id: string): string {
  const asks = new NotificationStore(stateDir)
    .list()
    .filter((n) => n.subject === `agent:${id}` && isOpenAsk(n));
  if (!asks.length) return "";
  return [
    "",
    "",
    "Your person has not answered these questions of yours yet. Each stays in their bell until it is answered or you withdraw it (ask_withdraw, by id). Don't ask it again: an answer that comes as a later input may be about one of these:",
    ...asks.map((n) => `- ${n.id}: ${n.msg?.vars.text ?? n.text}`),
  ].join("\n");
}
