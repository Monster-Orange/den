import { st, t } from "/agents-core.js";
import { groupsOffered } from "/agent-groups.js";

export const phoneBarHooks = { setBy: null, start: null };

const BY = ["need", "project", "mine", "group"];
const HIDE = [
  ".den-brand",
  ".den-scope",
  ".den-search",
  ".den-end",
  "[data-den-report]",
  "#version-pill",
  ".den-user",
  ".den-chipfold",
];
const KITBTN = [".den-bell", "#den-menu-btn"];

const offered = () =>
  BY.filter((k) => k !== "group" || groupsOffered(st.groupsRead));
const shownBy = () => (offered().includes(st.by) ? st.by : "need");

function tag(top, on) {
  top.classList.toggle("den-phone-bar", on);
  top.querySelector(".den-left")?.classList.toggle("den-phone-left", on);
  for (const sel of HIDE)
    for (const el of top.querySelectorAll(sel))
      el.classList.toggle("den-phone-hidden", on);
  for (const sel of KITBTN)
    for (const el of top.querySelectorAll(sel))
      el.classList.toggle("den-phone-kitbtn", on);
}
let needs = 0;
let on = false;

export function setPhoneNeeds(n) {
  needs = n;
  paintPhoneBar();
}

function subLine() {
  const by = t(`ag.bar.by.${shownBy()}`);
  if (needs <= 0) return `${by} ▾`;
  const w = t(needs === 1 ? "ag.sub.needsOne" : "ag.sub.needs", { n: needs });
  return `${w} · ${by} ▾`;
}

function make(top) {
  const left = top.querySelector(".den-left");
  const chips = top.querySelector(".den-chips");
  if (!left || !chips) return;
  left.insertAdjacentHTML(
    "beforeend",
    '<button type="button" class="den-phone-title" data-phone-title aria-haspopup="menu" aria-expanded="false"><b></b><span></span></button>',
  );
  chips.insertAdjacentHTML(
    "beforeend",
    '<button type="button" class="den-ib den-phone-add" data-phone-add aria-haspopup="menu" aria-expanded="false">+</button>',
  );
}

function menuFor(btn, label, items) {
  window.denShell?.openMenu?.(btn, { label, items });
  const sync = () =>
    btn.setAttribute(
      "aria-expanded",
      String(!!document.getElementById("den-pop-menu")),
    );
  sync();
}

function wire(top) {
  top.querySelector("[data-phone-title]").addEventListener("click", (e) => {
    const b = e.currentTarget;
    menuFor(
      b,
      t("ag.by.label"),
      offered().map((k) => ({
        label: t(`ag.by.${k}`),
        key: k,
        checked: shownBy() === k,
        onSelect: () => phoneBarHooks.setBy?.(k),
      })),
    );
  });
  top.querySelector("[data-phone-add]").addEventListener("click", (e) => {
    menuFor(e.currentTarget, t("ag.bar.addLabel"), [
      {
        label: t("ag.bar.start"),
        key: "start",
        onSelect: () => phoneBarHooks.start?.(false),
      },
      {
        label: t("ag.import"),
        key: "import",
        onSelect: () => phoneBarHooks.start?.(true),
      },
    ]);
  });
}

const seen = new WeakSet();

export function paintPhoneBar(show = on) {
  on = show;
  document.body.toggleAttribute("data-phone-bar", on);
  if (!on) {
    const t0 = document.querySelector("#den-shell .den-top");
    if (t0) tag(t0, false);
    return;
  }
  const top = document.querySelector("#den-shell .den-top");
  if (!top) return;
  tag(top, true);
  if (!seen.has(top)) {
    seen.add(top);
    new MutationObserver(() =>
      tag(top, on && document.body.hasAttribute("data-phone-bar")),
    ).observe(top, { childList: true, subtree: true });
  }
  if (!top.querySelector("[data-phone-title]")) {
    make(top);
    if (!top.querySelector("[data-phone-title]")) return;
    wire(top);
  }
  const title = top.querySelector("[data-phone-title]");
  title.dataset.by = shownBy();
  title.querySelector("b").textContent = t("ag.title");
  title.querySelector("span").textContent = subLine();
  title.setAttribute(
    "aria-label",
    `${t("ag.title")}, ${subLine().replace(" ▾", "")}`,
  );
  const add = top.querySelector("[data-phone-add]");
  add.setAttribute("aria-label", t("ag.bar.addLabel"));
}
