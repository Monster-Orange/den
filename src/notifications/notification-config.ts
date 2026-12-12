export interface NotificationConfig {
  asksPerHour: number;
  hubPollSeconds: number;
  dialogMinutes: number;
}

export function readNotificationConfig(
  den: unknown,
  user: unknown,
): NotificationConfig {
  type N = {
    asks_per_hour?: unknown;
    hub_poll_seconds?: unknown;
    dialog_minutes?: unknown;
  };
  const pick = (c: unknown) =>
    ((c as { notifications?: N } | null)?.notifications ?? {}) as N;
  const ask = pick(user).asks_per_hour ?? pick(den).asks_per_hour;
  const poll = pick(user).hub_poll_seconds ?? pick(den).hub_poll_seconds;
  let asksPerHour = 30;
  if (ask !== undefined && ask !== null) {
    if (!(typeof ask === "number" && Number.isInteger(ask) && ask >= 1))
      throw new Error(
        "notifications.asks_per_hour must be a whole number, at least 1",
      );
    asksPerHour = ask;
  }
  let hubPollSeconds = 60;
  if (poll !== undefined && poll !== null) {
    if (
      !(
        typeof poll === "number" &&
        Number.isInteger(poll) &&
        (poll === 0 || (poll >= 10 && poll <= 3600))
      )
    )
      throw new Error(
        "notifications.hub_poll_seconds must be 0 (never) or a whole number from 10 to 3600",
      );
    hubPollSeconds = poll;
  }
  const wait = pick(user).dialog_minutes ?? pick(den).dialog_minutes;
  let dialogMinutes = 5;
  if (wait !== undefined && wait !== null) {
    if (
      !(
        typeof wait === "number" &&
        Number.isInteger(wait) &&
        wait >= 1 &&
        wait <= 1440
      )
    )
      throw new Error(
        "notifications.dialog_minutes must be a whole number from 1 to 1440",
      );
    dialogMinutes = wait;
  }
  return { asksPerHour, hubPollSeconds, dialogMinutes };
}
