import { mountSettingsShell, settingsPaneHtml } from "/kit/settings-shell.js";
import { useDenDialog } from "/page-kit/ui/dialog-den.js";
import { localizeRow, settingRows } from "/settings-page.js";
import {
  ACTION_SEP,
  hookOf,
  noticesInPlace,
  shellRowOf,
  shellSaver,
} from "./shell-rows.js";
import { registerDenSettings } from "./settings-registry.js";
import { ACCOUNT_GROUPS, ACCOUNT_PANES } from "./account-rows.js";
import { escHtml as esc } from "./settings-common.js";
import { ensureCss, loadSettings, once, shell, t } from "./popup-common.js";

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
  graph: "acd.projectsGraph",
  alerts: "setc.notifications",
  agents: "acd.agentsTab",
};

const ready = once(async () => (await loadSettings()).ctx);

function rowsOf(pane) {
  const sh = shell();
  return sh
    .settings()
    .filter((r) => r.account === pane)
    .map((r) => localizeRow(r, sh.tr))
    .sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

function profileRows(signedIn) {
  const who = shell()?.accountWho?.() ?? null;
  const info = (id, label, status) => ({
    kind: "action",
    id,
    label,
    status,
    buttons: [],
  });
  const rows =
    who && who.login
      ? [
          ...(who.name ? [info("acct.name", t("acd.name"), who.name)] : []),
          info("acct.login", t("acd.login"), "@" + who.login),
          ...(who.role ? [info("acct.role", t("acd.role"), who.role)] : []),
        ]
      : [info("acct.name", t("acd.name"), t("acd.local"))];
  rows.push({
    kind: "action",
    id: "acct.browser",
    label: t("acd.browser"),
    status: t(signedIn ? "set.ui.signedIn" : "set.ui.notSignedIn"),
    buttons: [
      signedIn
        ? { label: t("set.ui.signOut"), action: "acct|signout" }
        : { label: t("set.ui.signIn"), action: "acct|signin", primary: true },
    ],
  });
  return rows;
}

const signedInNow = () =>
  fetch("/api/session", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((b) => b?.signedIn === true)
    .catch(() => false);

let custom = null;
async function paneRows(pane, ctx) {
  const out = [];
  for (const r of rowsOf(pane)) {
    const s = await Promise.resolve(shellRowOf(r, ctx)).catch(() => null);
    if (s != null)
      out.push(
        ...(Array.isArray(s) ? s : [s]).map((x) => ({
          ...x,
          attrs: { ...x.attrs, "data-scope": r.scope ?? "user" },
        })),
      );
    else {
      custom.set(r.id, r);
      out.push({
        kind: "note",
        id: r.id,
        html: "",
        attrs: { "data-acct-custom": r.id },
      });
    }
  }
  return out;
}

async function spec(current) {
  const ctx = await ready();
  custom = new Map();
  const signedIn = await signedInNow();
  const here = new URL(location.href);
  here.searchParams.delete("account");
  return {
    kind: "account",
    title: t("acd.title"),
    lang: document.documentElement.lang || "en",
    base: here.pathname + here.search,
    closeHref: here.pathname + here.search,
    current: ACCOUNT_PANES.includes(current) ? current : undefined,
    link: { label: t("n.settings"), href: "/?settings=general" },
    panes: await Promise.all(
      ACCOUNT_PANES.map(async (id) => ({
        id,
        title: t(TITLE[id]),
        group: t(ACCOUNT_GROUPS[id]),
        icon: ICONS[id],
        desc: id === "profile" ? esc(t("acd.profileD")) : undefined,
        rows:
          id === "profile" ? profileRows(signedIn) : await paneRows(id, ctx),
      })),
    ),
  };
}

const REDRAW = new Set(["theme", "navlist", "pins"]);

function drawCustom(body, ctx) {
  const holes = body.querySelectorAll("[data-acct-custom]");
  if (!holes.length) return;
  const kit = settingRows(ctx, {
    redraw: () => drawCustom(body, ctx),
    tag: () => "",
    wsName: (s) => s,
  });
  for (const hole of holes) {
    const r = custom?.get(hole.dataset.acctCustom);
    if (!r) continue;
    hole.innerHTML = `<div class="acct-rows">${kit.drawRow(r)}</div>`;
    kit.wireRow(r);
  }
}

async function redrawPane() {
  const dlg = nav?.dialog();
  const pane = nav?.current();
  if (!dlg || !pane) return;
  const body = dlg.querySelector(
    `.dn-pane[data-pane="${CSS.escape(pane)}"] .dn-pane-body`,
  );
  if (!body) return;
  const s = await spec(pane);
  body.innerHTML = settingsPaneHtml(s, pane);
  body.dispatchEvent(new CustomEvent("dn:pane", { bubbles: true }));
}

const ensureCssHere = () =>
  ensureCss(["/kit/settings-shell.css", "/settings/ui/settings-rows.css"]);

function signOut(button) {
  const sh = shell();
  const run = (headers) =>
    sh.api("POST", "/api/session/logout", {}, { headers });
  return Promise.resolve(
    sh.busyAction
      ? sh.busyAction("save", run, { button, toastFast: false })
      : run({}),
  ).then((ok) => ok !== null && redrawPane());
}

const rowOfAction = (action) => {
  const id = String(action ?? "").split(ACTION_SEP)[0];
  return shell()
    .settings()
    .find((r) => r.id === id);
};

let nav = null;
export function accountNav() {
  if (nav) return nav;
  const styled = ensureCssHere();
  registerDenSettings(shell());
  useDenDialog();
  const rows = () => [...ACCOUNT_PANES.flatMap((p) => rowsOf(p))];
  let saver = null;
  const saverOf = async () => (saver ??= shellSaver(rows, await ready()));
  nav = mountSettingsShell({
    kind: "account",
    keys: [],
    fromUrl: false,
    src: async (pane) => {
      const drawn = await spec(pane);
      await styled;
      return drawn;
    },
    onChange: async (id, value, el) => {
      const act0 = hookOf(rowOfAction(id), "act");
      if (act0 && String(id).includes(ACTION_SEP)) {
        if ((await act0(id, await ready(), el, value)) !== false)
          await redrawPane();
        return;
      }
      const s = await saverOf();
      await s.onChange(id, value);
      const r = rows().find((x) => x.id === String(id).split(ACTION_SEP)[0]);
      if (REDRAW.has(r?.control?.type)) await redrawPane();
      else noticesInPlace(nav?.dialog(), rows(), await ready());
    },
    onPane: async (_pane, body) => drawCustom(body, await ready()),
  });
  document.addEventListener("dn:action", async (e) => {
    if (!e.target.closest?.("dialog#dn-account")) return;
    let action = e.detail?.action ?? "";
    if (action === "move-up" || action === "move-down")
      action = [
        e.detail?.row ?? "",
        action === "move-up" ? "up" : "down",
        e.detail?.item ?? "",
      ].join(ACTION_SEP);
    if (action === "acct|signin")
      return location.assign(
        "/signin?again=1&next=" +
          encodeURIComponent(location.pathname + location.search),
      );
    if (action === "acct|signout") return signOut(e.target);
    const act = hookOf(rowOfAction(action), "act");
    if (act) {
      try {
        if ((await act(action, await ready(), e.target)) !== false)
          await redrawPane();
      } catch (err) {
        shell()?.errorToast?.(err);
      }
      return;
    }
    const s = await saverOf();
    if (await s.onAction(action).catch(() => false)) await redrawPane();
  });
  return nav;
}

const ACCOUNT_DIALOG_ID = "dn-account";

function focusBackWhenLost(id) {
  if (!id) return () => {};
  let shown = false;
  const watch = new MutationObserver(() => {
    const d = document.getElementById(ACCOUNT_DIALOG_ID);
    if (d?.open) {
      shown = true;
      return;
    }
    if (!shown) return;
    watch.disconnect();
    const a = document.activeElement;
    if (a && a !== document.body) return;
    document.getElementById(id)?.focus?.({ preventScroll: true });
  });
  watch.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["open"],
  });
  return () => watch.disconnect();
}

export function openAccount(pane, opener) {
  const n = accountNav();
  const want = ACCOUNT_PANES.includes(pane) ? pane : null;
  const stop = focusBackWhenLost((opener ?? document.activeElement)?.id);
  const opening = n.open(want, { opener: opener ?? null });
  const settled = () => {
    if (!document.getElementById(ACCOUNT_DIALOG_ID)?.open) stop();
  };
  opening.then(settled, settled);
  return opening;
}
