import { BUSY_WORDS } from "./busy-words.js";
import { toastStack, toastWord } from "./toast.js";

export const OPEN_MS = 300;
export const MIN_MS = 600;
export const STILL_MS = 10_000;
export const NO_ANSWER_MS = 60_000;
export const SUCCESS_CLOSE_MS = 1200;
export const POLL_MS = 1000;
export const POLL_MAX_MS = 3000;
export const ASK_MS = 3000;
export const DOTS_MS = 3000;

const hook = {
  lang: () =>
    (typeof document !== "undefined" &&
      document.documentElement.lang?.slice(0, 2)) ||
    "en",
  words: {},
  idHeader: "X-Request-Id",
  statusUrl: (id) => `/requests/${encodeURIComponent(id)}`,
  report: null,
  toast: null,
  open: (url) => window.location.assign(url),
  logUrl: null,
  reconnect: null,
  dotsMs: DOTS_MS,
  css: null,
  keepId: false,
};
const actions = new Map();

export function configureBusy(h) {
  Object.assign(hook, h ?? {});
}

export function registerActions(map) {
  for (const [name, a] of Object.entries(map ?? {})) actions.set(name, a);
}

export function busyActionOf(name) {
  return actions.get(name) ?? null;
}

const fill = (s, vars) =>
  String(s ?? "").replace(/\{(\w+)\}/g, (m, k) =>
    vars && vars[k] !== undefined ? String(vars[k]) : m,
  );

function word(key, vars) {
  const l = hook.lang();
  const s =
    hook.words?.[l]?.[key] ??
    BUSY_WORDS[l]?.[key] ??
    hook.words?.en?.[key] ??
    BUSY_WORDS.en[key] ??
    key;
  const out = fill(s, vars);
  return /^\{who\}/.test(s) ? out.charAt(0).toUpperCase() + out.slice(1) : out;
}

function actionWord(a, key, vars) {
  const l = hook.lang();
  return fill(a.words?.[l]?.[key] ?? a.words?.en?.[key] ?? "", vars);
}

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const ICONS = {
  clock:
    '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  info: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 11v5.5M12 7.5v.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  flag: '<path d="M6 21V4M6 5h11l-2 4 2 4H6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  ok: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 12.5l3 3 5-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  bad: '<path d="M12 4l9 16H3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 10v4.5M12 17.5v.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
};
const icon = (k) =>
  `<svg class="bz-ico bz-${k}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>`;

const KINDS = ["limit", "wait", "setup", "permission", "known_issue"];
const KIND_ICON = {
  limit: "info",
  wait: "clock",
  setup: "plug",
  permission: "lock",
  known_issue: "flag",
};
const okHref = (h) =>
  typeof h === "string" && (/^\/(?!\/)/.test(h) || /^https:\/\//.test(h));
export function knownHelp(err) {
  const h = err?.body?.help ?? err?.data?.help;
  if (!h || typeof h !== "object" || !KINDS.includes(h.kind)) return null;
  const text = (v) => typeof v === "string" && v.trim() !== "";
  if (!text(h.title) || !text(h.line)) return null;
  const a = h.actions;
  if (!Array.isArray(a) || a.length < 1 || a.length > 2) return null;
  for (const x of a) if (!x || !text(x.label) || !okHref(x.href)) return null;
  if (a.filter((x) => x.primary).length !== 1 || !a[a.length - 1].primary)
    return null;
  return h;
}

const KIT_SHEET =
  /(^|\/)(tokens|base|fonts|button|dialog|shell|update-pill)\.css$/;
function ensureCss() {
  if (document.getElementById("bz-css")) return;
  let near = null;
  for (const l of document.querySelectorAll('link[rel="stylesheet"]')) {
    const u = new URL(l.href, location.href);
    if (/(^|\/)busy\.css$/.test(u.pathname)) return;
    if (!near && KIT_SHEET.test(u.pathname)) near = u;
  }
  const href =
    hook.css ||
    (near ? new URL("busy.css", near).href.replace(/\?.*$/, "") : null);
  if (!href) return;
  const l = document.createElement("link");
  l.id = "bz-css";
  l.rel = "stylesheet";
  l.href = href;
  document.head.append(l);
}

function defineElement() {
  if (typeof customElements === "undefined" || customElements.get("den-busy"))
    return;
  customElements.define("den-busy", class extends HTMLElement {});
}

const shownCards = new Map();
let cards = 0;

function newId() {
  try {
    return crypto.randomUUID();
  } catch {
    return (
      Date.now().toString(16) +
      "-" +
      Math.random().toString(16).slice(2, 12).padEnd(10, "0")
    );
  }
}

const later = (ms) => new Promise((r) => setTimeout(r, ms));

async function askOnce(url) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ASK_MS);
  try {
    const r = await fetch(url, { cache: "no-store", signal: stop.signal });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function messageOf(err) {
  const tries = [
    err?.message,
    err?.error?.message,
    err?.error,
    err?.body?.message,
    err?.body?.error?.message,
    err?.body?.error,
  ];
  for (const m of tries)
    if (typeof m === "string" && m.trim() !== "") return m.trim();
  return "";
}

const answeredWithError = (err) =>
  !!err && !err.network && typeof err.status === "number";

function detailsText(err, id, at) {
  const bits = [];
  if (err?.status) bits.push(`status ${err.status}`);
  bits.push(`request ${id}`);
  bits.push(at.toLocaleTimeString([], { hour12: false }));
  const said = messageOf(err);
  return said ? `${bits.join(" · ")}\n${said}` : bits.join(" · ");
}

function instantReason(b) {
  const why = b?.getAttribute?.("data-instant");
  if (why == null) return null;
  if (String(why).trim()) return String(why).trim();
  console.warn("data-instant needs a reason (issue 699)", b);
  return null;
}

export function instantProblems(html) {
  const out = [];
  const re =
    /<[a-zA-Z][^<>]*?\sdata-instant(?![\w-])(\s*=\s*("([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;
  for (const m of String(html ?? "").matchAll(re)) {
    const why = m[3] ?? m[4] ?? m[5] ?? "";
    if (!why.trim()) out.push(m[0].slice(0, 120));
  }
  return out;
}

const held = new Map();

const isHeld = (n) =>
  n?.getAttribute?.("aria-busy") === "true" &&
  n.getAttribute("aria-disabled") === "true";
const holding = new Set();
const offByKit = new Set();
globalThis.window?.addEventListener?.(
  "click",
  (e) => {
    for (let n = e.target; n; n = n.parentNode)
      if (isHeld(n)) {
        e.preventDefault?.();
        e.stopImmediatePropagation?.();
        return;
      }
  },
  true,
);

const shownText = (n) => {
  if (n.nodeType === 3) return n.textContent ?? "";
  if (n.nodeType !== 1) return "";
  if (n.getAttribute("aria-hidden") === "true") return "";
  if (n.getAttribute("hidden") != null) return "";
  return n.childNodes?.length
    ? [...n.childNodes].map(shownText).join("")
    : String(n.textContent ?? "");
};

function holdButton(b, on, dots) {
  if (!b) return;
  if (!on) {
    b.disabled = false;
    b.removeAttribute("aria-busy");
    holding.delete(b);
    if (offByKit.delete(b)) b.removeAttribute("aria-disabled");
    const h = held.get(b);
    if (!h) return;
    held.delete(b);
    if (h.dots.parentNode === b) h.dots.remove();
    if (h.lbl.parentNode === b) {
      const at = h.lbl.nextSibling;
      while (h.lbl.firstChild) b.insertBefore(h.lbl.firstChild, at);
      h.lbl.remove();
    }
    if (h.name == null) b.removeAttribute("aria-label");
    return;
  }
  if (!holding.has(b)) {
    holding.add(b);
    if (b.getAttribute("aria-disabled") !== "true" || isHeld(b))
      offByKit.add(b);
  }
  b.setAttribute("aria-busy", "true");
  b.setAttribute("aria-disabled", "true");
  if (!dots || held.has(b)) return;
  ensureCss();
  const name = b.getAttribute("aria-label");
  const text = shownText(b).replace(/\s+/g, " ").trim();
  const lbl = document.createElement("span");
  lbl.className = "bz-lbl";
  while (b.firstChild) lbl.append(b.firstChild);
  const d = document.createElement("span");
  d.className = "bz-dots";
  d.setAttribute("data-bz-dots", "");
  d.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 3; i++) d.append(document.createElement("i"));
  b.append(lbl, d);
  if (name == null && text) b.setAttribute("aria-label", text);
  held.set(b, { lbl, dots: d, name });
}

export function holdDots(button, on = true) {
  holdButton(button, on !== false, true);
}

export function heldCount() {
  return held.size;
}

export function holdRow(row, on = true) {
  if (!row) return;
  const mine = () =>
    [...(row.children ?? [])].find(
      (c) => c.classList?.contains("bz-dots") && c.classList.contains("bz-row"),
    );
  if (on === false) {
    row.removeAttribute("aria-busy");
    mine()?.remove();
    return;
  }
  ensureCss();
  row.setAttribute("aria-busy", "true");
  if (mine()) return;
  const d = document.createElement("span");
  d.className = "bz-dots bz-row";
  d.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 3; i++) d.append(document.createElement("i"));
  row.append(d);
}

export function busyAction(name, run, opts = {}) {
  const a = actions.get(name);
  if (!a) throw new Error(`busyAction: no action named "${name}"`);
  const { button } = opts;
  const who = a.who ?? "";
  const vars = { ...(opts.vars ?? {}), who };
  const reconnect = a.mode === "reconnect";
  let id = newId();
  let el = null;
  let card = null;
  let expanded = false;
  const n = ++cards;
  const slot = opts.slot ?? button ?? name;
  let openedAt = 0;
  let state = "working";
  let ticker = 0;
  let settled = false;
  let lastErr = null;
  let okData = null;
  let lastAt = new Date();
  let lines = [];
  let finish;
  let fail;
  const result = new Promise((res, rej) => {
    finish = res;
    fail = rej;
  });

  const field = /^(INPUT|SELECT|TEXTAREA)$/.test(button?.tagName ?? "");
  const dots =
    !!button && !field && opts.dots !== false && !instantReason(button);
  const openMs = !(dots || field)
    ? OPEN_MS
    : Number.isFinite(Number(hook.dotsMs)) && hook.dotsMs !== null
      ? Number(hook.dotsMs)
      : DOTS_MS;
  const hold = (on) => holdButton(button, on, dots);
  const quiet =
    (dots || field) && !reconnect && a.steps !== true && opts.steps !== true;
  let attemptAt = 0;

  const focusIn = () => !!card && card.contains(document.activeElement);

  function ensureCard() {
    if (card) return card;
    ensureCss();
    defineElement();
    el = document.createElement("den-busy");
    toastStack(button).append(el);
    card = document.createElement("div");
    card.className = "bz-card";
    card.setAttribute("data-bz-card", "");
    card.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || state === "working") return;
      e.preventDefault();
      e.stopPropagation();
      close(null);
    });
    el.append(card);
    openedAt = Date.now();
    return card;
  }

  function dropCard() {
    const back = focusIn();
    el?.remove();
    el = null;
    card = null;
    if (back) button?.focus?.();
  }

  function paint(html) {
    const at = focusIn() ? (document.activeElement.dataset.bz ?? "") : null;
    const c = ensureCard();
    const failed = state === "failure" || state === "noanswer";
    c.dataset.state = state;
    c.setAttribute("role", failed || state === "known" ? "alert" : "status");
    if (state === "known") c.dataset.kind = known.kind;
    else delete c.dataset.kind;
    c.setAttribute("aria-labelledby", `bz-h-${n}`);
    c.setAttribute("aria-busy", String(state === "working"));
    const h = /<h2 [^>]*>[\s\S]*?<\/h2>/.exec(html)?.[0] ?? "";
    const ft =
      /<div class="bz-ft" data-bz-ft>[\s\S]*?<\/div>/.exec(html)?.[0] ?? "";
    const body = html.replace(h, "").replace(ft, "");
    const x = word("close");
    c.innerHTML =
      `<div class="bz-hd" data-bz-hd>${h}${state === "working" ? "" : `<button type="button" class="den-btn bz-x" data-bz="close" aria-label="${esc(x)}" title="${esc(x)}"><span aria-hidden="true">✕</span></button>`}</div>` +
      `<div class="bz-b" data-bz-b id="bz-b-${n}"${failed && !expanded ? " hidden" : ""}>${body}</div>` +
      ft;
    if (at !== null)
      (
        c.querySelector(`[data-bz="${at}"]`) ?? c.querySelector("h2")
      )?.focus?.();
  }

  const title = (ic, text) =>
    `<h2 id="bz-h-${n}" tabindex="-1">${icon(ic)}${esc(text)}</h2>`;
  const btn = (key, primary) =>
    `<button type="button" class="den-btn bz-btn${primary ? " primary bz-primary" : ""}" data-bz="${key}">${esc(word(key))}</button>`;

  const more = (withLog) => {
    const own =
      (hook.report ? btn("report") : "") +
      (withLog && hook.logUrl ? btn("log") : "");
    return own ? `<div class="bz-more" data-bz-more>${own}</div>` : "";
  };

  const footer = (primary, next) =>
    `<div class="bz-ft" data-bz-ft>` +
    `<button type="button" class="den-btn bz-btn" data-bz="details" aria-expanded="${expanded}" aria-controls="bz-b-${n}">${esc(word("details"))}</button>` +
    (opts.undo && state === "failure"
      ? `<button type="button" class="den-btn bz-btn" data-bz="undo">${esc(toastWord("undo"))}</button>`
      : "") +
    (next
      ? next.href
        ? `<a class="den-btn bz-btn primary bz-primary" href="${esc(next.href)}">${esc(next.label)}</a>`
        : ""
      : btn(primary, true)) +
    `</div>`;

  function nextStep(err) {
    let n = opts.next;
    if (typeof n === "function") {
      try {
        n = n(err);
      } catch {
        n = null;
      }
    }
    return n && n.label ? n : null;
  }

  function paintWorking(secs, note) {
    state = "working";
    const line = note
      ? note
      : secs >= STILL_MS / 1000
        ? word("still", { s: secs })
        : reconnect && actionWord(a, "working_body", vars)
          ? actionWord(a, "working_body", vars)
          : word("wait", { who });
    paint(
      title("clock", actionWord(a, "working", vars)) +
        `<p aria-live="polite" class="bz-live" data-bz-live>${esc(line)}</p>` +
        progressHtml() +
        `<div class="bz-bar" role="progressbar" aria-label="${esc(word("wait", { who }))}"><i></i></div>`,
    );
  }

  function progressHtml() {
    if (!lines.length) return "";
    return (
      `<ol class="bz-prog" data-bz-prog aria-label="${esc(word("progress"))}" aria-live="polite">` +
      lines.map((l) => `<li>${esc(l)}</li>`).join("") +
      `</ol>`
    );
  }

  function progress(text) {
    if (settled || text == null || text === "") return;
    lines.push(String(text));
    if (quiet && state === "working" && !card) {
      if (Date.now() - attemptAt >= openMs) {
        paintWorking(0);
        tick(attemptAt);
      }
      return;
    }
    if (state !== "working" || !card) return;
    const ol = card.querySelector(".bz-prog");
    if (ol) {
      const li = document.createElement("li");
      li.textContent = String(text);
      ol.append(li);
    } else {
      card
        .querySelector(".bz-live")
        ?.insertAdjacentHTML("afterend", progressHtml());
    }
  }

  function tick(startedAt) {
    clearInterval(ticker);
    ticker = setInterval(() => {
      if (state !== "working") return clearInterval(ticker);
      const ms = Date.now() - startedAt;
      if (ms >= NO_ANSWER_MS) {
        clearInterval(ticker);
        return paintNoAnswer();
      }
      if (ms >= STILL_MS && !reconnect) {
        const live = card?.querySelector(".bz-live");
        if (live)
          live.textContent = word("still", { s: Math.floor(ms / 1000) });
      }
    }, 1000);
  }

  function wire() {
    const on = (k, fn) =>
      card.querySelector(`[data-bz="${k}"]`)?.addEventListener("click", fn);
    on("close", () => close(state === "success" ? okData : null));
    on("details", (e) => {
      expanded = !expanded;
      e.currentTarget.setAttribute("aria-expanded", String(expanded));
      const extra = card.querySelector("[data-bz-extra]");
      if (extra) extra.hidden = !expanded;
      else card.querySelector(".bz-b").hidden = !expanded;
    });
    on("retry", () => attempt());
    on("undo", () => {
      const err = lastErr;
      close(null);
      opts.undo(err);
    });
    on("check", () => (reconnect ? waitBack(Date.now()) : checkAgain()));
    on("log", () => hook.open(hook.logUrl));
    on("report", () =>
      hook.report?.({
        title: actionWord(a, "failure", vars),
        details: detailsText(lastErr, id, lastAt),
        requestId: id,
      }),
    );
  }

  let known = null;

  function paintKnown(err, help) {
    state = "known";
    known = help;
    lastErr = err;
    lastAt = new Date();
    opts.onFail?.(err);
    const issue = /^[\w.-]+\/[\w.-]+#\d+$/.test(help.issue ?? "")
      ? help.issue
      : "";
    const link = (x) =>
      `<a class="den-btn bz-btn${x.primary ? " primary bz-primary" : ""}" data-bz="action"${x.primary ? " data-bz-primary" : ""} href="${esc(x.href)}">${esc(x.label)}</a>`;
    const own = help.kind === "known_issue";
    paint(
      title(KIND_ICON[help.kind], help.title) +
        `<p data-bz-line>${esc(help.line)}` +
        (issue
          ? ` <a data-bz-issue href="https://github.com/${esc(issue.replace("#", "/issues/"))}" target="_blank" rel="noopener noreferrer">${esc(word("issue"))}</a>`
          : "") +
        `</p>` +
        (own
          ? `<div data-bz-extra hidden><pre>${esc(detailsText(err, id, lastAt))}</pre>${more(false)}</div>`
          : "") +
        `<div class="bz-ft" data-bz-ft>` +
        (own
          ? `<button type="button" class="den-btn bz-btn" data-bz="details" aria-expanded="false">${esc(word("details"))}</button>`
          : "") +
        help.actions.map(link).join("") +
        `</div>`,
    );
    wire();
    card.querySelector("a.bz-primary")?.focus?.();
  }

  function paintFailure(err) {
    const help = knownHelp(err);
    if (help) return paintKnown(err, help);
    state = "failure";
    lastErr = err;
    lastAt = new Date();
    const said = answeredWithError(err) ? messageOf(err) : "";
    const why = err?.network
      ? word("network", { who })
      : err?.status
        ? word("err_code", { who, code: err.status })
        : messageOf(err) || word("network", { who });
    opts.onFail?.(err);
    const next = nextStep(err);
    paint(
      title("bad", actionWord(a, "failure", vars)) +
        `<p data-bz-why>${esc(why)}</p>` +
        (said && said !== why
          ? `<p class="bz-said" data-bz-said>${esc(said)}</p>`
          : "") +
        (next
          ? `<p class="bz-next" data-bz-next>${esc(word("next"))}</p>`
          : "") +
        (next && !next.href
          ? `<p class="bz-step" data-bz-step>${esc(next.label)}</p>`
          : "") +
        `<pre>${esc(detailsText(err, id, lastAt))}</pre>` +
        more(false) +
        footer("retry", next),
    );
    wire();
  }

  function paintNoAnswer(note) {
    state = "noanswer";
    const t = reconnect
      ? actionWord(a, "failure", vars)
      : word("noans_t", { who });
    const b = reconnect ? actionWord(a, "failure_body", vars) : word("noans_b");
    paint(
      title("clock", t) +
        `<p>${esc(b)}</p>` +
        (note ? `<p class="bz-note" data-bz-note>${esc(note)}</p>` : "") +
        more(reconnect) +
        footer("check"),
    );
    wire();
  }

  function paintSuccess(data, node) {
    state = "success";
    const text = opts.success
      ? opts.success(data)
      : actionWord(a, "success", vars);
    paint(
      title("ok", text) +
        (reconnect && data?.version
          ? `<p>${esc(actionWord(a, "success_body", { ...vars, v: data.version }))}</p>`
          : "") +
        `<div class="bz-extra" data-bz-extra></div>`,
    );
    if (node) card.querySelector(".bz-extra")?.append(node);
    else card.querySelector(".bz-extra")?.remove();
    wire();
    if (a.autoClose && !node)
      setTimeout(() => {
        if (state === "success") close(data);
      }, SUCCESS_CLOSE_MS);
  }

  function forget() {
    if (shownCards.get(slot) === replaced) shownCards.delete(slot);
  }

  function replaced() {
    if (state !== "working") close(state === "success" ? okData : null);
  }

  function close(data) {
    if (settled) return;
    settled = true;
    forget();
    clearInterval(ticker);
    const back =
      focusIn() ||
      !document.activeElement ||
      document.activeElement === document.body;
    el?.remove();
    hold(false);
    if (back) button?.focus?.();
    finish(data);
  }

  function giveBack(err) {
    if (settled) return;
    settled = true;
    forget();
    clearInterval(ticker);
    el?.remove();
    hold(false);
    opts.onFail?.(err);
    fail(err);
  }

  async function answered(ok, data, err) {
    if (settled) return;
    if (!ok && !card) {
      const network = !!err?.network || !answeredWithError(err);
      if ((opts.inlineError || a.inline) && network) return giveBack(err);
      if ((opts.quietFail || a.inline) && !network) return giveBack(err);
    }
    if (card) {
      const shown = Date.now() - openedAt;
      if (shown < MIN_MS) await later(MIN_MS - shown);
    }
    if (settled) return;
    if (ok) {
      okData = data;
      if (data && typeof data === "object" && data.held?.url) {
        close(data);
        hook.open(data.held.url);
        return;
      }
      opts.onDone?.(data);
      if (opts.skipDone?.(data)) return close(data);
      if (reconnect) return waitBack(Date.now());
      const node = opts.extra?.(data) ?? null;
      if (!node) {
        if (card || opts.toastFast !== false)
          hook.toast?.(
            opts.success ? opts.success(data) : actionWord(a, "success", vars),
          );
        return close(data);
      }
      return paintSuccess(data, node);
    }
    if (reconnect && !answeredWithError(err)) return waitBack(Date.now());
    hold(false);
    const step = nextStep(err);
    expanded = !!step && !step.href;
    paintFailure(err);
  }

  function attempt() {
    if (answeredWithError(lastErr) && !hook.keepId) id = newId();
    lastErr = null;
    lines = [];
    const startedAt = Date.now();
    attemptAt = startedAt;
    state = "working";
    hold(true);
    if (card && quiet) dropCard();
    else if (card) {
      paintWorking(0);
      tick(startedAt);
    }
    const opener = setTimeout(() => {
      if (
        state === "working" &&
        !settled &&
        !card &&
        (!quiet || lines.length)
      ) {
        paintWorking(0);
        tick(startedAt);
      }
    }, openMs);
    const silent = quiet
      ? setTimeout(() => {
          if (state === "working" && !settled && !card) {
            clearInterval(ticker);
            paintNoAnswer();
          }
        }, NO_ANSWER_MS)
      : 0;
    Promise.resolve()
      .then(() => run({ [hook.idHeader]: id }, progress))
      .then(
        (data) => {
          clearTimeout(opener);
          clearTimeout(silent);
          clearInterval(ticker);
          return answered(true, data);
        },
        (err) => {
          clearTimeout(opener);
          clearTimeout(silent);
          clearInterval(ticker);
          lastErr = err;
          return answered(false, null, err);
        },
      );
  }

  async function checkAgain() {
    let st = null;
    try {
      if (hook.request) st = (await hook.request(id)) ?? null;
      else {
        const r = await fetch(hook.statusUrl(id), { cache: "no-store" });
        st = r.ok ? await r.json() : null;
      }
    } catch {
      st = null;
    }
    if (settled) return;
    if (st?.state === "done") return answered(true, st.result ?? okData);
    if (st?.state === "failed")
      return answered(false, null, {
        status: st.error?.code,
        message: st.error?.message || undefined,
      });
    if (st?.state === "running") return paintNoAnswer(word("still_running"));
    if (st?.state === "unknown")
      return paintNoAnswer(word("noans_unknown", { who }));
    return answered(false, null, { network: true });
  }

  async function waitBack(startedAt) {
    const rc = hook.reconnect;
    if (!rc) return paintNoAnswer();
    state = "working";
    paintWorking(0);
    let gap = POLL_MS;
    const limit = Number(rc.waitMs?.(before)) || NO_ANSWER_MS;
    while (!settled && Date.now() - startedAt < limit) {
      await later(gap);
      gap = Math.min(POLL_MAX_MS, gap + 500);
      const now = await askOnce(rc.url);
      if (settled) return;
      if (now && rc.back(now, before)) {
        const v = rc.version?.(now) ?? "";
        paintSuccess({ version: v }, null);
        setTimeout(() => {
          if (settled) return;
          (rc.done ?? (() => location.reload()))(now);
          close(now);
        }, SUCCESS_CLOSE_MS);
        return;
      }
    }
    if (!settled) paintNoAnswer();
  }

  shownCards.get(slot)?.();
  shownCards.set(slot, replaced);
  let before = opts.before ?? null;
  if (reconnect && hook.reconnect && !before)
    askOnce(hook.reconnect.url).then((b) => {
      before = b;
      attempt();
    });
  else attempt();
  return result;
}

const SEND = "send";
function sendAction(who) {
  const w = {};
  for (const l of Object.keys(BUSY_WORDS))
    w[l] = {
      working: BUSY_WORDS[l].send_working,
      success: BUSY_WORDS[l].send_success,
      failure: BUSY_WORDS[l].send_failure,
    };
  return {
    get who() {
      return who || word("server");
    },
    words: w,
  };
}

const isResponse = (r) =>
  !!r &&
  typeof r === "object" &&
  typeof r.ok === "boolean" &&
  typeof r.status === "number";

export function pending(button, run, opts = {}) {
  if (button?.getAttribute?.("aria-busy") === "true")
    return Promise.resolve(null);
  const { action, who, ...rest } = opts;
  let name = action;
  if (!name) {
    name = who ? `${SEND}:${who}` : SEND;
    if (!actions.has(name)) actions.set(name, sendAction(who));
  }
  return busyAction(
    name,
    async (headers, progress) => {
      let r;
      try {
        r = await run(headers, progress);
      } catch (e) {
        throw e instanceof TypeError ? { network: true } : e;
      }
      if (isResponse(r) && !r.ok) {
        let body = null;
        try {
          body = await (r.clone ? r.clone() : r).json();
        } catch {
          body = null;
        }
        throw { status: r.status, body };
      }
      return r;
    },
    { toastFast: false, ...rest, button },
  );
}

export function watchForms(root = document) {
  const mine = new Set();
  const onSubmit = (e) => {
    const form = e.target;
    const b = e.submitter;
    if (!form || !b || e.defaultPrevented) return;
    const method = String(
      b.getAttribute?.("formmethod") ||
        form.getAttribute?.("method") ||
        form.method ||
        "",
    ).toLowerCase();
    if (method !== "post") return;
    const target = String(
      b.getAttribute?.("formtarget") || form.target || "",
    ).toLowerCase();
    if (target && target !== "_self") return;
    if (b.getAttribute?.("aria-busy") === "true") {
      e.preventDefault?.();
      return;
    }
    if (instantReason(b)) return;
    holdButton(b, true, true);
    mine.add(b);
  };
  const onShow = () => {
    for (const b of mine) holdButton(b, false, true);
    mine.clear();
  };
  root.addEventListener("submit", onSubmit);
  window.addEventListener("pageshow", onShow);
  return () => {
    root.removeEventListener("submit", onSubmit);
    window.removeEventListener("pageshow", onShow);
  };
}
