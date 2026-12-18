import { wireAppearance } from "/appearance.js";

const t = (key, vars) => window.denShell?.t?.(key, vars) ?? key;
const svg = (d) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  search: svg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'),
  report: svg('<path d="M4 5h16v11H9l-5 4z"/><path d="M12 8v4M12 14.5v.01"/>'),
  appearance: svg(
    '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
  ),
  health: svg('<path d="M3 12h4l2-6 4 12 2-6h6"/>'),
};

const CSS = `
.den-phone-menu{display:none}
@media (min-width:481px){.den-phone-gh{padding-top:2px}}
@media (pointer:coarse) and (max-width:480px){
.den-phone-menu{display:block;padding:8px 8px 4px;border-bottom:1px solid var(--border);margin-bottom:6px}
.den-phone-item{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;box-sizing:border-box;text-align:left;background:none;border:0;padding:6px 10px;border-radius:var(--radius-button);cursor:pointer;color:var(--muted);font:inherit;-webkit-tap-highlight-color:transparent}
.den-phone-item:hover,.den-phone-item:active,.den-phone-item:focus-visible{background:var(--sunken);color:var(--text)}
.den-phone-item svg{width:18px;height:18px;flex:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.den-rb-drawer{display:none}
.den-phone-menubtn{position:relative}
.den-phone-menubtn [data-health-mark]{position:absolute;top:4px;right:4px;width:16px;height:16px;border-radius:50%;background:var(--bad);color:var(--surface);font:700 11px/16px var(--sans);text-align:center;font-style:normal;box-shadow:0 0 0 2px var(--bg)}
}`;

function reportWord() {
  return (
    document
      .querySelector("#den-shell .den-top [data-den-report] span")
      ?.textContent?.trim() || "Report a problem"
  );
}

function groupHtml() {
  const item = (k, label, extra = "") =>
    `<button type="button" class="den-phone-item" data-phone-item="${k}"${extra}>${ICONS[k]}<span data-phone-label>${label}</span></button>`;
  return (
    '<div class="den-phone-menu" data-phone-menu role="group">' +
    item("search", t("phm.search")) +
    item("report", reportWord(), " data-den-report") +
    item(
      "appearance",
      t("phm.appearance"),
      ' aria-haspopup="menu" aria-expanded="false"',
    ) +
    item("health", t("phm.health")) +
    "</div>"
  );
}

function closeDrawer() {
  document.querySelector(".den-scrim")?.click();
}

function paintHealth() {
  const chip = document.getElementById("den-status");
  const bad = !!chip?.classList.contains("bad");
  const n = Number(chip?.dataset.problems) || 0;
  const menu = document.getElementById("den-menu-btn");
  menu?.classList.add("den-phone-menubtn");
  if (menu && !menu.dataset.phoneMenuLabel)
    menu.dataset.phoneMenuLabel =
      menu.getAttribute("aria-label") || t("phm.menu");
  const mark = menu?.querySelector("[data-health-mark]");
  if (menu && bad && !mark)
    menu.insertAdjacentHTML(
      "beforeend",
      '<i data-health-mark aria-hidden="true">!</i>',
    );
  else if (menu && !bad && mark) mark.remove();
  menu?.setAttribute(
    "aria-label",
    bad ? t("phm.menuBad") : menu.dataset.phoneMenuLabel,
  );
  const label = document.querySelector(
    '[data-phone-item="health"] [data-phone-label]',
  );
  if (!label) return;
  label.textContent = bad
    ? t(n === 1 ? "phm.healthBadOne" : "phm.healthBadMany", { n })
    : t("phm.health");
}

function ensure(nav) {
  if (nav.querySelector("[data-phone-menu]")) return;
  nav.insertAdjacentHTML("afterbegin", groupHtml());
  nav.querySelector(".den-gh")?.classList.add("den-phone-gh");
  const g = nav.querySelector("[data-phone-menu]");
  g.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-phone-item]");
    if (!b) return;
    const k = b.dataset.phoneItem;
    if (k === "appearance") return;
    closeDrawer();
    if (k === "search") document.getElementById("den-search")?.click();
    if (k === "health") document.getElementById("den-status")?.click();
  });
  wireAppearance(g.querySelector('[data-phone-item="appearance"]'));
  paintHealth();
}

export function initPhoneMenu() {
  const nav = document.querySelector("#den-shell .den-rail");
  if (!nav) return;
  document.head.insertAdjacentHTML(
    "beforeend",
    `<style data-phone-menu-css>${CSS}</style>`,
  );
  ensure(nav);
  new MutationObserver(() => ensure(nav)).observe(nav, { childList: true });
  const chip = document.getElementById("den-status");
  if (chip)
    new MutationObserver(paintHealth).observe(chip, {
      attributes: true,
      attributeFilter: ["class"],
      childList: true,
      subtree: true,
    });
  paintHealth();
}
