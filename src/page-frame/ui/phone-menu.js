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
.den-phone-menu{padding:0 0 4px;border-bottom:1px solid var(--border);margin-bottom:6px}
.den-phone-item{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;box-sizing:border-box;text-align:left;background:none;border:0;padding:6px 10px;border-radius:var(--radius-button);cursor:pointer;color:var(--muted);font:inherit;-webkit-tap-highlight-color:transparent}
.den-phone-item:hover,.den-phone-item:active,.den-phone-item:focus-visible{background:var(--sunken);color:var(--text)}
.den-phone-item svg{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.den-phone-item kbd{display:none}
.den-phone-wrap{display:block;padding:0;margin:0;border:0;background:none}
.den-phone-menubtn{position:relative}
.den-phone-menubtn [data-health-mark]{position:absolute;top:-4px;right:-4px;width:16px;height:16px;border-radius:50%;background:var(--bad);color:var(--surface);font:700 11px/16px var(--sans);text-align:center;font-style:normal;box-shadow:0 0 0 2px var(--bg)}
`;

const PHONE = "(pointer: coarse) and (max-width: 480px)";
let menuLabel = null;
let kitClass = "";

function groupHtml() {
  const item = (k, label, extra = "") =>
    `<button type="button" class="den-phone-item" data-phone-item="${k}"${extra}>${ICONS[k]}<span data-phone-label>${label}</span></button>`;
  return (
    '<div class="den-phone-menu" data-phone-menu role="group">' +
    item("search", t("phm.search")) +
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

function paintHealth(on = true) {
  const chip = document.getElementById("den-status");
  const bad = on && !!chip?.classList.contains("bad");
  const n = Number(chip?.dataset.problems) || 0;
  const menu = document.getElementById("den-menu-btn");
  if (menu) {
    menu.classList.toggle("den-phone-menubtn", on);
    if (on && menuLabel === null)
      menuLabel = menu.getAttribute("aria-label") || t("phm.menu");
    const mark = menu.querySelector("[data-health-mark]");
    if (bad && !mark)
      menu.insertAdjacentHTML(
        "beforeend",
        '<i data-health-mark aria-hidden="true">!</i>',
      );
    else if (!bad && mark) mark.remove();
    if (menuLabel !== null)
      menu.setAttribute("aria-label", bad ? t("phm.menuBad") : menuLabel);
    if (!on) menuLabel = null;
  }
  const label = document.querySelector(
    '[data-phone-item="health"] [data-phone-label]',
  );
  if (!label) return;
  const next = bad
    ? t(n === 1 ? "phm.healthBadOne" : "phm.healthBadMany", { n })
    : t("phm.health");
  if (label.textContent !== next) label.textContent = next;
}

function takeReport(nav) {
  const g = nav.querySelector("[data-phone-menu]");
  const wrap = nav.querySelector(".den-rail-foot .den-rb-drawer");
  if (!g || !wrap) return;
  wrap.classList.remove("den-rb-foot");
  wrap.classList.add("den-phone-wrap");
  const btn = wrap.querySelector("[data-den-report]");
  if (btn) {
    kitClass = btn.className;
    btn.classList.remove("den-rb", "den-rb-in");
    btn.classList.add("den-phone-item");
    btn.dataset.phoneItem = "report";
  }
  g.querySelector('[data-phone-item="search"]')?.after(wrap);
}

function giveBackReport(nav) {
  const wrap = nav.querySelector("[data-phone-menu] .den-rb-drawer");
  const foot = nav.querySelector(".den-rail-foot");
  if (!wrap || !foot) return;
  wrap.classList.remove("den-phone-wrap");
  wrap.classList.add("den-rb-foot");
  const btn = wrap.querySelector("[data-den-report]");
  if (btn) {
    btn.className = kitClass;
    delete btn.dataset.phoneItem;
  }
  foot.append(wrap);
}

function ensure(nav) {
  if (!matchMedia(PHONE).matches) return false;
  if (!nav.querySelector("[data-phone-menu]")) {
    nav.insertAdjacentHTML("afterbegin", groupHtml());
    const g = nav.querySelector("[data-phone-menu]");
    g.addEventListener("click", (e) => {
      const b = e.target.closest?.("[data-phone-item]");
      if (!b) return;
      const k = b.dataset.phoneItem;
      if (k === "appearance" || k === "report") return;
      closeDrawer();
      if (k === "search") document.getElementById("den-search")?.click();
      if (k === "health") document.getElementById("den-status")?.click();
    });
    wireAppearance(g.querySelector('[data-phone-item="appearance"]'));
  }
  takeReport(nav);
  return true;
}

function sync(nav) {
  const on = ensure(nav);
  if (!on) {
    giveBackReport(nav);
    nav.querySelector("[data-phone-menu]")?.remove();
  }
  paintHealth(on);
}

export function initPhoneMenu() {
  const nav = document.querySelector("#den-shell .den-rail");
  if (!nav) return;
  document.head.insertAdjacentHTML(
    "beforeend",
    `<style data-phone-menu-css>${CSS}</style>`,
  );
  const mq = matchMedia(PHONE);
  const run = () => sync(nav);
  mq.addEventListener?.("change", run);
  new MutationObserver(run).observe(nav, { childList: true, subtree: true });
  const chip = document.getElementById("den-status");
  if (chip)
    new MutationObserver(() => paintHealth(mq.matches)).observe(chip, {
      attributes: true,
      attributeFilter: ["class"],
      childList: true,
      subtree: true,
    });
  run();
}
