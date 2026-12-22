import { paneReconnect, reconnectOptions } from "/pane-reconnect.js";
import { paneKeys } from "/pane-keys.js";

export function cssVar(name) {
  const v = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return v || undefined;
}

export function termTheme() {
  const bg = cssVar("--sunken");
  const fg = cssVar("--text");
  const theme = {
    background: bg,
    foreground: fg,
    cursor: cssVar("--accent") ?? fg,
    cursorAccent: bg,
    selectionBackground: cssVar("--border-strong"),
  };
  for (const k of Object.keys(theme))
    if (theme[k] === undefined) delete theme[k];
  return theme;
}

export function followTermTheme(term) {
  const apply = () => {
    term.options.theme = termTheme();
  };
  const mode = new MutationObserver(apply);
  mode.observe(document.documentElement, { attributeFilter: ["data-mode"] });
  window.addEventListener("den:appearance", apply);
  return () => {
    mode.disconnect();
    window.removeEventListener("den:appearance", apply);
  };
}

const panes = new Set();
let wired = false;

function wireWakeups() {
  if (wired) return;
  wired = true;
  const all = () => {
    for (const c of panes) c.nudge();
  };
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) all();
  });
  window.addEventListener("online", all);
  window.addEventListener("pagehide", () => {
    for (const c of panes) c.suspend();
  });
  window.addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    for (const c of panes) c.resume();
  });
}

export async function paneSettings() {
  try {
    const r = await fetch("/api/settings", { headers: { accept: "json" } });
    const b = r.ok ? await r.json() : null;
    return reconnectOptions(b?.panes_reconnect);
  } catch {
    return reconnectOptions(undefined);
  }
}

export async function refusalOf(id, words, timeoutMs = 10_000) {
  try {
    const r = await fetch(`/api/sessions/${encodeURIComponent(id)}/io`, {
      headers: { accept: "application/json" },
      credentials: "same-origin",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const refused =
      r.status >= 400 && r.status < 500 && ![408, 426, 429].includes(r.status);
    if (r.status === 401) return { refused, status: 401, why: words.signin() };
    const b = await r.json().catch(() => null);
    if (r.status === 426)
      return { refused, status: 426, why: words.refusedUnknown() };
    if (typeof b?.error === "string" && b.error)
      return { refused, status: r.status, why: b.error };
    return { refused, status: r.status, why: words.refusedStatus(r.status) };
  } catch {
    return { refused: false, why: words.notAnswering() };
  }
}

function parseText(data) {
  try {
    return { msg: JSON.parse(data) };
  } catch {
    return null;
  }
}

const endsSession = (m) =>
  m?.type === "exit" || (m?.type === "session" && !!m.exited);

export function termPane(o) {
  let pane = null;
  const keys = paneKeys({
    term: () => o.term(),
    send: (text) => {
      if (pane?.sock?.readyState !== WebSocket.OPEN) return false;
      pane.sock.send(new TextEncoder().encode(text));
      pane.sock.send(JSON.stringify({ type: "sync" }));
      return true;
    },
  });
  pane = socketPane(keys.watch(o));
  const stop = pane.stop;
  pane.stop = () => {
    keys.drop();
    stop();
  };
  pane.keep = (data) =>
    keys.keep(data, pane.sock?.readyState === WebSocket.OPEN);
  return pane;
}

function socketPane(o) {
  let sock = null;
  let stopped = false;
  let suspended = false;
  let everOpened = false;
  let opening = false;
  let timer = null;
  const settings = o.settings ?? reconnectOptions(undefined);
  const connectMs = settings.connectMs ?? 10_000;
  const rc = paneReconnect({
    connect: () => void open(),
    paint: (s) => o.paint?.(s),
    hidden: () => document.hidden,
    ...settings,
  });
  const token = () =>
    Promise.race([
      Promise.resolve(o.csrf(everOpened)).catch(() => null),
      new Promise((r) => setTimeout(() => r(null), connectMs)),
    ]);
  function dropConnecting() {
    if (sock?.readyState !== WebSocket.CONNECTING) return;
    const s = sock;
    sock = null;
    clearTimeout(timer);
    s.onclose = null;
    s.onopen = null;
    s.onmessage = null;
    try {
      s.close();
    } catch {
      /* empty */
    }
  }
  async function open() {
    if (stopped || suspended || sock || opening) return;
    opening = true;
    let tok;
    try {
      tok = await token();
    } finally {
      opening = false;
    }
    if (stopped || suspended || sock) return;
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    let s;
    try {
      s = new WebSocket(
        `${proto}//${location.host}/api/sessions/${encodeURIComponent(o.id)}/io` +
          (o.view ? `?view=${encodeURIComponent(o.view())}` : ""),
        ["den.io", `den.csrf.${tok ?? ""}`],
      );
    } catch (err) {
      rc.closed({ opened: false, why: err?.message ?? "error" });
      return;
    }
    s.binaryType = "arraybuffer";
    sock = s;
    let opened = false;
    let ended = false;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (opened || sock !== s) return;
      dropConnecting();
      if (stopped || suspended) return;
      const why = o.words.notAnswering();
      o.onClose?.({ opened: false, refused: false, why });
      rc.closed({ opened: false, why });
    }, connectMs);
    s.onopen = () => {
      if (sock !== s) {
        try {
          s.close();
        } catch {
          /* empty */
        }
        return;
      }
      opened = true;
      clearTimeout(timer);
      const again = everOpened;
      if (again) o.term()?.reset();
      everOpened = true;
      rc.opened();
      o.onOpen?.(s, again);
    };
    s.onmessage = (e) => {
      if (sock !== s) return;
      if (typeof e.data === "string") {
        const got = parseText(e.data);
        if (!got) return;
        if (endsSession(got.msg)) ended = true;
        o.onText?.(got.msg);
        return;
      }
      o.term()?.write(new Uint8Array(e.data));
    };
    s.onclose = async (e) => {
      if (sock !== s) return;
      sock = null;
      clearTimeout(timer);
      if (stopped || suspended) return;
      let why = e.reason || String(e.code);
      let refused = false;
      let status = 0;
      if (!opened) {
        ({
          why,
          refused,
          status = 0,
        } = await refusalOf(o.id, o.words, connectMs));
        if (stopped || sock) return;
      }
      o.onClose?.({ opened, refused, why });
      if (!ended) rc.closed({ opened, refused, why, status });
    };
  }
  const c = {
    connect: open,
    retry() {
      dropConnecting();
      rc.retry();
    },
    nudge() {
      if (stopped || suspended) return;
      dropConnecting();
      if (sock || rc.state.kind === "refused") return;
      rc.nudge();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      rc.stop();
      panes.delete(c);
      try {
        sock?.close(4000, "pane closed");
      } catch {
        /* empty */
      }
      sock = null;
    },
    suspend() {
      suspended = true;
      try {
        sock?.close(1000, "page closed");
      } catch {
        /* empty */
      }
    },
    resume() {
      suspended = false;
      dropConnecting();
      if (!sock) rc.nudge();
    },
    get sock() {
      return sock;
    },
    get state() {
      return rc.state;
    },
  };
  panes.add(c);
  wireWakeups();
  return c;
}
