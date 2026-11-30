import { agentPagePath } from "../shared/agent-links.js";
import type { UserConfig } from "../shared/den-config.js";
import type { UiLanguage } from "../shared/ui-language.js";

export type AlertWhy = "permission" | "asked" | "allow" | "finished";

export const ALERT_KINDS: Readonly<
  Record<
    AlertWhy,
    { alert: true | "opt-in"; sound: "needs" | "finished"; count: boolean }
  >
> = {
  permission: { alert: true, sound: "needs", count: true },
  asked: { alert: true, sound: "needs", count: true },
  allow: { alert: true, sound: "needs", count: true },
  finished: { alert: "opt-in", sound: "finished", count: false },
};

export const ALERT_WORDS: Readonly<
  Record<UiLanguage, Readonly<Record<AlertWhy, string>>>
> = {
  en: {
    permission: "{name} needs your permission",
    asked: "{name} asked you",
    allow: "{name} needs your Allow",
    finished: "{name} finished",
  },
  es: {
    permission: "{name} necesita tu permiso",
    asked: "{name} te preguntó",
    allow: "{name} necesita tu Permitir",
    finished: "{name} terminó",
  },
  ja: {
    permission: "{name} があなたの許可を待っています",
    asked: "{name} から質問があります",
    allow: "{name} が「許可」を待っています",
    finished: "{name} が終わりました",
  },
};

export const ALERT_TEST_WORDS: Readonly<Record<UiLanguage, string>> = {
  en: "Test alert: this device gets alerts when an agent needs you.",
  es: "Aviso de prueba: este dispositivo recibe avisos cuando un agente te necesita.",
  ja: "テスト通知: エージェントがあなたを必要とするとき、このデバイスに通知が届きます。",
};

export function alertName(name: string): string {
  const s = String(name ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (s || "An agent").slice(0, 64);
}

export function alertBody(
  lang: UiLanguage,
  why: AlertWhy,
  name: string,
): string {
  const words = (ALERT_WORDS[lang] ?? ALERT_WORDS.en)[why];
  return words.replace("{name}", alertName(name));
}

export function agentLink(workspace: string, agent: string): string {
  return agentPagePath(workspace, agent);
}

export interface AlertPrefs {
  desktop: boolean;
  phone: boolean;
  quiet: { from: string; to: string } | null;
  pushTimeoutSeconds: number;
  pushTtlSeconds: number;
  finished: boolean;
  sound: boolean;
  tabCount: boolean;
  tabFirstSeconds: number;
  maxStreams: number;
}

export const ALERT_DEFAULTS: AlertPrefs = {
  desktop: true,
  phone: true,
  quiet: null,
  pushTimeoutSeconds: 30,
  pushTtlSeconds: 86_400,
  finished: false,
  sound: false,
  tabCount: true,
  tabFirstSeconds: 3,
  maxStreams: 20,
};

const SWITCHES = {
  desktop: "desktop",
  phone: "phone",
  finished: "finished",
  sound: "sound",
  tab_count: "tabCount",
} as const;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function alertPrefs(user: unknown): AlertPrefs {
  const a = ((user as { alerts?: Record<string, unknown> } | null)?.alerts ??
    {}) as Record<string, unknown>;
  const q = a.quiet as { from?: unknown; to?: unknown } | undefined;
  const t = a.push_timeout_seconds;
  const ttl = a.push_ttl_seconds;
  const on = (k: keyof typeof SWITCHES): boolean =>
    typeof a[k] === "boolean"
      ? (a[k] as boolean)
      : (ALERT_DEFAULTS[SWITCHES[k]] as boolean);
  return {
    desktop: on("desktop"),
    phone: on("phone"),
    finished: on("finished"),
    sound: on("sound"),
    tabCount: on("tab_count"),
    quiet:
      q &&
      typeof q.from === "string" &&
      typeof q.to === "string" &&
      HHMM.test(q.from) &&
      HHMM.test(q.to) &&
      q.from !== q.to
        ? { from: q.from, to: q.to }
        : null,
    pushTimeoutSeconds:
      typeof t === "number" && Number.isFinite(t) && t >= 1 && t <= 3600
        ? t
        : ALERT_DEFAULTS.pushTimeoutSeconds,
    pushTtlSeconds:
      typeof ttl === "number" &&
      Number.isInteger(ttl) &&
      ttl >= 0 &&
      ttl <= 2_419_200
        ? ttl
        : ALERT_DEFAULTS.pushTtlSeconds,
    tabFirstSeconds: within(
      a.tab_first_seconds,
      "tab_first_seconds",
      ALERT_DEFAULTS.tabFirstSeconds,
    ),
    maxStreams: within(a.max_streams, "max_streams", ALERT_DEFAULTS.maxStreams),
  };
}

const PUSH_LIMITS = {
  push_timeout_seconds: { min: 1, max: 3600 },
  push_ttl_seconds: { min: 0, max: 2_419_200 },
  tab_first_seconds: { min: 1, max: 10 },
  max_streams: { min: 1, max: 200 },
} as const;

function within(
  v: unknown,
  k: keyof typeof PUSH_LIMITS,
  fallback: number,
): number {
  const { min, max } = PUSH_LIMITS[k];
  return Number.isInteger(v) && (v as number) >= min && (v as number) <= max
    ? (v as number)
    : fallback;
}

export function alertSettings(user: UserConfig): Record<string, unknown> {
  const p = alertPrefs(user);
  const q = ((user as { alerts?: { quiet?: Record<string, unknown> } }).alerts
    ?.quiet ?? {}) as Record<string, unknown>;
  const side = (v: unknown) => (typeof v === "string" && HHMM.test(v) ? v : "");
  return {
    desktop: p.desktop,
    phone: p.phone,
    quiet_from: side(q.from),
    quiet_to: side(q.to),
    push_timeout_seconds: p.pushTimeoutSeconds,
    push_ttl_seconds: p.pushTtlSeconds,
    finished: p.finished,
    sound: p.sound,
    tab_count: p.tabCount,
    tab_first_seconds: p.tabFirstSeconds,
    max_streams: p.maxStreams,
  };
}

export function patchAlerts(
  user: UserConfig,
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  if (!v || typeof v !== "object" || Array.isArray(v))
    return { ok: false, error: "alerts must be an object" };
  const body = v as Record<string, unknown>;
  const u = user as { alerts?: Record<string, unknown> };
  const a: Record<string, unknown> = { ...(u.alerts ?? {}) };
  for (const [k, x] of Object.entries(body)) {
    if (Object.hasOwn(SWITCHES, k)) {
      if (x === null) delete a[k];
      else if (typeof x === "boolean") a[k] = x;
      else return { ok: false, error: `alerts.${k} must be true or false` };
    } else if (k === "quiet_from" || k === "quiet_to") {
      const side = k === "quiet_from" ? "from" : "to";
      const q = { ...((a.quiet as Record<string, unknown>) ?? {}) };
      if (x === null || x === "") delete q[side];
      else if (typeof x === "string" && HHMM.test(x)) q[side] = x;
      else return { ok: false, error: `alerts.${k} must be HH:MM, or empty` };
      if (Object.keys(q).length) a.quiet = q;
      else delete a.quiet;
    } else if (Object.hasOwn(PUSH_LIMITS, k)) {
      const { min, max } = PUSH_LIMITS[k as keyof typeof PUSH_LIMITS];
      if (x === null) delete a[k];
      else if (
        Number.isInteger(x) &&
        (x as number) >= min &&
        (x as number) <= max
      )
        a[k] = x;
      else
        return {
          ok: false,
          error: `alerts.${k} must be a whole number from ${min} to ${max}`,
        };
    } else return { ok: false, error: `alerts has no ${k}` };
  }
  if (Object.keys(a).length) u.alerts = a;
  else delete u.alerts;
  return { ok: true };
}

function clockOf(at: Date, zone: string | null): string {
  try {
    const f = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      ...(zone ? { timeZone: zone } : {}),
    });
    return f.format(at);
  } catch {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${p(at.getHours())}:${p(at.getMinutes())}`;
  }
}

export function inQuietHours(
  prefs: Pick<AlertPrefs, "quiet">,
  at: Date,
  zone: string | null = null,
): boolean {
  const q = prefs.quiet;
  if (!q) return false;
  const now = clockOf(at, zone);
  return q.from < q.to
    ? now >= q.from && now < q.to
    : now >= q.from || now < q.to;
}
