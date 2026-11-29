import { dialogNavHtml, hydrateDialogNav } from "/kit/dialog-nav.js";

const ICONS = {
  profile: "person",
  access:
    '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  devices:
    '<rect x="3" y="5" width="18" height="11" rx="1.5"/><path d="M8 20h8M12 16v4"/>',
  notifications:
    '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
};

const TITLES = {
  profile: "acd.profile",
  access: "acd.access",
  devices: "acd.devices",
  notifications: "acd.notifications",
};

const shell = () => window.denShell;
const t = (k, vars) => shell()?.t?.(k, vars) ?? k;
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

let dn = null;
let building = null;
let panes = null;
let railWas = null;

function markRail(on) {
  const items = [...document.querySelectorAll(".den-ni[data-nav]")];
  if (on && !railWas) {
    railWas = items.filter((a) => a.getAttribute("aria-current") === "page");
    for (const a of items)
      if (a.dataset.nav === "identity") a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
  } else if (!on && railWas) {
    for (const a of items)
      if (railWas.includes(a)) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    railWas = null;
  }
}

function drop() {
  dn?.element.remove();
  dn = null;
  building = null;
}

export function setAccountPanes(next) {
  panes = next && Array.isArray(next.ids) && next.ids.length ? next : null;
}

function ensureCss() {
  if (document.querySelector('link[href$="/kit/dialog-nav.css"]')) return;
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = "/kit/dialog-nav.css";
  document.head.append(l);
}

function profileStub(body) {
  const id = shell()?.getState?.()?.identity ?? {};
  const gh = id.kind === "github" ? id : (id.owner ?? null);
  const row = (k, v) =>
    `<div class="dn-kv"><span>${esc(k)}</span><span>${esc(v)}</span></div>`;
  body.innerHTML = gh?.login
    ? (gh.name ? row(t("acd.name"), gh.name) : "") +
      row(t("acd.login"), "@" + gh.login) +
      (gh.role ? row(t("acd.role"), gh.role) : "")
    : row(t("acd.name"), t("acd.local"));
}

async function build() {
  const use = panes;
  const ids = use?.ids ?? ["profile"];
  ensureCss();
  const lang = shell()?.lang?.() ?? document.documentElement.lang ?? "en";
  const here = new URL(location.href);
  here.searchParams.delete("account");
  const wrap = document.createElement("div");
  wrap.innerHTML = dialogNavHtml({
    id: "den-account",
    kind: "account",
    param: "account",
    title: t("acd.title"),
    href: here.pathname + here.search,
    shown: false,
    lang,
    groups: [
      {
        label: t("acd.group"),
        panes: ids.map((id) => ({
          id,
          title: TITLES[id] ? t(TITLES[id]) : id,
          icon: ICONS[id],
          desc: id === "profile" && !use ? t("acd.profileD") : undefined,
          lazy: true,
        })),
      },
    ],
    cross: { href: "/settings" },
    foot: use?.foot ?? [],
  });
  const dialog = wrap.firstElementChild;
  dialog.setAttribute("data-set-scope", "");
  document.body.append(dialog);
  const api = hydrateDialogNav(dialog, {
    lang,
    load: (pane, body) =>
      use ? use.load(pane, body, { t, shell: shell() }) : profileStub(body),
    onClose: () => {
      markRail(false);
      if (dn && dn.uses !== panes) drop();
    },
  });
  api.uses = use;
  return api;
}

export async function openAccount(pane, from) {
  if (dn && dn.uses !== panes && !dn.element.open) drop();
  building ??= build();
  dn ??= await building;
  markRail(true);
  dn?.open(pane || null, null, from ?? null);
  return dn;
}
