import { fullWindow } from "/kit/full-window.js";
import { esc, t } from "/agents-core.js";

function paintButtons(v) {
  for (const b of document.querySelectorAll('[data-act="full"]')) {
    b.setAttribute("aria-pressed", String(v));
    b.textContent = t(v ? "ag.fullExit" : "ag.full");
    b.title = t(v ? "ag.fullExitTip" : "ag.fullTip");
  }
}

const full = fullWindow({
  attr: "data-agents-full",
  store: "den.agents.full",
  available: () => Boolean(document.querySelector("#agr .pane")),
  onShow: paintButtons,
});

export function fullButtonHtml() {
  const v = full.on();
  return `<button type="button" class="den-btn sm" data-act="full" aria-pressed="${v}" aria-keyshortcuts="F" title="${esc(t(v ? "ag.fullExitTip" : "ag.fullTip"))}">${esc(t(v ? "ag.fullExit" : "ag.full"))}</button>`;
}

document.addEventListener(
  "click",
  (e) => {
    const b =
      e.target instanceof Element && e.target.closest('[data-act="full"]');
    if (!b) return;
    e.stopPropagation();
    full.set(!full.on());
  },
  true,
);
new MutationObserver(full.sync).observe(
  document.getElementById("agr") ?? document.body,
  { childList: true, subtree: true },
);
full.sync();
