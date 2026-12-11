import { esc, t } from "/agents-core.js";

const KEEP = "den.agents.full";
const root = document.documentElement;
const FIELD =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const open = () => Boolean(document.querySelector("#agr .pane"));
const inUrl = () =>
  new URLSearchParams(location.search).get("focus") === "1";
const kept = () => {
  try {
    return localStorage.getItem(KEEP) === "1";
  } catch {
    return false;
  }
};
const on = () => root.hasAttribute("data-agents-full");

function keep(v) {
  try {
    if (v) localStorage.setItem(KEEP, "1");
    else localStorage.removeItem(KEEP);
  } catch {
    return;
  }
}

function urlWith(v) {
  const u = new URL(location.href);
  if (v) u.searchParams.set("focus", "1");
  else u.searchParams.delete("focus");
  const s = u.searchParams.toString().replace(/%2C/gi, ",");
  return u.pathname + (s ? `?${s}` : "") + u.hash;
}

function show(v) {
  root.toggleAttribute("data-agents-full", v);
  for (const b of document.querySelectorAll('[data-act="full"]')) {
    b.setAttribute("aria-pressed", String(v));
    b.textContent = t(v ? "ag.fullExit" : "ag.full");
    b.title = t(v ? "ag.fullExitTip" : "ag.fullTip");
  }
  window.dispatchEvent(new Event("resize"));
}

let pushed = false;
function set(v) {
  if (v === on()) return;
  keep(v);
  if (v) {
    history.pushState({ agentsFull: true }, "", urlWith(true));
    pushed = true;
  } else if (pushed && history.state?.agentsFull) {
    pushed = false;
    history.back();
    return;
  } else history.replaceState(history.state, "", urlWith(false));
  show(v);
}

export function fullButtonHtml() {
  const v = on();
  return `<button type="button" class="den-btn sm" data-act="full" aria-pressed="${v}" aria-keyshortcuts="F" title="${esc(t(v ? "ag.fullExitTip" : "ag.fullTip"))}">${esc(t(v ? "ag.fullExit" : "ag.full"))}</button>`;
}

const elsewhere = (e) => {
  const el = e.target instanceof Element ? e.target : null;
  if (
    el?.closest(FIELD) ||
    el?.closest('[role="listbox"]:not([hidden]), [role="menu"]:not([hidden])')
  )
    return true;
  return Boolean(document.querySelector("dialog[open], :popover-open"));
};

function sync() {
  const want = open() && (inUrl() || kept());
  if (want) keep(true);
  if (want !== on()) show(want);
}

window.addEventListener("popstate", () => {
  if (!open()) return;
  keep(inUrl());
  if (inUrl() !== on()) show(inUrl());
});
document.addEventListener(
  "click",
  (e) => {
    const b = e.target instanceof Element && e.target.closest('[data-act="full"]');
    if (!b) return;
    e.stopPropagation();
    set(!on());
  },
  true,
);
window.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || elsewhere(e))
    return;
  if (e.key === "Escape" && on()) {
    e.preventDefault();
    set(false);
  } else if ((e.key === "f" || e.key === "F") && (open() || on())) {
    e.preventDefault();
    set(!on());
  }
});
new MutationObserver(sync).observe(document.body, {
  childList: true,
  subtree: true,
});
sync();
