import { icon } from "./icons.js";
import { esc, kitT } from "./strings.js";

const WHAT = ["open", "waiting", "down", "running"];

const langOf = (lang) => lang || "en";

export function foldToggleHtml(o = {}) {
  const lang = langOf(o.lang);
  const pressed = o.pressed !== false;
  const controls = o.controls ? ` aria-controls="${esc(o.controls)}"` : "";
  return (
    `<button type="button" class="den-fold" aria-pressed="${pressed}"` +
    `${controls} data-den-fold>${icon("panel")}` +
    `<span class="den-fold-word">${esc(kitT(lang, "kit.fold.panel"))}</span>` +
    "</button>"
  );
}

function countHtml(n, what, lang) {
  const count = Math.max(0, Math.floor(Number(n) || 0));
  if (!count) return "";
  const kind = WHAT.includes(what) ? what : "open";
  const seen = count > 99 ? "99+" : String(count);
  const heard = kitT(lang, `kit.badge.${kind}`, { n: count });
  return (
    `<span class="den-strip-n" data-den-strip-n>` +
    `<span aria-hidden="true">${esc(seen)}</span>` +
    `<span class="den-strip-sr">${esc(heard)}</span></span>`
  );
}

export function edgeStripHtml(o = {}) {
  const lang = langOf(o.lang);
  const show = esc(kitT(lang, "kit.fold.show"));
  const controls = o.controls ? ` aria-controls="${esc(o.controls)}"` : "";
  return (
    `<div class="den-strip" role="complementary"` +
    ` aria-label="${esc(kitT(lang, "kit.fold.hidden"))}" data-den-strip>` +
    `<button type="button" class="den-strip-show" aria-label="${show}"` +
    ` title="${show}"${controls} data-den-strip-show>${icon("panelShow")}` +
    `</button>${countHtml(o.count, o.what, lang)}</div>`
  );
}

export function hydrateFoldToggle(btn, opts = {}) {
  const read = () => btn?.getAttribute("aria-pressed") === "true";
  const set = (on) => btn?.setAttribute("aria-pressed", String(Boolean(on)));
  const onClick = () => {
    const next = !read();
    set(next);
    opts.onToggle?.(next);
  };
  btn?.addEventListener("click", onClick);
  return {
    set,
    pressed: read,
    destroy() {
      btn?.removeEventListener("click", onClick);
    },
  };
}

const shown = (el) =>
  Boolean(el && el.isConnected && el.getClientRects().length > 0);

export function hydrateEdgeStrip(strip, opts = {}) {
  const btn = strip?.querySelector("[data-den-strip-show]");
  const lang = () =>
    opts.lang ||
    strip?.closest("[lang]")?.getAttribute("lang")?.slice(0, 2) ||
    "en";

  function returnFocus() {
    const a = document.activeElement;
    const lost = !a || a === document.body || (strip.contains(a) && !shown(a));
    if (!lost) return;
    const id = btn?.getAttribute("aria-controls");
    const toggle = id
      ? document.querySelector(
          `[data-den-fold][aria-controls="${CSS.escape(id)}"]`,
        )
      : null;
    if (shown(toggle)) return toggle.focus({ preventScroll: true });
    const panel = id ? document.getElementById(id) : null;
    if (shown(panel) && panel.tabIndex >= 0)
      panel.focus({ preventScroll: true });
  }

  const onClick = () => {
    opts.onShow?.();
    returnFocus();
  };
  btn?.addEventListener("click", onClick);

  return {
    setCount(n, what) {
      if (!strip) return;
      strip.querySelector("[data-den-strip-n]")?.remove();
      const html = countHtml(n, what, lang());
      if (html) strip.insertAdjacentHTML("beforeend", html);
    },
    destroy() {
      btn?.removeEventListener("click", onClick);
    },
  };
}
