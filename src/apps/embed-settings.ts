import type { UserConfig } from "../shared/den-config.js";

export const EMBED_DEFAULTS = {
  url_max_chars: 8192,
  origins: [] as string[],
  key_minutes: 15,
  context_max_kb: 256,
  app_key_audit_window_seconds: 60,
  feed_max_streams: 50,
  feed_event_max_kb: 32,
  feed_events_per_minute: 600,
  feed_keep_events: 1000,
  feed_read_max_kb: 256,
  feed_list_timeout_seconds: 30,
  feed_list_max_mb: 8,
  paste_max_kb: 256,
};

type NumKey =
  | "url_max_chars"
  | "key_minutes"
  | "context_max_kb"
  | "app_key_audit_window_seconds"
  | "feed_max_streams"
  | "feed_event_max_kb"
  | "feed_events_per_minute"
  | "feed_keep_events"
  | "feed_read_max_kb"
  | "feed_list_timeout_seconds"
  | "feed_list_max_mb"
  | "paste_max_kb";

const LIMITS: Record<NumKey, [number, number]> = {
  url_max_chars: [64, 1_000_000],
  key_minutes: [1, 1440],
  context_max_kb: [1, 10_240],
  app_key_audit_window_seconds: [1, 86_400],
  feed_max_streams: [1, 10_000],
  feed_event_max_kb: [1, 10_240],
  feed_events_per_minute: [1, 1_000_000],
  feed_keep_events: [1, 1_000_000],
  feed_read_max_kb: [1, 102_400],
  feed_list_timeout_seconds: [1, 3600],
  feed_list_max_mb: [1, 1024],
  paste_max_kb: [1, 102_400],
};

export const MAX_ORIGINS = 100;

export interface EmbedSettings {
  url_max_chars: number;
  origins: string[];
  key_minutes: number;
  context_max_kb: number;
  app_key_audit_window_seconds: number;
  feed_max_streams: number;
  feed_event_max_kb: number;
  feed_events_per_minute: number;
  feed_keep_events: number;
  feed_read_max_kb: number;
  feed_list_timeout_seconds: number;
  feed_list_max_mb: number;
  paste_max_kb: number;
}

export function checkOrigin(
  v: unknown,
): { ok: true; origin: string } | { ok: false; error: string } {
  const bad = (why: string) => ({
    ok: false as const,
    error: `${JSON.stringify(v)} is not an origin: ${why}. Write it as scheme://host[:port], like https://app.example.com.`,
  });
  if (typeof v !== "string" || !v) return bad("it must be text");
  if (v.includes("*")) return bad("no wildcards");
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return bad("it doesn't parse");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:")
    return bad("only http and https");
  if (u.username || u.password) return bad("no login details in it");
  if (u.origin !== v) return bad(`it would be read as ${u.origin}`);
  return { ok: true, origin: u.origin };
}

export function originListed(
  origin: unknown,
  list: readonly string[],
): boolean {
  return typeof origin === "string" && origin !== "" && list.includes(origin);
}

function originsOf(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const o of v) {
    const c = checkOrigin(o);
    if (c.ok && !out.includes(c.origin)) out.push(c.origin);
  }
  return out.slice(0, MAX_ORIGINS);
}

export const EMBED_PAGE = /^\/embed\/p\/[^/]+\/agents\/[^/]+\/?$/;

export function frameHeaders(
  pathname: string,
  origins: () => readonly string[],
): Record<string, string> {
  if (!EMBED_PAGE.test(pathname))
    return {
      "Content-Security-Policy": "frame-ancestors 'self'",
      "X-Frame-Options": "SAMEORIGIN",
      "Referrer-Policy": "no-referrer",
    };
  const list = originsOf([...origins()]);
  return {
    "Content-Security-Policy": `frame-ancestors ${list.length ? list.join(" ") : "'none'"}`,
    "Referrer-Policy": "no-referrer",
  };
}

function num(v: unknown, key: NumKey): number {
  const [lo, hi] = LIMITS[key];
  return typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi
    ? v
    : EMBED_DEFAULTS[key];
}

export function embedSettings(user: UserConfig): EmbedSettings {
  const e = (user.embed ?? {}) as Record<string, unknown>;
  return {
    url_max_chars: num(e.url_max_chars, "url_max_chars"),
    origins: originsOf(e.origins),
    key_minutes: num(e.key_minutes, "key_minutes"),
    context_max_kb: num(e.context_max_kb, "context_max_kb"),
    app_key_audit_window_seconds: num(
      e.app_key_audit_window_seconds,
      "app_key_audit_window_seconds",
    ),
    feed_max_streams: num(e.feed_max_streams, "feed_max_streams"),
    feed_event_max_kb: num(e.feed_event_max_kb, "feed_event_max_kb"),
    feed_events_per_minute: num(
      e.feed_events_per_minute,
      "feed_events_per_minute",
    ),
    feed_keep_events: num(e.feed_keep_events, "feed_keep_events"),
    feed_read_max_kb: num(e.feed_read_max_kb, "feed_read_max_kb"),
    feed_list_timeout_seconds: num(
      e.feed_list_timeout_seconds,
      "feed_list_timeout_seconds",
    ),
    feed_list_max_mb: num(e.feed_list_max_mb, "feed_list_max_mb"),
    paste_max_kb: num(e.paste_max_kb, "paste_max_kb"),
  };
}

export function patchEmbed(
  user: UserConfig,
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  if (v === null) {
    delete user.embed;
    return { ok: true };
  }
  if (!v || typeof v !== "object" || Array.isArray(v))
    return { ok: false, error: "embed must be an object, or null" };
  const next = { ...((user.embed ?? {}) as Record<string, unknown>) };
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (k === "origins") {
      if (val === null) {
        delete next.origins;
        continue;
      }
      if (!Array.isArray(val))
        return { ok: false, error: "embed.origins must be a list, or null" };
      if (val.length > MAX_ORIGINS)
        return {
          ok: false,
          error: `embed.origins holds at most ${MAX_ORIGINS} origins`,
        };
      const list: string[] = [];
      for (const o of val) {
        const c = checkOrigin(o);
        if (!c.ok) return { ok: false, error: c.error };
        if (!list.includes(c.origin)) list.push(c.origin);
      }
      if (list.length) next.origins = list;
      else delete next.origins;
      continue;
    }
    if (!(k in LIMITS))
      return { ok: false, error: `embed has no setting "${k}"` };
    const key = k as NumKey;
    if (val === null) {
      delete next[key];
      continue;
    }
    const [lo, hi] = LIMITS[key];
    if (
      typeof val !== "number" ||
      !Number.isInteger(val) ||
      val < lo ||
      val > hi
    )
      return {
        ok: false,
        error: `embed.${key} must be a whole number from ${lo} to ${hi}, or null`,
      };
    next[key] = val;
  }
  if (Object.keys(next).length) user.embed = next;
  else delete user.embed;
  return { ok: true };
}

export function contextUrlProblem(
  v: string,
  max: number,
): { reason: "context_scheme" | "context_long"; max: number } | null {
  if (v.length > max) return { reason: "context_long", max };
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return { reason: "context_scheme", max };
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || !u.host)
    return { reason: "context_scheme", max };
  return null;
}
