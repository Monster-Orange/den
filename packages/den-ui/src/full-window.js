const FIELD =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const MENU = '[role="listbox"]:not([hidden]), [role="menu"]:not([hidden])';

function elsewhere(e) {
  const el = e.target instanceof Element ? e.target : null;
  if (el?.closest(FIELD) || el?.closest(MENU)) return true;
  return Boolean(document.querySelector("dialog[open], :popover-open"));
}

export function fullWindow(options) {
  const {
    attr = "data-den-full",
    store,
    param = "focus",
    available = () => true,
    onShow,
  } = options;
  const root = document.documentElement;
  let pushed = false;

  const on = () => root.hasAttribute(attr);
  const inUrl = () => new URLSearchParams(location.search).get(param) === "1";

  const kept = () => {
    try {
      return localStorage.getItem(store) === "1";
    } catch {
      return false;
    }
  };

  const keep = (v) => {
    try {
      if (v) localStorage.setItem(store, "1");
      else localStorage.removeItem(store);
    } catch {
      return;
    }
  };

  const urlWith = (v) => {
    const u = new URL(location.href);
    if (v) u.searchParams.set(param, "1");
    else u.searchParams.delete(param);
    const s = u.searchParams.toString().replace(/%2C/gi, ",");
    return u.pathname + (s ? `?${s}` : "") + u.hash;
  };

  const show = (v) => {
    root.toggleAttribute(attr, v);
    onShow?.(v);
    window.dispatchEvent(new Event("resize"));
  };

  const set = (v) => {
    if (v === on() || (v && !available())) return;
    keep(v);
    if (v) {
      history.pushState({ denFull: attr }, "", urlWith(true));
      pushed = true;
    } else if (pushed && history.state?.denFull === attr) {
      pushed = false;
      history.back();
      return;
    } else history.replaceState(history.state, "", urlWith(false));
    show(v);
  };

  const sync = () => {
    const want = available() && (inUrl() || kept());
    if (want) keep(true);
    if (want !== on()) show(want);
  };

  const popped = () => {
    if (!available()) return;
    keep(inUrl());
    if (inUrl() !== on()) show(inUrl());
  };

  const key = (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (elsewhere(e)) return;
    if (e.key === "Escape" && on()) {
      e.preventDefault();
      set(false);
    } else if ((e.key === "f" || e.key === "F") && (available() || on())) {
      e.preventDefault();
      set(!on());
    }
  };

  window.addEventListener("popstate", popped);
  window.addEventListener("keydown", key);

  return {
    on,
    set,
    sync,
    destroy() {
      window.removeEventListener("popstate", popped);
      window.removeEventListener("keydown", key);
    },
  };
}
