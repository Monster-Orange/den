export interface InboxSource {
  answer(agent: string): unknown;
  outdate(agent: string): void;
  outdateAll(): void;
}

let source: InboxSource | null = null;

export function setInboxSource(s: InboxSource | null): void {
  source = s;
}

export const inboxAnswer = (agent: string): unknown =>
  source?.answer(agent) ?? null;

export const inboxOutdate = (agent: string): void => source?.outdate(agent);

export const inboxOutdateAll = (): void => source?.outdateAll();
