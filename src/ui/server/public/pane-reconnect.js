export const PANE_RECONNECT_DEFAULTS = Object.freeze({
  seconds: 1,
  max_seconds: 30,
  max_failures: 10,
  window_seconds: 300,
  connect_timeout_seconds: 10,
});

export function reconnectOptions(s) {
  const d = PANE_RECONNECT_DEFAULTS;
  const n = (v, dv, min) =>
    typeof v === "number" && Number.isFinite(v) && v >= min ? v : dv;
  const seconds = n(s?.seconds, d.seconds, 0.1);
  return {
    baseMs: seconds * 1000,
    maxMs: Math.max(seconds, n(s?.max_seconds, d.max_seconds, 0.1)) * 1000,
    maxFailures: Math.round(n(s?.max_failures, d.max_failures, 1)),
    windowMs: n(s?.window_seconds, d.window_seconds, 1) * 1000,
    connectMs:
      n(s?.connect_timeout_seconds, d.connect_timeout_seconds, 1) * 1000,
  };
}

export function paneReconnect({
  connect,
  paint = () => {},
  hidden = () => false,
  now = () => Date.now(),
  setTimer = (f, ms) => setTimeout(f, ms),
  clearTimer = (h) => clearTimeout(h),
  baseMs = 1000,
  maxMs = 30_000,
  maxFailures = 10,
  windowMs = 300_000,
  quietMs = 1000,
}) {
  const s = {
    failures: [],
    streak: 0,
    hiddenCloses: 0,
    kind: "live",
    why: "",
    status: 0,
    timer: null,
    quietTimer: null,
    stopped: false,
  };
  const recent = () => {
    const t = now();
    s.failures = s.failures.filter((at) => t - at < windowMs);
    return s.failures.length;
  };
  const show = (kind) => {
    s.kind = kind;
    paint({
      kind,
      tries: recent(),
      why: s.why,
      ...(s.status ? { status: s.status } : {}),
    });
  };
  const cancel = () => {
    if (s.timer) clearTimer(s.timer);
    if (s.quietTimer) clearTimer(s.quietTimer);
    s.timer = s.quietTimer = null;
  };
  const tryNow = () => {
    cancel();
    if (s.stopped) return;
    if (s.kind !== "retrying") s.kind = "quiet";
    s.quietTimer = setTimer(() => {
      s.quietTimer = null;
      if (s.kind === "quiet") show("retrying");
    }, quietMs);
    connect();
  };
  const later = (ms) => {
    cancel();
    if (s.kind !== "retrying") show("retrying");
    s.timer = setTimer(() => {
      s.timer = null;
      tryNow();
    }, ms);
  };
  return {
    get state() {
      return {
        kind: s.kind,
        tries: recent(),
        streak: s.streak,
        why: s.why,
        status: s.status,
        hiddenCloses: s.hiddenCloses,
      };
    },
    opened() {
      cancel();
      s.failures = [];
      s.streak = 0;
      s.why = "";
      s.status = 0;
      show("live");
    },
    closed({ opened = false, refused = false, why = "", status = 0 } = {}) {
      if (s.stopped) return;
      cancel();
      s.why = why || s.why;
      s.status = status;
      if (refused) return show("refused");
      if (hidden()) {
        s.hiddenCloses++;
        s.kind = "quiet";
        return;
      }
      if (opened) {
        s.streak = 0;
        return later(baseMs);
      }
      s.failures.push(now());
      s.streak++;
      if (recent() >= maxFailures) return show("tripped");
      later(Math.min(maxMs, baseMs * 2 ** s.streak));
    },
    nudge() {
      if (s.stopped || s.kind === "live" || s.kind === "refused") return;
      tryNow();
    },
    retry() {
      s.failures = [];
      s.streak = 0;
      tryNow();
    },
    stop() {
      s.stopped = true;
      cancel();
    },
  };
}

export const RETRY_GAP_MS = 150;

export function retryGivenUp(
  panes,
  retryTerm,
  setTimer = (f, ms) => setTimeout(f, ms),
) {
  let at = 0;
  for (const p of panes) {
    const again =
      p.termLoad === "failed"
        ? () => void retryTerm(p, { focus: false })
        : p.recon?.kind === "tripped" && p.conn
          ? () => p.conn.retry()
          : null;
    if (!again) continue;
    setTimer(again, at);
    at += RETRY_GAP_MS;
  }
}
