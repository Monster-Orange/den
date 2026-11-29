import {
  askConfirm as kitConfirm,
  askText as kitText,
  configureDialog,
  dialogHtml,
  holdOpen,
  mountDialog as kitMount,
  tell as kitTell,
} from "/kit/dialog.js";

export { dialogHtml, holdOpen };

const sh = () => window.denShell;
const t = (key, vars) => sh()?.t?.(key, vars) ?? key;

function setUp() {
  const lang = sh()?.lang?.() || "en";
  configureDialog({
    lang: () => lang,
    words: {
      [lang]: {
        ok: t("dlg.ok"),
        cancel: t("dlg.cancel"),
        close: t("dlg.close"),
      },
    },
    report: () => sh()?.reportButton?.(true) ?? "",
    hold: (b) => sh()?.holdDots?.(b),
  });
}

export function askConfirm(opts) {
  setUp();
  return kitConfirm(opts);
}

export function askText(opts) {
  setUp();
  return kitText(opts);
}

export function tell(opts) {
  setUp();
  return kitTell(opts);
}

export function mountDialog(target, opts) {
  setUp();
  return kitMount(target, opts);
}
