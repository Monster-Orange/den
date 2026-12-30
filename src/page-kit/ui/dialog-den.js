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

let sheet;
export function approvalSheet() {
  sheet ??= new Promise((done) => {
    if (document.querySelector('link[href="/persona-ui.css"]')) return done();
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "/persona-ui.css";
    l.onload = l.onerror = () => done();
    document.head.appendChild(l);
  });
  return sheet;
}

export function useDenWords() {
  const lang = sh()?.lang?.() || "en";
  configureDialog({
    lang: () => lang,
    words: {
      [lang]: {
        ok: t("dlg.ok"),
        cancel: t("dlg.cancel"),
        close: t("dlg.close"),
        report: t("fb.title"),
      },
    },
  });
}

export function useDenDialog() {
  useDenWords();
  configureDialog({
    report: () => sh()?.reportButton?.(true) ?? "",
    hold: (b) => sh()?.holdDots?.(b),
  });
}

export function askConfirm(opts) {
  useDenDialog();
  return kitConfirm(opts);
}

export function askText(opts) {
  useDenDialog();
  return kitText(opts);
}

export function tell(opts) {
  useDenDialog();
  return kitTell(opts);
}

export function mountDialog(target, opts) {
  useDenDialog();
  return kitMount(target, opts);
}
