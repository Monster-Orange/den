
import {
  cssVar,
  followTermTheme,
  paneSettings,
  termPane,
  termTheme,
} from "/term-pane.js";
import { imeOnce } from "/term-input.js";
import { neverStarted } from "/agent-this-den.js";
import { touchScroll } from "/term-touch.js";
import { dialogHtml, mountDialog } from "/page-kit/ui/dialog-den.js";

const t = (key, vars) => globalThis.window?.denShell?.t?.(key, vars) ?? key;
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const CLI = "__DEN_CLI__";

const RUNNING = new Set(["running", "stopping"]);

export function serverAgentView(s, o = {}) {
  const running = RUNNING.has(s.state) && !!s.sessionId;
  const hasRuntime = !!s.runtime;
  const sub = s.fresh ? t("sa.sub.fresh") : t("sa.sub");
  const readsOnly = `<p class="note sa-reads" data-note="reads-only">${esc(t("sa.readsOnly"))}</p>`;
  const trust =
    s.prompt?.kind === "trust"
      ? `<div class="note sa-trust" data-note="trust"><p>${esc(t("sa.trust", { folder: s.prompt.folder }))}</p>` +
        (o.trustLater
          ? `<p data-note="trust-wait">${esc(t("sa.trust.wait"))}</p>`
          : "") +
        `<button type="button" class="den-btn primary" data-act="trust-yes">${esc(t("sa.trust.yes"))}</button>` +
        (o.trustLater
          ? ""
          : ` <button type="button" class="den-btn" data-act="trust-no">${esc(t("sa.trust.no"))}</button>`) +
        `</div>`
      : "";
  const onClaude =
    s.fresh &&
    (running ? (s.runningRuntime ?? s.runtime?.id) : s.runtime?.id) ===
      "den-claude";
  const login =
    trust +
    (onClaude
      ? `<p class="note sa-login" data-note="login">${esc(t("sa.login", { name: s.name }))}</p>`
      : "");
  const freshBtn = `<div class="sa-acts"><button type="button" class="den-btn sm" data-act="fresh">${esc(t("sa.fresh"))}</button></div>`;
  if (running)
    return {
      sub,
      body: (s.problem ? whyHtml(s, true) : login) + readsOnly + freshBtn,
      autoStart: false,
      terminal: s.sessionId,
    };
  if (!hasRuntime)
    return {
      sub,
      body:
        noRuntimeHtml(s) +
        `<div class="sa-acts"><button type="button" class="den-btn primary" data-act="reread">${esc(t("sa.retry"))}</button></div>`,
      autoStart: false,
      terminal: null,
    };
  if (neverStarted(s) && o.home)
    return {
      sub,
      body: `<p class="note" data-note="starting">${esc(t("sa.starting"))}</p>${readsOnly}`,
      autoStart: true,
      terminal: null,
    };
  if (s.problem)
    return {
      sub,
      body: whyHtml(s, false) + readsOnly + freshBtn,
      autoStart: false,
      terminal: null,
    };
  const never = neverStarted(s);
  return {
    sub,
    body:
      `<div class="sa-idle" data-note="${never ? "never" : "idle"}"><p>${esc(never ? t("sa.never", { name: s.name }) : t("sa.idle", { name: s.name }))}</p>` +
      `<button type="button" class="den-btn primary" data-act="start">${esc(t("sa.start"))}</button></div>` +
      readsOnly +
      (never ? "" : freshBtn),
    autoStart: false,
    terminal: null,
  };
}

function whyHtml(s, running) {
  const { kind, text } = s.problem;
  const line =
    kind === "login"
      ? t("sa.why.login")
      : text
        ? t("sa.why.stopped", { why: text })
        : t("sa.why.silent");
  const signIn =
    kind !== "login"
      ? ""
      : running
        ? `<button type="button" class="den-btn primary" data-act="sign-in">${esc(t("sa.signIn"))}</button> `
        : `<button type="button" class="den-btn primary" data-act="sign-in">${esc(t("sa.signIn"))}</button> `;
  const retry = running || kind === "login"
    ? ""
    : `<button type="button" class="den-btn primary" data-act="start">${esc(t("sa.retry"))}</button>`;
  return (
    `<div class="note bad" data-note="stopped-why" data-kind="${esc(kind)}" role="alert">` +
    `<p>${esc(line)}</p>${signIn}${retry}</div>`
  );
}

function noRuntimeHtml(s) {
  const installs = (s.runtimes ?? [])
    .filter((r) => !r.usable)
    .map(
      (r) =>
        `<li data-runtime="${esc(r.id)}"><b>${esc(r.label ?? r.id)}</b>` +
        (r.available && !r.denTools
          ? ` · ${esc(t("sa.noTools"))}`
          : r.install
            ? ` · <code>${esc(r.install)}</code>`
            : "") +
        `</li>`,
    )
    .join("");
  const manual = (s.manual ?? [])
    .map((c) => `<li><code>${esc(c)}</code></li>`)
    .join("");
  return (
    `<section class="sa-none" data-note="no-runtime"><h2 class="sec">${esc(t("sa.none.h"))}</h2>` +
    `<p>${esc(t("sa.none"))}</p>` +
    (installs ? `<ul class="sa-install">${installs}</ul>` : "") +
    `</section>` +
    `<section class="sa-manual" data-note="manual"><h2 class="sec">${esc(t("sa.manual.h"))}</h2>` +
    `<p>${esc(t("sa.manual"))}</p><ol class="sa-steps">${manual}</ol></section>`
  );
}

export function modelOptionsHtml(s) {
  const models = s.models ?? [];
  if (!models.length) return "";
  return models
    .map(
      (m) =>
        `<option value="${esc(m.id)}"${s.model === m.id ? " selected" : ""}>${esc(m.label ?? m.id)}</option>`,
    )
    .join("");
}

export function runtimeOptionsHtml(s) {
  const usable = (s.runtimes ?? []).filter((r) => r.usable);
  if (!usable.length) return "";
  return usable
    .map(
      (r) =>
        `<option value="${esc(r.id)}"${s.runtime?.id === r.id ? " selected" : ""}>${esc(r.label ?? r.id)}</option>`,
    )
    .join("");
}


const st = {
  root: null,
  status: null,
  pane: null,
  starting: false,
  autoTried: false,
  rereads: 0,
  failure: null,
  trustLater: false,
  lookTimer: 0,
  staleTimer: 0,
  xtermFails: 0,
};

const CHECK_MS = 2000;
const STALE_CHECKS = 3;
const QUIET_CHECKS = 5;

export function nextLookMs(running, prompt, hidden, checkMs = CHECK_MS) {
  if (!running || hidden) return null;
  return prompt ? checkMs : checkMs * QUIET_CHECKS;
}

const REREADS = 15;

function checkMs() {
  const ms = st.status?.promptCheckMs;
  return typeof ms === "number" && ms >= 100 ? ms : CHECK_MS;
}

async function readStatus() {
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), checkMs() * STALE_CHECKS);
  try {
    const r = await fetch("/api/server-agent", {
      headers: { accept: "json" },
      signal: ctl.signal,
    });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(tm);
  }
}

function hideTrust() {
  st.root?.querySelector(".sa-trust")?.remove();
}

function paint() {
  const s = st.status;
  const sub = st.root.querySelector("#sa-sub");
  const body = st.root.querySelector("#sa-body");
  const open = st.root.querySelector("#sa-open");
  const pick = st.root.querySelector("#sa-runtime");
  const mpick = st.root.querySelector("#sa-model");
  body.removeAttribute("aria-busy");
  if (!s) {
    sub.textContent = t("sa.unread");
    body.innerHTML = "";
    return null;
  }
  const q = new URLSearchParams(location.search);
  const v = serverAgentView(s, {
    trustLater: st.trustLater,
    home:
      location.pathname === "/" && !q.has("settings") && !q.has("account"),
  });
  sub.textContent = v.sub;
  if (v.terminal) st.failure = null;
  body.innerHTML = st.failure === null ? v.body : failedHtml(st.failure);
  const opts = runtimeOptionsHtml(s);
  pick.hidden = !opts;
  if (opts) pick.querySelector("select").innerHTML = opts;
  const mopts = modelOptionsHtml(s);
  if (mpick) {
    mpick.hidden = !mopts;
    if (mopts) mpick.querySelector("select").innerHTML = mopts;
  }
  open.hidden = !v.terminal;
  if (v.terminal)
    open.setAttribute("href", `/agents?open=${encodeURIComponent(v.terminal)}`);
  return v;
}

function schedule(v) {
  clearTimeout(st.lookTimer);
  const prompt = st.status?.prompt ?? null;
  const ms = st.status
    ? nextLookMs(Boolean(v?.terminal), prompt, document.hidden, checkMs())
    : document.hidden
      ? null
      : checkMs();
  if (ms !== null) st.lookTimer = setTimeout(() => void refresh(), ms);
  clearTimeout(st.staleTimer);
  if (prompt) st.staleTimer = setTimeout(hideTrust, checkMs() * STALE_CHECKS);
}

async function refresh() {
  st.status = await readStatus();
  const v = paint();
  schedule(v);
  if (!v) return;
  if (v.terminal) void openTerminal(v.terminal);
  else closeTerminal();
  if (v.autoStart && !st.autoTried) {
    st.autoTried = true;
    void start();
    return;
  }
  if (st.failure === null && st.autoTried && !v.terminal && v.autoStart) {
    if (st.rereads < REREADS) {
      st.rereads++;
      setTimeout(() => void refresh(), 1000);
    } else failed("");
  }
}

function failedHtml(why) {
  const line = why ? t("sa.failed", { why }) : t("sa.why.silent");
  return (
    `<div class="note bad" data-note="failed" data-why="${why ? "error" : "unknown"}" role="alert"><p>${esc(line)}</p>` +
    `<button type="button" class="den-btn primary" data-act="start">${esc(t("sa.retry"))}</button></div>`
  );
}

function failed(why) {
  st.failure = why;
  st.root.querySelector("#sa-body").innerHTML = failedHtml(why);
}

async function start(button) {
  if (st.starting) return;
  st.starting = true;
  st.failure = null;
  const release = window.denShell?.holdDots
    ? window.denShell.holdDots(button)
    : () => {};
  try {
    await window.denShell.api("POST", "/api/server-agent/start", {});
  } catch (err) {
    st.starting = false;
    void release();
    failed(err?.message ?? String(err));
    return;
  }
  st.starting = false;
  try {
    await refresh();
  } finally {
    void release();
  }
}

async function confirmFresh(name) {
  const html = dialogHtml({
    kind: "confirm",
    id: "sa-fresh-dlg",
    ids: { h: "sa-fresh-h" },
    className: "sa-fresh-dlg",
    title: t("sa.fresh.h"),
    body: `<p>${esc(t("sa.fresh.q", { name }))}</p>`,
    actions: [
      {
        label: t("sa.fresh.cancel"),
        value: "cancel",
        attrs: { "data-saf": "cancel" },
      },
      {
        label: t("sa.fresh.go"),
        value: "go",
        kind: "primary",
        attrs: { "data-saf": "go" },
      },
    ],
  });
  const h = mountDialog(html, { focus: '[data-saf="cancel"]' });
  return (await h.closed) === "go";
}

async function startFresh(button) {
  const name = st.status?.name ?? "";
  if (!(await confirmFresh(name))) {
    button?.focus();
    return;
  }
  closeTerminal();
  st.failure = null;
  await window.denShell.busyAction(
    "fresh-start",
    (headers) =>
      window.denShell.api("POST", "/api/server-agent/fresh", {}, { headers }),
    { button, vars: { name } },
  );
  await refresh();
}

async function answerTrust(answer, button) {
  const now = await readStatus();
  if (now?.prompt?.kind !== "trust") {
    st.status = now;
    schedule(paint());
    return;
  }
  const release = window.denShell?.holdDots
    ? window.denShell.holdDots(button)
    : () => {};
  try {
    await window.denShell.api("POST", "/api/server-agent/trust", { answer });
  } catch (err) {
    window.denShell?.errorToast?.(err);
  }
  st.trustLater = answer === "no";
  try {
    await refresh();
  } finally {
    void release();
  }
}

async function saveModel(id) {
  try {
    // busy-ok: the model list saves on change; the toast is the answer
    await window.denShell.api("POST", "/api/server-agent/model", {
      model: id,
    });
    window.denShell?.toast?.(t("sa.saved"));
  } catch (err) {
    window.denShell?.errorToast?.(err);
  }
  await refresh();
}

async function saveRuntime(id) {
  try {
    // busy-ok: the runtime list saves on change; the toast is the answer
    await window.denShell.api("POST", "/api/server-agent/runtime", {
      runtime: id,
    });
    window.denShell?.toast?.(t("sa.saved"));
  } catch (err) {
    window.denShell?.errorToast?.(err);
  }
  await refresh();
}


async function csrf() {
  try {
    const r = await fetch("/api/session", { credentials: "same-origin" });
    const b = r.ok ? await r.json() : null;
    return typeof b?.csrf === "string" ? b.csrf : null;
  } catch {
    return null;
  }
}

function closeTerminal() {
  const p = st.pane;
  if (!p) return;
  st.pane = null;
  p.closed = true;
  p.conn?.stop();
  p.term?.dispose();
  p.observer?.disconnect();
  p.unfollow?.();
  p.el.remove();
}

async function openTerminal(id) {
  if (st.pane?.id === id && !st.pane.failed) return;
  closeTerminal();
  const el = document.createElement("div");
  el.className = "sa-term";
  el.dataset.id = id;
  el.innerHTML = `<p class="sa-recon" role="status"></p><div class="tbox"></div>`;
  st.root.querySelector("#sa-pane").appendChild(el);
  const p = { id, el, term: null, fit: null, sock: null, closed: false };
  st.pane = p;
  let lib;
  const again = (u) =>
    st.xtermFails
      ? `${u}${u.includes("?") ? "&" : "?"}try=${st.xtermFails}`
      : u;
  try {
    const [x, f] = await Promise.all([
      import(again("/vendor/xterm.mjs")),
      import(again("/vendor/addon-fit.mjs")),
    ]);
    lib = { Terminal: x.Terminal, FitAddon: f.FitAddon };
  } catch (err) {
    st.xtermFails += 1;
    p.failed = true;
    el.innerHTML = `<p class="note">${esc(err?.message ?? String(err))}</p>`;
    return;
  }
  if (p.closed) return;
  const term = new lib.Terminal({
    fontFamily: cssVar("--mono") ?? "monospace",
    fontSize: 12,
    lineHeight: 1.25,
    scrollback: 5000,
    theme: termTheme(),
  });
  const fit = new lib.FitAddon();
  term.loadAddon(fit);
  term.open(el.querySelector(".tbox"));
  touchScroll(term);
  p.unfollow = followTermTheme(term);
  p.term = term;
  p.fit = fit;
  const refit = () => {
    try {
      fit.fit();
    } catch {
      /* empty */
    }
  };
  refit();
  p.observer = new ResizeObserver(refit);
  p.observer.observe(el);
  const enc = new TextEncoder();
  const typeIn = (d) => {
    if (p.conn?.keep(d)) return;
    if (p.sock?.readyState === WebSocket.OPEN) p.sock.send(enc.encode(d));
  };
  imeOnce(el, typeIn);
  term.onData(typeIn);
  const size = () => {
    if (p.sock?.readyState === WebSocket.OPEN && term.cols > 1 && term.rows > 1)
      p.sock.send(
        JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }),
      );
  };
  term.onResize(size);
  const settings = await paneSettings();
  if (p.closed) return;
  p.windowMin = Math.round(settings.windowMs / 60000);
  p.conn = termPane({
    id,
    term: () => p.term,
    csrf: () => csrf(),
    settings,
    words: {
      signin: () => t("ag.signin", { cli: CLI }),
      refusedUnknown: () => t("ag.refusedUnknown"),
      refusedStatus: (status) => t("ag.refusedStatus", { status }),
      notAnswering: () => t("ag.notAnswering"),
    },
    paint: (r) => paintRecon(p, r),
    onOpen: (sock) => {
      p.sock = sock;
      refit();
      size();
      const a = document.activeElement;
      if (!a || a === document.body || p.el.contains(a)) term.focus();
    },
    onText: (msg) => {
      if (msg?.type === "exit") {
        term.write(`\r\n${t("ag.exitedLine", { code: "" })}\r\n`);
        setTimeout(() => void refresh(), 1000);
      }
    },
    onClose: () => {
      p.sock = null;
    },
  });
  await p.conn.connect();
}

function paintRecon(p, r) {
  const line = p.el.querySelector(".sa-recon");
  if (!line) return;
  const btn = `<button type="button" class="den-btn sm" data-sa-recon>${esc(t("ag.reconnect"))}</button>`;
  const why = r.why ? ` (${esc(r.why)})` : "";
  line.innerHTML =
    r.kind === "retrying"
      ? esc(t("ag.reconnecting"))
      : r.kind === "tripped"
        ? `${esc(t("ag.reconnectGaveUp", { n: r.tries, min: p.windowMin }))}${why} ${btn}`
        : r.kind === "refused"
          ? `${esc(r.why)} ${btn}`
          : "";
  line
    .querySelector("[data-sa-recon]")
    ?.addEventListener("click", () => p.conn.retry());
}

async function offerNewProject(link) {
  const d = await fetch("/api/workspaces")
    .then((r) => r.json())
    .catch(() => null);
  if (link && d && !Object.keys(d.workspaces ?? {}).length) link.hidden = false;
}

export async function mountServerAgentPage(root) {
  if (!root) return;
  st.root = root;
  for (const [sel, key] of [
    ["#sa-title", "n.serverAgent"],
    ["#sa-runtime > span", "sa.runsOn"],
    ["#sa-model > span", "sa.model"],
    ["#sa-open", "sa.openAgents"],
    ["#sa-new-project", "sa.newProject"],
  ]) {
    const el = root.querySelector(sel);
    if (el) el.textContent = t(key);
  }
  void offerNewProject(root.querySelector("#sa-new-project"));
  if (window.denShell?.apiOff?.()) return;
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (b?.dataset.act === "start") void start(b);
    if (b?.dataset.act === "fresh") void startFresh(b);
    if (b?.dataset.act === "reread") void refresh();
    if (b?.dataset.act === "sign-in")
      if (st.pane) st.pane.term?.focus();
      else void start(b);
    if (b?.dataset.act === "trust-yes" || b?.dataset.act === "trust-no")
      void answerTrust(b.dataset.act === "trust-yes" ? "yes" : "no", b);
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void refresh();
    else clearTimeout(st.lookTimer);
  });
  root.querySelector("#sa-runtime select")?.addEventListener("change", (e) => {
    void saveRuntime(e.target.value);
  });
  root.querySelector("#sa-model select")?.addEventListener("change", (e) => {
    void saveModel(e.target.value);
  });
  await refresh();
}
