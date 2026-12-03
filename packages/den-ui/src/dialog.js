

const FOCUSABLE =
  'button, a[href], input, select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable="true"]';

const PRESS_MS = 1500;

let pressed = null;
let pressedAt = 0;

function focusable(el) {
  if (!el || el.nodeType !== 1 || !el.isConnected) return false;
  if (typeof document !== "undefined" && el === document.body) return false;
  if (el.disabled) return false;
  return !!el.matches?.(FOCUSABLE);
}

const controlOf = (t) =>
  t && t.nodeType === 1 && t.closest ? t.closest(FOCUSABLE) : null;

if (typeof document !== "undefined" && document.addEventListener) {
  const note = (e) => {
    const c = controlOf(e.target);
    if (!c) return;
    pressed = c;
    pressedAt = Date.now();
  };
  for (const type of ["pointerdown", "mousedown", "click", "keydown"])
    document.addEventListener(type, note, true);
}

export function openerOf(hint) {
  if (focusable(hint)) return hint;
  const h = controlOf(hint);
  if (focusable(h)) return h;
  const at = typeof document !== "undefined" ? document.activeElement : null;
  if (focusable(at)) return at;
  const ev = typeof window !== "undefined" ? window.event : null;
  const t = controlOf(ev?.target);
  if (focusable(t)) return t;
  if (focusable(pressed) && Date.now() - pressedAt < PRESS_MS) return pressed;
  return null;
}

let wanted = null;
export function focusWhenFree(el) {
  if (!el) return;
  const modal =
    typeof document !== "undefined" &&
    [...document.querySelectorAll("dialog.dk-dlg[open]")].find(
      (d) => d.matches(":modal") && !d.contains(el),
    );
  if (modal) wanted = el;
  else el.focus?.();
}

export function focusBack(el) {
  if (!focusable(el)) return false;
  try {
    el.focus({ preventScroll: true });
  } catch {
    return false;
  }
  return document.activeElement === el;
}

export const DIALOG_WORDS = {
  en: {
    ok: "OK",
    cancel: "Cancel",
    close: "Close",
    report: "Report an issue",
    failed: "That didn't work. Try again.",
  },
  es: {
    ok: "Aceptar",
    cancel: "Cancelar",
    close: "Cerrar",
    report: "Informar de un problema",
    failed: "No ha funcionado. Inténtalo de nuevo.",
  },
  ja: {
    ok: "OK",
    cancel: "キャンセル",
    close: "閉じる",
    report: "問題を報告",
    failed: "うまくいきませんでした。もう一度お試しください。",
  },
};

const hook = {
  lang: () =>
    (typeof document !== "undefined" &&
      document.documentElement.lang?.slice(0, 2)) ||
    "en",
  words: {},
  report: null,
  css: null,
  hold: null,
};

export function failedLine(err) {
  const own = typeof err === "string" ? err : err?.message;
  return typeof own === "string" && own.trim() ? own : dialogWord("failed");
}

function holdFor(b) {
  if (!b) return () => {};
  if (typeof hook.hold === "function") {
    const r = hook.hold(b);
    if (typeof r === "function") return r;
  }
  const own = b.getAttribute("aria-disabled") !== "true";
  b.setAttribute("aria-busy", "true");
  b.setAttribute("aria-disabled", "true");
  return () => {
    b.removeAttribute("aria-busy");
    if (own) b.removeAttribute("aria-disabled");
  };
}

globalThis.window?.addEventListener?.(
  "click",
  (e) => {
    for (let n = e.target; n; n = n.parentNode)
      if (
        n.getAttribute?.("aria-busy") === "true" &&
        n.getAttribute("aria-disabled") === "true"
      ) {
        e.preventDefault?.();
        e.stopImmediatePropagation?.();
        return;
      }
  },
  true,
);

const ACTIONS = 'button, a[href], summary, [role="menuitem"]';
const holding = new WeakSet();

export function holdOpen(c, work, opts = {}) {
  if (opts.closeNow) return holdOpener(c, work, opts);
  const btn =
    opts.button ??
    (c.contains(document.activeElement) ? document.activeElement : null);
  holding.add(c);
  c.setAttribute("data-dk-hold", "true");
  c.querySelectorAll(".dk-hold-err").forEach((n) => n.remove());
  if (c.tagName === "DIALOG") c.querySelector(".dk-err")?.remove();
  const off = [...c.querySelectorAll(ACTIONS)]
    .filter((x) => x !== btn && !x.contains(btn))
    .map((x) => {
      if (x.tagName === "BUTTON") {
        if (x.disabled) return null;
        x.disabled = true;
        return () => (x.disabled = false);
      }
      if (x.getAttribute("aria-disabled") === "true") return null;
      x.setAttribute("aria-disabled", "true");
      return () => x.removeAttribute("aria-disabled");
    })
    .filter(Boolean);
  const release =
    btn?.getAttribute("aria-busy") === "true" ? () => {} : holdFor(btn);
  btn?.focus?.();

  const stop = (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const key = (e) => {
    const at = document.activeElement;
    if (at && at !== document.body && !c.contains(at)) return;
    if (e.key === "Escape" || e.key === "Tab") stop(e);
  };
  const click = (e) => {
    if (e.target instanceof Node && c.contains(e.target)) stop(e);
  };
  const down = (e) => {
    const t = e.target;
    if (!(t instanceof Node) || btn?.contains(t)) return;
    if (c.contains(t) || c.matches?.(":modal")) e.preventDefault();
  };
  const back = () =>
    setTimeout(() => {
      if (!holding.has(c) || !btn?.isConnected) return;
      reopen();
      if (document.activeElement !== btn) btn.focus?.();
    }, 0);
  const reopen = () => {
    if (c.tagName === "DETAILS" && !c.open) c.open = true;
    else if (c.hasAttribute("popover") && !c.matches(":popover-open"))
      c.showPopover?.();
  };
  const own = c.tagName === "DIALOG" ? { close: c.close } : null;
  if (own) c.close = () => {};
  c.addEventListener("cancel", stop, true);
  c.addEventListener("submit", stop, true);
  c.addEventListener("toggle", reopen);
  c.addEventListener("focusout", back);
  document.addEventListener("keydown", key, true);
  document.addEventListener("mousedown", down, true);
  globalThis.window?.addEventListener?.("click", click, true);

  const done = (shut) => {
    if (!holding.has(c)) return;
    holding.delete(c);
    c.removeAttribute("data-dk-hold");
    c.removeEventListener("cancel", stop, true);
    c.removeEventListener("submit", stop, true);
    c.removeEventListener("toggle", reopen);
    c.removeEventListener("focusout", back);
    document.removeEventListener("keydown", key, true);
    document.removeEventListener("mousedown", down, true);
    globalThis.window?.removeEventListener?.("click", click, true);
    if (own) delete c.close;
    release();
    off.forEach((f) => f());
    if (shut) shutOf(c, opts.value ?? btn?.value ?? "");
  };

  return settleHold(
    work,
    btn,
    done,
    (line) => {
      const foot = c.tagName === "DIALOG" ? c.querySelector(".dk-ft") : null;
      if (foot) {
        line.className = "dk-err";
        foot.before(line);
      } else if (btn) btn.after(line);
      else c.append(line);
    },
    opts,
  );
}

function holdOpener(c, work, opts) {
  const btn = opts.button;
  shutOf(c, opts.value ?? "");
  c.parentNode
    ?.querySelectorAll(":scope > .dk-hold-err")
    .forEach((n) => n.remove());
  const release =
    btn?.getAttribute("aria-busy") === "true" ? () => {} : holdFor(btn);
  btn?.focus?.();
  const shut = () => {
    if (c.tagName === "DETAILS" ? c.open : c.matches?.(":popover-open"))
      shutOf(c, "");
  };
  const key = (e) => {
    if (document.activeElement === btn && e.key === "Escape")
      e.preventDefault();
  };
  c.addEventListener("toggle", shut);
  document.addEventListener("keydown", key, true);
  let held = true;
  const done = () => {
    if (!held) return;
    held = false;
    c.removeEventListener("toggle", shut);
    document.removeEventListener("keydown", key, true);
    release();
  };
  return settleHold(work, btn, done, (line) => c.after(line), opts);
}

function settleHold(work, btn, done, place, opts) {
  if (work == null) {
    const watch =
      btn && typeof MutationObserver === "function"
        ? new MutationObserver(() => {
            if (btn.getAttribute("aria-busy") === "true") return;
            watch.disconnect();
            done(false);
          })
        : null;
    watch?.observe(btn, { attributes: true, attributeFilter: ["aria-busy"] });
    const fromCache = (e) => {
      if (!e.persisted) return;
      window.removeEventListener("pageshow", fromCache);
      watch?.disconnect();
      done(false);
    };
    window.addEventListener("pageshow", fromCache);
    return new Promise(() => {});
  }
  const p = typeof work === "function" ? work() : work;
  return Promise.resolve(p).then(
    (value) => {
      done(true);
      return { ok: true, value };
    },
    (error) => {
      done(false);
      if (opts.error !== false) {
        const line = document.createElement("p");
        line.setAttribute("role", "alert");
        line.className = "dk-hold-err";
        line.textContent = failedLine(error);
        place(line);
      }
      btn?.focus?.();
      return { ok: false, error };
    },
  );
}

function shutOf(c, value) {
  if (c.hasAttribute("popover")) {
    c.dispatchEvent(new CustomEvent("dk-close"));
    if (c.matches?.(":popover-open")) c.hidePopover?.();
  } else if (c.tagName === "DIALOG") c.close(value);
  else if (c.tagName === "DETAILS") {
    c.open = false;
    c.querySelector(":scope > summary")?.focus?.();
  } else c.dispatchEvent(new CustomEvent("dk-close"));
}

export function configureDialog(h) {
  Object.assign(hook, h ?? {});
}

export function dialogWord(key, lang) {
  const l = lang || hook.lang();
  return (
    hook.words?.[l]?.[key] ??
    DIALOG_WORDS[l]?.[key] ??
    hook.words?.en?.[key] ??
    DIALOG_WORDS.en[key] ??
    key
  );
}

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const KIT_SHEET = /(^|\/)(tokens|base|fonts|busy|shell|update-pill)\.css$/;
function reportHtml(frame) {
  const own = !frame && typeof hook.report === "function" && hook.report();
  if (own) return own;
  wireReport();
  return `<button type="button" class="den-btn dk-btn dk-rep" data-dk-report-open>${esc(dialogWord("report"))}</button>`;
}

let reportWired = false;
function wireReport() {
  if (reportWired || typeof document === "undefined") return;
  reportWired = true;
  document.addEventListener("click", (e) => {
    const b = e.target instanceof Element ? e.target.closest("[data-dk-report-open]") : null;
    if (!b) return;
    e.preventDefault();
    void import("./report.js").then((m) => m.openReport({ opener: b }));
  });
}

function ensureCss() {
  if (document.getElementById("dk-css")) return;
  let near = null;
  for (const l of document.querySelectorAll('link[rel="stylesheet"]')) {
    const u = new URL(l.href, location.href);
    if (/(^|\/)dialog\.css$/.test(u.pathname)) return;
    if (!near && KIT_SHEET.test(u.pathname)) near = u;
  }
  const href =
    hook.css ||
    (near ? new URL("dialog.css", near).href.replace(/\?.*$/, "") : null);
  if (!href) return;
  const l = document.createElement("link");
  l.id = "dk-css";
  l.rel = "stylesheet";
  l.href = href;
  document.head.append(l);
}

let seq = 0;

const NAME = /^[A-Za-z_:][-\w:.]*$/;

function attrsOf(o) {
  let s = "";
  for (const [k, v] of Object.entries(o ?? {})) {
    if (!NAME.test(k) || v === false || v == null) continue;
    s += v === true ? ` ${k}` : ` ${k}="${esc(v)}"`;
  }
  return s;
}

const KIT_OWNS = new Set(["aria-label", "title", "class", "style"]);
function ownAttrs(o) {
  return Object.fromEntries(
    Object.entries(o ?? {}).filter(([k]) => !KIT_OWNS.has(k.toLowerCase())),
  );
}

function actionHtml(a) {
  const cls =
    "den-btn dk-btn" +
    (a.kind === "primary"
      ? " primary dk-primary"
      : a.kind === "danger"
        ? " danger dk-danger"
        : "") +
    (a.className ? ` ${a.className}` : "");
  if (a.href != null)
    return `<a class="${esc(cls)}" href="${esc(a.href)}"${attrsOf(a.attrs)}>${esc(a.label)}</a>`;
  const type = a.type === "button" ? "button" : "submit";
  const v = a.value == null ? "" : String(a.value);
  return (
    `<button type="${type}" class="${esc(cls)}"` +
    (v ? ` value="${esc(v)}" data-dk="${esc(v)}"` : "") +
    (type === "submit" && !a.kind ? " formnovalidate" : "") +
    attrsOf(a.attrs) +
    `>${esc(a.label)}</button>`
  );
}

const actionsHtml = (list) => (list ?? []).map(actionHtml).join("");

function idsOf(spec) {
  const id = spec.id || "dk-dlg";
  return {
    id,
    h: spec.ids?.h ?? `${id}-h`,
    m: spec.ids?.m ?? `${id}-m`,
    body: spec.ids?.body ?? `${id}-body`,
    sub: spec.ids?.sub ?? `${id}-sub`,
  };
}

function confirmInner(spec, ids) {
  return (
    `<form class="dk-b" method="dialog">` +
    (spec.title
      ? `<h2 id="${esc(ids.h)}" tabindex="-1">${esc(spec.title)}</h2>`
      : "") +
    (spec.body
      ? `<div class="dk-msg" id="${esc(ids.m)}">${spec.body}</div>`
      : "") +
    (spec.extra ?? "") +
    `<div class="dk-ft">${spec.report ?? ""}${actionsHtml(spec.actions)}</div>` +
    `</form>`
  );
}

const lastIsPrimary = (list) => {
  const all = list ?? [];
  const main = (a) => a.kind === "primary" || a.kind === "danger";
  return [...all.filter((a) => !main(a)), ...all.filter(main)];
};

function panelInner(spec, ids) {
  const close = spec.closeLabel ?? dialogWord("close");
  const shared = spec.form ? true : false;
  const pop = spec.anchored ? true : false;
  const hide = { popovertarget: ids.id, popovertargetaction: "hide" };
  const tag = spec.actions?.length && !shared && !pop ? "form" : "div";
  const plain = (a) => !(a.kind === "primary" || a.kind === "danger" || a.href != null);
  const acts = lastIsPrimary(spec.actions).map((a) => {
    if (!plain(a)) return a;
    if (pop) return { ...a, type: "button", attrs: { ...hide, ...a.attrs } };
    return shared ? { ...a, attrs: { formmethod: "dialog", ...a.attrs } } : a;
  });
  const ownFoot = !spec.actions?.length && !spec.report && !spec.start && /\bdk-ft\b/.test(spec.foot ?? "");
  const foot = ownFoot ? "" : `<${tag} class="dk-ft"${tag === "form" ? ' method="dialog"' : ""}><span class="dk-ft-s" data-dk-start>${spec.report ?? ""}${spec.start ?? ""}</span>${actionsHtml(acts)}</${tag}>`;
  const bodyHtml = `<div class="dk-body" id="${esc(ids.body)}"${attrsOf(spec.bodyAttrs)}>${spec.body ?? ""}</div>` + (spec.foot ?? "");
  return (
    `<div class="dk-hd"><h2 id="${esc(ids.h)}" tabindex="-1">${esc(spec.title ?? "")}</h2>` +
    (spec.subtitle != null
      ? `<span class="dk-sub" id="${esc(ids.sub)}">${esc(spec.subtitle)}</span>`
      : "") +
    `<span class="dk-acts">${actionsHtml(spec.headActions)}` +
    (pop
      ? `<button type="button" class="den-btn dk-btn dk-x" value="close" data-dk="close" aria-label="${esc(close)}" title="${esc(close)}"${attrsOf(hide)}${attrsOf(ownAttrs(spec.closeAttrs))}><span class="dk-x-i" aria-hidden="true">✕</span></button>`
      : `<form class="dk-x-f" method="dialog"><button type="submit" class="den-btn dk-btn dk-x" value="close" data-dk="close" aria-label="${esc(close)}" title="${esc(close)}"${attrsOf(ownAttrs(spec.closeAttrs))}><span class="dk-x-i" aria-hidden="true">✕</span></button></form>`) +
    `</span></div>` +
    (shared
      ? `<form class="dk-frm" id="${esc(spec.form.id ?? `${ids.id}-f`)}" method="${esc(spec.form.method ?? "post")}"${spec.form.action != null ? ` action="${esc(spec.form.action)}"` : ""}>${bodyHtml}${foot}</form>`
      : bodyHtml + foot)
  );
}

export function dialogFrame(spec) {
  const t = document.createElement("template");
  t.innerHTML = dialogHtml({ ...spec, kind: "panel" });
  return t.content.firstElementChild;
}

export function dialogHtml(spec, opts, askIds) {
  if (typeof spec === "string") {
    const s = askSpec(spec, opts, "dk");
    s.ids = { h: askIds?.h, m: askIds?.m };
    s.report = reportHtml();
    return confirmInner(s, idsOf(s));
  }
  const s = spec ?? {};
  const kind = s.kind === "panel" || s.anchored ? "panel" : "confirm";
  const pop = s.anchored ? true : false;
  const size = s.size === "sm" || s.size === "md" ? s.size : pop && s.size !== "lg" ? "sm" : "";
  const ids = idsOf(s);
  const role = s.role ?? (kind === "panel" ? "dialog" : "alertdialog");
  let named = "";
  if (kind === "panel" || s.title) named = ` aria-labelledby="${esc(ids.h)}"`;
  else if (s.label) named = ` aria-label="${esc(s.label)}"`;
  else if (s.body) named = ` aria-labelledby="${esc(ids.m)}"`;
  const described =
    kind === "confirm" && s.title && s.body
      ? ` aria-describedby="${esc(ids.m)}"`
      : "";
  return (
    `<dialog id="${esc(ids.id)}" class="dk-dlg dk-${kind}${kind === "panel" && s.sheet ? " dk-sheet" : ""}${kind === "panel" && size ? ` dk-${size}` : ""}${pop ? " dk-pop" : ""}${s.className ? ` ${esc(s.className)}` : ""}"` +
    ` data-dk-kind="${esc(s.dataKind ?? kind)}" role="${esc(role)}"${named}${described}` +
    attrsOf(s.attrs) +
    (pop ? ' popover="auto"' : "") +
    (s.report ? " data-dk-report" : "") +
    (s.open && !pop ? " open" : "") +
    `>` +
    (kind === "panel" ? panelInner(s, ids) : confirmInner(s, ids)) +
    `</dialog>`
  );
}

export function askSpec(kind, opts, id) {
  const o = opts ?? {};
  const actions = [];
  if (kind !== "tell")
    actions.push({
      label: o.cancelLabel ?? dialogWord("cancel"),
      value: "cancel",
    });
  actions.push({
    label: o.okLabel ?? dialogWord("ok"),
    value: "ok",
    kind: o.danger ? "danger" : "primary",
  });
  return {
    kind: "confirm",
    dataKind: kind,
    role: kind === "text" ? "dialog" : "alertdialog",
    id,
    title: o.title ?? "",
    body: o.message ? `<p class="dk-text">${esc(o.message)}</p>` : "",
    extra:
      kind === "text"
        ? `<input class="dk-in" type="text" data-dk="field" autocomplete="off" spellcheck="false" aria-label="${esc(o.label ?? o.title ?? "")}" value="${esc(o.value ?? "")}">`
        : "",
    actions,
  };
}

export function firstFocus(kind, opts) {
  if (kind === "text") return "field";
  if (kind === "confirm" && opts?.danger) return "cancel";
  return "ok";
}

export function answerOf(kind, ok, text) {
  if (kind === "confirm") return ok;
  if (kind === "text") return ok ? String(text ?? "") : null;
  return undefined;
}

function addReport(d, frame) {
  if (d.hasAttribute("data-dk-report")) return;
  const html = reportHtml(frame);
  if (!html) return;
  d.setAttribute("data-dk-report", "");
  const foot = d.querySelector("[data-dk-start]") ?? d.querySelector("[data-dk-foot]") ?? [...d.querySelectorAll(".dk-ft")].pop();
  if (foot) foot.insertAdjacentHTML("afterbegin", html);
  else d.insertAdjacentHTML("beforeend", `<div class="dk-ft">${html}</div>`);
}

const shownIn = (d) =>
  [...d.querySelectorAll(FOCUSABLE)].filter(
    (el) =>
      !el.disabled &&
      el.tabIndex >= 0 &&
      !el.closest("[hidden]") &&
      (el.offsetWidth || el.offsetHeight || el.getClientRects().length),
  );

function startOf(d, sel) {
  if (sel) return d.querySelector(sel);
  const auto = d.querySelector("[autofocus]");
  if (auto) return auto;
  if (d.classList.contains("dk-panel")) return d.querySelector(".dk-hd h2");
  const field = d.querySelector('[data-dk="field"]');
  if (field) return field;
  if (d.querySelector(".dk-ft .dk-danger"))
    return d.querySelector(".dk-ft .dk-btn:not(.dk-danger):not(.dk-primary)");
  return (
    d.querySelector(".dk-ft .dk-primary") || d.querySelector(".dk-ft .dk-btn")
  );
}

export function mountDialog(target, o = {}) {
  ensureCss();
  let d = target;
  const fromHtml = typeof target === "string";
  if (fromHtml) {
    const tpl = document.createElement("template");
    tpl.innerHTML = target.trim();
    d = tpl.content.firstElementChild;
    if (d.id) document.getElementById(d.id)?.remove();
  }
  if (!d.isConnected) document.body.append(d);
  d.setAttribute("aria-modal", "true");
  const remove = o.remove ?? fromHtml;
  let opener = null;
  let settle = null;
  let gone = false;
  let shown = false;
  let dropping = false;
  const handle = { dialog: d, show, close, destroy, closed: Promise.resolve("") };

  const onSubmit = (e) => {
    const btn = e.submitter ?? null;
    if (!(d.contains(e.target) || (btn && d.contains(btn)))) return;
    if (holding.has(d)) {
      e.preventDefault();
      return;
    }
    if (typeof o.onAction !== "function" || btn?.getAttribute("formmethod") === "dialog") return;
    const value = btn?.value ?? "";
    const p = o.onAction(value, d, btn);
    if (!p || typeof p.then !== "function") return;
    e.preventDefault();
    void holdOpen(d, p, { button: btn, value });
  };
  document.addEventListener("submit", onSubmit, true);

  function close(value = "cancel") {
    if (gone) return;
    if (d.open && typeof d.close === "function") d.close(value);
    else {
      d.removeAttribute("open");
      d.returnValue = value;
      d.dispatchEvent(new Event("close"));
    }
  }

  function show(from) {
    if (gone) return handle;
    addReport(d, o.report === "frame");
    if (!d.open) {
      opener = openerOf(from ?? o.opener);
      d.returnValue = "";
      handle.closed = new Promise((r) => (settle = r));
      shown = true;
      if (typeof d.showModal === "function") d.showModal();
      else d.setAttribute("open", "");
      if (getComputedStyle(d).display === "none") {
        opener = null;
        close("cancel");
        return handle;
      }
    }
    const first = startOf(d, o.focus);
    first?.focus?.();
    if (first?.matches?.('[data-dk="field"]')) first.select?.();
    return handle;
  }

  const onCancel = (e) => {
    e.preventDefault();
    if (!holding.has(d)) close("cancel");
  };
  d.addEventListener("cancel", onCancel);
  const onKey = (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (!holding.has(d)) close("cancel");
      return;
    }
    if (e.key === "Tab") {
      const all = shownIn(d);
      if (!all.length) return;
      const at = document.activeElement;
      const first = all[0];
      const last = all[all.length - 1];
      const inside = all.includes(at);
      if (e.shiftKey && (at === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (at === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    const t = e.target;
    if (
      e.key === "Enter" &&
      t?.matches?.("input:not([type=checkbox]):not([type=radio])")
    ) {
      const main = [...(t.form?.elements ?? [])].find((el) => el.matches(".dk-primary, .dk-danger"));
      if (main) {
        e.preventDefault();
        main.click();
      }
    }
  };
  d.addEventListener("keydown", onKey);
  let torn = false;
  function teardown() {
    if (torn) return;
    torn = true;
    gone = true;
    document.removeEventListener("submit", onSubmit, true);
    d.removeEventListener("cancel", onCancel);
    d.removeEventListener("keydown", onKey);
    d.removeEventListener("close", finish);
    watch?.disconnect();
  }
  function destroy() {
    dropping = true;
    if (shown && !d.open) finish();
    if (!shown) teardown();
  }
  const finish = () => {
    if (!shown || d.open) return;
    shown = false;
    const value = d.returnValue || "cancel";
    o.onClose?.(value, d);
    const s = settle;
    settle = null;
    s?.(value);
    const w = wanted;
    wanted = null;
    if (!(w && focusBack(w))) focusBack(opener);
    opener = null;
    if (remove) {
      teardown();
      d.remove();
    } else if (dropping) teardown();
  };
  d.addEventListener("close", finish);
  const watch =
    typeof MutationObserver === "function"
      ? new MutationObserver(finish)
      : null;
  watch?.observe(d, { attributes: true, attributeFilter: ["open"] });
  if (o.show !== false) show();
  return handle;
}

const POP_EDGE = 16;
const POP_GAP = 4;
const sheetNow = () => globalThis.matchMedia?.("(max-width: 600px)").matches ?? false;

export function mountPop(target, o = {}) {
  ensureCss();
  let d = target;
  if (typeof target === "string") {
    const tpl = document.createElement("template");
    tpl.innerHTML = target.trim();
    d = tpl.content.firstElementChild;
    if (d.id) document.getElementById(d.id)?.remove();
  }
  if (!d.hasAttribute("popover")) d.setAttribute("popover", "auto");
  if (!d.isConnected) document.body.append(d);
  addReport(d);
  const sel = d.id ? `[popovertarget="${CSS.escape(d.id)}"], [aria-controls="${CSS.escape(d.id)}"]` : null;
  const triggers = () => [...new Set([o.trigger, ...(sel ? document.querySelectorAll(sel) : [])].filter(Boolean))];
  for (const t of triggers()) t.setAttribute("aria-expanded", "false");
  let trigger = null;
  let value = "cancel";
  let settle = null;
  const handle = { dialog: d, show, close, place, closed: Promise.resolve("") };
  const isOpen = () => d.matches(":popover-open");

  function place() {
    if (!isOpen()) return;
    if (sheetNow() || !trigger?.isConnected) {
      d.removeAttribute("data-dk-placed");
      return;
    }
    const r = trigger.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    if (r.bottom < 0 || r.top > vh) {
      close("cancel");
      return;
    }
    const below = vh - r.bottom - POP_GAP - POP_EDGE;
    const above = r.top - POP_GAP - POP_EDGE;
    const up = above > below;
    d.style.setProperty("--dk-max", `${Math.max(0, Math.floor(up ? above : below))}px`);
    d.setAttribute("data-dk-placed", up ? "above" : "below");
    const w = d.offsetWidth;
    const h = d.offsetHeight;
    const left = Math.max(POP_EDGE, Math.min(r.right - w, vw - POP_EDGE - w));
    const top = up ? r.top - POP_GAP - h : r.bottom + POP_GAP;
    d.style.setProperty("--dk-left", `${Math.round(left)}px`);
    d.style.setProperty("--dk-top", `${Math.round(top)}px`);
  }

  function focusIn() {
    const body = d.querySelector(".dk-body");
    const first = d.querySelector("[data-pop-focus]") ?? (body ? shownIn(body)[0] : null) ?? d.querySelector(".dk-hd h2");
    first?.focus?.();
  }

  const onScroll = () => place();
  const onClick = (e) => {
    const t = e.target instanceof Element && sel ? e.target.closest(sel) : null;
    if (t) trigger = t;
  };
  document.addEventListener("click", onClick, true);

  const act = (btn) => {
    value = btn.value || "ok";
    if (typeof o.onAction !== "function") return null;
    return o.onAction(value, d, btn);
  };
  d.addEventListener("click", (e) => {
    const btn = e.target instanceof Element ? e.target.closest(".dk-primary, .dk-danger") : null;
    if (!btn || btn.tagName !== "BUTTON" || btn.form || holding.has(d)) return;
    const r = act(btn);
    if (r && typeof r.then === "function") void holdOpen(d, r, { button: btn, value });
    else if (r !== false) close(value);
  });
  const onSubmit = (e) => {
    const btn = e.submitter ?? null;
    if (!btn || !d.contains(btn)) return;
    if (holding.has(d)) {
      e.preventDefault();
      return;
    }
    const r = act(btn);
    if (r && typeof r.then === "function") {
      e.preventDefault();
      void holdOpen(d, r, { button: btn, value });
    } else if (r !== false) close(value);
    else e.preventDefault();
  };
  document.addEventListener("submit", onSubmit, true);

  d.addEventListener("beforetoggle", (e) => {
    if (e.newState !== "open") return;
    value = "cancel";
    trigger = trigger ?? o.trigger ?? triggers()[0] ?? null;
    requestAnimationFrame(place);
  });
  d.addEventListener("toggle", (e) => {
    const open = e.newState === "open";
    if (open === (settle != null)) return;
    for (const t of triggers()) t.setAttribute("aria-expanded", String(open));
    if (open) {
      handle.closed = new Promise((r) => (settle = r));
      place();
      window.addEventListener("scroll", onScroll, { capture: true, passive: true });
      window.addEventListener("resize", onScroll);
      focusIn();
      o.onToggle?.(true, d);
      return;
    }
    window.removeEventListener("scroll", onScroll, { capture: true });
    window.removeEventListener("resize", onScroll);
    const at = document.activeElement;
    if (!at || at === document.body || d.contains(at)) trigger?.focus?.();
    const s = settle;
    settle = null;
    trigger = null;
    o.onToggle?.(false, d);
    o.onClose?.(value, d);
    s?.(value);
  });

  function show(from) {
    trigger = from ?? o.trigger ?? trigger ?? triggers()[0] ?? null;
    if (!isOpen()) d.showPopover();
    return handle;
  }
  function close(v = "cancel") {
    value = v;
    if (isOpen()) d.hidePopover();
  }
  if (o.show) show();
  return handle;
}

const asking = new Set();
export function onAsk(fn) {
  asking.add(fn);
  return () => asking.delete(fn);
}

function open(kind, opts = {}) {
  const id = `dk-q-${++seq}`;
  let text = "";
  const h = mountDialog(dialogHtml(askSpec(kind, opts, id)), {
    opener: opts.opener,
    focus: `[data-dk="${firstFocus(kind, opts)}"]`,
    onClose: (v, d) => {
      text = d.querySelector('[data-dk="field"]')?.value ?? "";
    },
    onAction:
      kind === "confirm" && typeof opts.onAnswer === "function"
        ? (v) => opts.onAnswer(v === "ok")
        : undefined,
    show: false,
  });
  for (const fn of asking) fn(h.dialog);
  h.show(opts.opener);
  return h.closed.then((v) => answerOf(kind, v === "ok", text));
}

export function askConfirm(opts) {
  return open("confirm", opts);
}

export function askText(opts) {
  return open("text", opts);
}

export function tell(opts) {
  return open("tell", opts);
}
