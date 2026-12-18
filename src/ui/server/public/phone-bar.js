import { st, t } from "/agents-core.js";

export const phoneBarHooks = { setBy: null, start: null };

const BY = ["need", "project", "mine", "group"];
let needs = 0;
let on = false;

export function setPhoneNeeds(n) {
  needs = n;
  paintPhoneBar();
}

function subLine() {
  const by = t(`ag.bar.by.${st.by}`);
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
  const sync = () => btn.setAttribute("aria-expanded", String(!!document.getElementById("den-pop-menu")));
  sync();
}

function wire(top) {
  top.querySelector("[data-phone-title]").addEventListener("click", (e) => {
    const b = e.currentTarget;
    menuFor(
      b,
      t("ag.by.label"),
      BY.map((k) => ({
        label: t(`ag.by.${k}`),
        key: k,
        checked: st.by === k,
        onSelect: () => phoneBarHooks.setBy?.(k),
      })),
    );
  });
  top.querySelector("[data-phone-add]").addEventListener("click", (e) => {
    menuFor(e.currentTarget, t("ag.bar.addLabel"), [
      { label: t("ag.bar.start"), key: "start", onSelect: () => phoneBarHooks.start?.(false) },
      { label: t("ag.bar.import"), key: "import", onSelect: () => phoneBarHooks.start?.(true) },
    ]);
  });
}

export function paintPhoneBar(show = on) {
  on = show;
  document.body.toggleAttribute("data-phone-bar", on);
  if (!on) return;
  const top = document.querySelector("#den-shell .den-top");
  if (!top) return;
  if (!top.querySelector("[data-phone-title]")) {
    make(top);
    if (!top.querySelector("[data-phone-title]")) return;
    wire(top);
  }
  const title = top.querySelector("[data-phone-title]");
  title.dataset.by = st.by;
  title.querySelector("b").textContent = t("ag.title");
  title.querySelector("span").textContent = subLine();
  title.setAttribute("aria-label", `${t("ag.title")}, ${subLine().replace(" ▾", "")}`);
  const add = top.querySelector("[data-phone-add]");
  add.setAttribute("aria-label", t("ag.bar.addLabel"));
}
