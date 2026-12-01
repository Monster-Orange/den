import { dialogNavHtml, mountDialogNav } from "/kit/dialog-nav.js";
import { localizeRow, settingRows, settingsCtx } from "/settings-page.js";
import {
  appearanceState,
  ensureAppearance,
  setAppearance,
} from "/appearance.js";
import { registerDenSettings } from "./settings-registry.js";
import { ACCOUNT_GROUPS, ACCOUNT_PANES } from "./account-rows.js";

const ICONS = {
  profile:
    '<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  appearance:
    '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor"/>',
  editor: '<path d="M4 6h16M4 12h10M4 18h7"/><path d="M15 17l3-3-3-3"/>',
  navigation:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  graph:
    '<circle cx="6" cy="6" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M7.5 7.5l3.5 8.5M16.5 7.5L13 16M8 6h8"/>',
  alerts:
    '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  agents:
    '<rect x="5" y="7" width="14" height="11" rx="2"/><path d="M12 3v4M9 12h.01M15 12h.01"/>',
};

const TITLE = {
  profile: "acd.profile",
  appearance: "setc.appearance",
  editor: "setc.editor",
  navigation: "setc.navigation",
  graph: "setc.graph",
  alerts: "setc.notifications",
  agents: "acd.agentsTab",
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

let setup = null;
function ready() {
  setup ??= (async () => {
    const sh = shell();
    registerDenSettings(sh);
    const { ctx, getJson } = settingsCtx({
      shell: sh,
      appearance: { appearanceState, ensureAppearance, setAppearance },
    });
    const [data, appearance] = await Promise.all([
      getJson("/api/settings").catch(() => null),
      ensureAppearance().catch(() => ({})),
    ]);
    if (!data) throw new Error(t("acd.loadFailed"));
    ctx.data = data;
    ctx.appearance = appearance;
    return ctx;
  })();
  setup.catch(() => {
    setup = null;
  });
  return setup;
}

function rowsOf(pane) {
  const sh = shell();
  return sh
    .settings()
    .filter((r) => r.account === pane)
    .map((r) => localizeRow(r, sh.tr))
    .sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

function drawProfile(body) {
  const who = shell()?.accountWho?.() ?? null;
  const kv = (k, v) =>
    `<div class="set-row"><div class="row"><span class="l">${esc(k)}</span><div class="ctl"><output class="set-ro">${esc(v)}</output></div></div></div>`;
  const lines =
    who && who.login
      ? (who.name ? kv(t("acd.name"), who.name) : "") +
        kv(t("acd.login"), "@" + who.login) +
        (who.role ? kv(t("acd.role"), who.role) : "")
      : kv(t("acd.name"), t("acd.local"));
  body.innerHTML =
    `<div class="acct-rows">${lines}` +
    `<div class="set-row"><div class="row"><span class="l">${esc(t("acd.browser"))}</span>` +
    `<div class="ctl" data-acct-session></div></div></div></div>`;
  const host = body.querySelector("[data-acct-session]");
  const draw = (signedIn) => {
    host.innerHTML = signedIn
      ? `<output class="set-ro">${esc(t("set.ui.signedIn"))}</output> ` +
        `<button type="button" class="den-btn" data-acct-signout>${esc(t("set.ui.signOut"))}</button>`
      : `<output class="set-ro">${esc(t("set.ui.notSignedIn"))}</output> ` +
        `<button type="button" class="den-btn primary" data-acct-signin>${esc(t("set.ui.signIn"))}</button>`;
    host
      .querySelector("[data-acct-signin]")
      ?.addEventListener("click", () =>
        location.assign(
          "/signin?again=1&next=" +
            encodeURIComponent(location.pathname + location.search),
        ),
      );
    host
      .querySelector("[data-acct-signout]")
      ?.addEventListener("click", (e) => {
        const sh = shell();
        const button = e.currentTarget;
        const run = (headers) =>
          sh.api("POST", "/api/session/logout", {}, { headers });
        Promise.resolve(
          sh.busyAction
            ? sh.busyAction("save", run, { button, toastFast: false })
            : run({}),
        )
          .then((ok) => ok !== null && draw(false))
          .catch(() => {});
      });
  };
  return fetch("/api/session", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((b) => draw(b?.signedIn === true))
    .catch(() => draw(false));
}

async function drawRows(pane, body) {
  const ctx = await ready();
  const rows = rowsOf(pane);
  const redraw = () => {
    body.innerHTML = `<div class="acct-rows">${rows.map(kit.drawRow).join("")}</div>`;
    for (const r of rows) kit.wireRow(r);
  };
  const kit = settingRows(ctx, {
    redraw,
    tag: () => "",
    wsName: (s) => s,
  });
  redraw();
}

function load(pane, body) {
  return pane === "profile" ? drawProfile(body) : drawRows(pane, body);
}

function ensureCss() {
  for (const href of ["/kit/dialog-nav.css", "/settings/ui/settings-rows.css"])
    if (!document.querySelector(`link[href="${href}"]`)) {
      const l = document.createElement("link");
      l.rel = "stylesheet";
      l.href = href;
      document.head.append(l);
    }
}

function html() {
  const here = new URL(location.href);
  here.searchParams.delete("account");
  return dialogNavHtml({
    id: "dn-account",
    title: t("acd.title"),
    param: "account",
    as: "dialog",
    base: here.pathname + here.search,
    closeHref: here.pathname + here.search,
    panes: ACCOUNT_PANES.map((id) => ({
      id,
      title: t(TITLE[id]),
      group: t(ACCOUNT_GROUPS[id]),
      icon: ICONS[id],
      desc: id === "profile" ? esc(t("acd.profileD")) : undefined,
      terms:
        id === "profile"
          ? ""
          : rowsOf(id)
              .map((r) => r.label)
              .join(" "),
    })),
    foot: `<a href="/?settings=general" data-settings-open>${esc(t("n.settings"))} ↗</a>`,
    words: {
      search: t("acd.search"),
      list: t("acd.title"),
      close: t("acd.close"),
      back: t("acd.back"),
      none: t("acd.none"),
    },
  });
}

let nav = null;
export function accountNav() {
  if (nav) return nav;
  ensureCss();
  registerDenSettings(shell());
  nav = mountDialogNav({
    param: "account",
    src: () => html(),
    fromUrl: false,
    load,
    words: { title: t("acd.title"), close: t("acd.close") },
  });
  return nav;
}

export function openAccount(pane, opener) {
  const n = accountNav();
  const want = ACCOUNT_PANES.includes(pane) ? pane : null;
  return n.open(want, { opener: opener ?? null });
}
