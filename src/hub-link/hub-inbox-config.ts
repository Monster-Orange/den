export interface InboxConfig {
  inboxWatch: boolean;
  inboxPollSeconds: number;
  inboxPollSet: boolean;
  inboxBackoffMaxSeconds: number;
  inboxReadsPerSecond: number;
}

export function readInboxConfig(
  h: {
    inbox_watch?: unknown;
    inbox_poll_seconds?: unknown;
    inbox_backoff_max_seconds?: unknown;
    inbox_reads_per_second?: unknown;
  },
  secs: (v: unknown, key: string, dflt: number) => number,
): InboxConfig {
  const iw = h.inbox_watch;
  if (iw !== undefined && iw !== null && typeof iw !== "boolean")
    throw new Error("hub.inbox_watch must be true or false");
  const poll = secs(h.inbox_poll_seconds, "inbox_poll_seconds", 30);
  const backoff = secs(
    h.inbox_backoff_max_seconds,
    "inbox_backoff_max_seconds",
    600,
  );
  const rps = h.inbox_reads_per_second;
  if (
    rps !== undefined &&
    rps !== null &&
    !(typeof rps === "number" && Number.isFinite(rps) && rps > 0)
  )
    throw new Error("hub.inbox_reads_per_second must be a number above 0");
  return {
    inboxWatch: iw !== false,
    inboxPollSeconds: poll,
    inboxPollSet:
      h.inbox_poll_seconds !== undefined && h.inbox_poll_seconds !== null,
    inboxBackoffMaxSeconds: backoff,
    inboxReadsPerSecond: typeof rps === "number" ? rps : 2,
  };
}
