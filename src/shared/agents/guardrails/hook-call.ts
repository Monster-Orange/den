
export const HOOK_CALL_LIMITS = {
  timeout_seconds: { min: 1, max: 600, default: 20 },
  retries: { min: 0, max: 10, default: 2 },
  backoff_seconds: { min: 0, max: 60, default: 1 },
} as const;

export interface HookCall {
  timeoutMs: number;
  retries: number;
  backoffMs: number;
}

export const HOOK_CALL_DEFAULT: HookCall = {
  timeoutMs: HOOK_CALL_LIMITS.timeout_seconds.default * 1000,
  retries: HOOK_CALL_LIMITS.retries.default,
  backoffMs: HOOK_CALL_LIMITS.backoff_seconds.default * 1000,
};

type Limit = { min: number; max: number; default: number };
const within = (v: unknown, l: Limit, int = false): v is number =>
  typeof v === "number" &&
  Number.isFinite(v) &&
  v >= l.min &&
  v <= l.max &&
  (!int || Number.isInteger(v));

export function hookCallSettings(
  read: () => { agent_hooks?: unknown },
): HookCall {
  let b: Record<string, unknown> = {};
  try {
    const v = read().agent_hooks;
    if (v && typeof v === "object" && !Array.isArray(v))
      b = v as Record<string, unknown>;
  } catch {
    /* empty */
  }
  const L = HOOK_CALL_LIMITS;
  return {
    timeoutMs: within(b.timeout_seconds, L.timeout_seconds)
      ? Math.round(b.timeout_seconds * 1000)
      : HOOK_CALL_DEFAULT.timeoutMs,
    retries: within(b.retries, L.retries, true)
      ? b.retries
      : HOOK_CALL_DEFAULT.retries,
    backoffMs: within(b.backoff_seconds, L.backoff_seconds)
      ? Math.round(b.backoff_seconds * 1000)
      : HOOK_CALL_DEFAULT.backoffMs,
  };
}

const FLAGS = {
  timeoutMs: "--call-timeout-ms",
  retries: "--call-retries",
  backoffMs: "--call-backoff-ms",
} as const;

export function hookCallFlags(c: HookCall): string[] {
  return (Object.keys(FLAGS) as (keyof HookCall)[]).flatMap((k) => [
    FLAGS[k],
    String(c[k]),
  ]);
}

export function hookCallOf(argv: readonly string[]): HookCall {
  const num = (k: keyof HookCall, l: Limit, scale: number, int: boolean) => {
    const i = argv.indexOf(FLAGS[k]);
    const v = i >= 0 ? Number(argv[i + 1]) : NaN;
    return within(v / scale, l, int) ? v : HOOK_CALL_DEFAULT[k];
  };
  const L = HOOK_CALL_LIMITS;
  return {
    timeoutMs: num("timeoutMs", L.timeout_seconds, 1000, false),
    retries: num("retries", L.retries, 1, true),
    backoffMs: num("backoffMs", L.backoff_seconds, 1000, false),
  };
}

export function hookCallBudgetSeconds(c: HookCall): number {
  let ms = c.timeoutMs * (c.retries + 1);
  for (let i = 0; i < c.retries; i++) ms += c.backoffMs * 2 ** i;
  return Math.ceil(ms / 1000) + 5;
}

const RETRY = (s: number) =>
  s === 403 || s === 408 || s === 425 || s === 429 || s >= 500;

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export async function callDen(
  url: string,
  init: RequestInit,
  c: HookCall,
  d: {
    fetch?: FetchFn;
    sleep?: (ms: number) => Promise<void>;
    onMiss?: (reason: string) => void;
  } = {},
): Promise<Response | null> {
  const f = d.fetch ?? fetch;
  const sleep =
    d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let last = "no answer";
  for (let i = 0; i <= c.retries; i++) {
    if (i > 0) await sleep(c.backoffMs * 2 ** (i - 1));
    try {
      const r = await f(url, {
        ...init,
        signal: AbortSignal.timeout(c.timeoutMs),
      });
      if (r.ok || !RETRY(r.status)) return r;
      last = `refused (HTTP ${r.status})`;
    } catch {
      last = "no answer";
    }
  }
  d.onMiss?.(last);
  return null;
}
