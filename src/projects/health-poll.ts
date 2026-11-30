import { readUserConfig, type UserConfig } from "../shared/den-config.js";

export const HEALTH_CACHE_TTL_MS = 8_000;

export const HEALTH_POLL = {
  visible: { default: 5, min: 2, max: 300 },
  hidden: { default: 60, min: 10, max: 3600 },
} as const;

function inRange(
  v: unknown,
  r: { default: number; min: number; max: number },
): number {
  return typeof v === "number" &&
    Number.isInteger(v) &&
    v >= r.min &&
    v <= r.max
    ? v
    : r.default;
}

export function healthPollSeconds(read: () => UserConfig = readUserConfig): {
  visible: number;
  hidden: number;
} {
  let hp: { visible_seconds?: unknown; hidden_seconds?: unknown } | undefined;
  try {
    hp = read().health_poll;
  } catch {
    hp = undefined;
  }
  return {
    visible: inRange(hp?.visible_seconds, HEALTH_POLL.visible),
    hidden: inRange(hp?.hidden_seconds, HEALTH_POLL.hidden),
  };
}

export function healthCacheTtlMs(
  hidden: boolean,
  read: () => UserConfig = readUserConfig,
): number {
  return hidden ? healthPollSeconds(read).hidden * 1000 : HEALTH_CACHE_TTL_MS;
}
