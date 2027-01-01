export const PROMPT_FALLBACK_MS = 2 * 60_000;
const PROMPT_MISS_GAP_MS = 60_000;
const missed = new Map<string, { since: number; last: number }>();
const fallbackOn = new Set<string>();
const busyWhy = new Map<string, string>();
const WORDS_QUIET_MS = 10 * 60_000;
const wordsSince = new Map<string, number>();

export function noteBoxWords(
  id: string,
  found: string | boolean | null,
): boolean {
  const words = !!found;
  if (!words) wordsSince.delete(id);
  else if (!wordsSince.has(id)) wordsSince.set(id, Date.now());
  return words;
}

export function bellHeldForWords(id: string, now: number): boolean {
  const since = wordsSince.get(id);
  return since !== undefined && now - since < WORDS_QUIET_MS;
}

export const promptFallback = (id: string): boolean => fallbackOn.has(id);

export const busyReasonOf = (id: string): string | null =>
  busyWhy.get(id) ?? null;

export function promptMissedLong(id: string): boolean {
  const now = Date.now();
  const m = missed.get(id);
  const since = m && now - m.last <= PROMPT_MISS_GAP_MS ? m.since : now;
  missed.set(id, { since, last: now });
  return now - since >= PROMPT_FALLBACK_MS;
}

export function busy(id: string, why: string): "busy" {
  fallbackOn.delete(id);
  if (why !== "not_at_prompt") wordsSince.delete(id);
  busyWhy.set(id, why);
  return "busy";
}

export function fallBackToIdle(id: string): "idle" {
  fallbackOn.add(id);
  busyWhy.delete(id);
  return "idle";
}

export function idle(id: string): "idle" {
  wordsSince.delete(id);
  missed.delete(id);
  fallbackOn.delete(id);
  busyWhy.delete(id);
  return "idle";
}
