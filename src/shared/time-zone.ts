import { readUserConfig, type UserConfig } from "./den-config.js";

export function isTimeZone(v: unknown): v is string {
  if (typeof v !== "string" || !v || v.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: v });
    return true;
  } catch {
    return false;
  }
}

export function timeZonePref(stored: unknown): string | null {
  return isTimeZone(stored) ? stored : null;
}

export function personTimeZone(
  read: () => Pick<UserConfig, "time_zone"> = readUserConfig,
): string | undefined {
  try {
    return timeZonePref(read().time_zone) ?? undefined;
  } catch {
    return undefined;
  }
}
