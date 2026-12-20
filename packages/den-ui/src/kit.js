import { addStrings, kitT, setProduct } from "./strings.js";
import {
  accountHtml,
  accountWho,
  accountMenuHtml,
  appearanceButtonHtml,
  appearanceMenuHtml,
  bellButtonHtml,
  bellPanelHtml,
  esc,
  icon,
  navItemHtml,
  railHtml,
  reportButtonHtml,
  reportPrefillOf,
  scopeCrumbHtml,
  scopeHtml,
  searchHtml,
  settingsHtml,
  shellHtml,
  topBarHtml,
  markHtml,
  menuRowHtml,
  pageMenuButtonHtml,
  pageMenuHtml,
  versionChipHtml,
  waitingHtml,
} from "./shell-html.js";
import {
  hydrateAccount,
  attachMenuFilter,
  hydrateAppearance,
  hydrateBell,
  wireRowOpens,
  hydratePageMenu,
  hydrateScope,
  hydrateSearch,
  hydrateRailFolds,
  hydrateShell,
  railFoldStore,
  setWaiting,
  syncPinToggles,
  setCrumbTag,
} from "./shell-client.js";
import { setUnread, setVersion, versionLabel } from "./version.js";
import {
  closeWhatsNew,
  configureWhatsNew,
  loadWhatsNew,
  openWhatsNew,
  setEntries,
} from "./whatsnew.js";
import { configureReport, openReport } from "./report.js";
import { showUpdate } from "./update-pill.js";
import {
  busyAction,
  configureBusy,
  holdDots,
  holdRow,
  pending,
  watchForms,
} from "./busy.js";
import { createSaveState } from "./savestate.js";
import { mountFilterBar } from "./filter-bar.js";
import { mountBulkBar } from "./bulk-bar.js";
import { buttonHtml } from "./button.js";
import { groupHeaderHtml } from "./group-header.js";
import { sortable } from "./sortable.js";
import { fullWindow } from "./full-window.js";
import {
  hydrateSettingRow,
  mountSettingRow,
  settingRowHtml,
} from "./setting-row.js";
import {
  hydrateSettingField,
  mountSettingField,
  settingFieldHtml,
} from "./setting-field.js";

const state = {
  lang: "en",
  adapter: {},
  reportOff: false,
  pill: null,
};
const lang = () =>
  typeof state.lang === "function" ? state.lang() : state.lang;

export function configure(o = {}) {
  if (o.lang !== undefined) state.lang = o.lang;
  if (o.adapter) state.adapter = o.adapter;
  if (o.reportOff !== undefined) state.reportOff = !!o.reportOff;
  if (o.product) setProduct(o.product.name);
  const ad = state.adapter;
  configureWhatsNew({
    lang,
    changelog: ad.changelog || null,
    ...(o.whatsNew || {}),
  });
  const r = o.report || {};
  configureReport({ lang, adapter: ad, ...r });
  if (ad.request) configureBusy({ request: ad.request });
}

export function t(key, vars) {
  return kitT(lang(), key, vars);
}

export function strings(l, table) {
  addStrings(l, table);
}

export const version = {
  label: versionLabel,
  set: (label) => setVersion(label),
  unread: (on) => setUnread(on),
  waiting: (o) => setWaiting(o),
};

export const whatsNew = {
  open: openWhatsNew,
  close: closeWhatsNew,
  load: loadWhatsNew,
  setEntries,
};

export const update = {
  set(o = {}) {
    update.hide();
    state.pill = showUpdate({
      message: o.message ?? kitT(lang(), "kit.update.msg"),
      reloadLabel: o.reloadLabel ?? kitT(lang(), "kit.update.reload"),
      dismissLabel: o.dismissLabel ?? kitT(lang(), "kit.update.notNow"),
      cancelLabel: o.cancelLabel ?? kitT(lang(), "kit.update.cancel"),
      region: o.region ?? kitT(lang(), "kit.update.region"),
      askFirst: o.askFirst,
      onReload:
        o.onReload ||
        (() =>
          Promise.resolve(state.adapter.applyUpdate?.()).then(() =>
            location.reload(),
          )),
      onDismiss: () => {
        state.pill = null;
        o.onDismiss?.();
      },
    });
    return state.pill;
  },
  hide() {
    state.pill?.hide();
    state.pill = null;
  },
};

export const report = {
  open: (opts = {}) =>
    state.reportOff ? Promise.resolve(null) : openReport(opts),
  button: (o = {}) =>
    state.reportOff ? "" : reportButtonHtml({ ...o, lang: lang() }),
};

export const busy = {
  run: (action, run, opts) => busyAction(action, run, opts),
  pending: (button, run, opts) => pending(button, run, opts),
  watchForms: (root) => watchForms(root),
  holdDots: (button, on) => holdDots(button, on),
  holdRow: (row, on) => holdRow(row, on),
  configure: configureBusy,
};

export function saveState(el, opts = {}) {
  return createSaveState(el, { lang, ...opts });
}

export function filterBar(el, opts = {}) {
  return mountFilterBar(el, { lang, ...opts });
}

export function bulkBar(el, opts = {}) {
  return mountBulkBar(el, { lang, ...opts });
}

export function pageMenu(btn, opts = {}) {
  return hydratePageMenu(btn, { lang, ...opts });
}

export function settingField(el, opts = {}) {
  const o = { lang: lang(), ...opts };
  return opts.label != null
    ? mountSettingField(el, o)
    : hydrateSettingField(el, o);
}

export function settingRow(el, opts = {}) {
  const o = { lang: lang(), ...opts };
  return opts.label != null ? mountSettingRow(el, o) : hydrateSettingRow(el, o);
}

export function hydrate(root, opts = {}) {
  const shell = hydrateShell(root, { lang, ...opts });
  if (opts.scope !== false && root.querySelector(".den-scope"))
    shell.scope = hydrateScope(root, opts.scope || {});
  const search = root.querySelector(".den-search");
  if (search && opts.search !== false)
    shell.search = hydrateSearch(search, opts.search || {});
  const bell = root.querySelector(".den-bell");
  if (bell && opts.bell !== false)
    shell.bell = hydrateBell(bell, { lang, ...(opts.bell || {}) });
  if (opts.account !== false) {
    const acct = hydrateAccount(root, { lang, ...(opts.account || {}) });
    if (acct) shell.account = acct;
  }
  const um = root.querySelector(".appearance-btn");
  if (um) um.denAppearance = opts.appearance?.menu;
  if (um && opts.appearance)
    shell.appearance = hydrateAppearance(um, { lang, ...opts.appearance });
  const chip = root.querySelector("#version-pill");
  if (chip && opts.versionChip !== false)
    chip.addEventListener("click", () => whatsNew.open());
  if (opts.report !== false) {
    document.addEventListener("click", (e) => {
      const b =
        e.target && e.target.closest
          ? e.target.closest("[data-den-report]")
          : null;
      if (!b) return;
      e.preventDefault();
      const prefill = reportPrefillOf(b);
      void report.open(prefill ? { prefill, opener: b } : { opener: b });
    });
    document.addEventListener(
      "keydown",
      (e) => {
        if (
          (e.metaKey || e.ctrlKey) &&
          e.shiftKey &&
          !e.altKey &&
          (e.key === "F" || e.key === "f" || e.code === "KeyF") &&
          !state.reportOff
        ) {
          e.preventDefault();
          void report.open();
        }
      },
      true,
    );
  }
  return shell;
}

export function mount(root, model = {}) {
  root.innerHTML = shellHtml({
    lang: lang(),
    report: !state.reportOff,
    ...model,
  });
  return hydrate(root, model.hydrate || {});
}

const DenUI = {
  configure,
  hydrate,
  mount,
  shellHtml,
  topBarHtml,
  markHtml,
  railHtml,
  navItemHtml,
  versionChipHtml,
  reportButtonHtml,
  reportPrefillOf,
  scopeHtml,
  scopeCrumbHtml,
  searchHtml,
  bellButtonHtml,
  bellPanelHtml,
  accountHtml,
  accountWho,
  accountMenuHtml,
  settingsHtml,
  appearanceButtonHtml,
  appearanceMenuHtml,
  waitingHtml,
  hydrateAppearance,
  setWaiting,
  hydrateScope,
  hydrateSearch,
  hydrateBell,
  wireRowOpens,
  hydrateAccount,
  attachMenuFilter,
  syncPinToggles,
  setCrumbTag,
  hydrateRailFolds,
  railFoldStore,
  icon,
  esc,
  t,
  strings,
  version,
  whatsNew,
  update,
  report,
  busy,
  saveState,
  filterBar,
  bulkBar,
  buttonHtml,
  groupHeaderHtml,
  sortable,
  fullWindow,
  menuRowHtml,
  pageMenuButtonHtml,
  pageMenuHtml,
  pageMenu,
  settingRowHtml,
  settingRow,
  settingFieldHtml,
  settingField,
};

if (typeof window !== "undefined") window.DenUI = DenUI;

export default DenUI;
