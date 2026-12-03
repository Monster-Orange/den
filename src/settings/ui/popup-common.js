import { settingsCtx } from "/settings-page.js";
import {
  appearanceState,
  ensureAppearance,
  setAppearance,
} from "/appearance.js";
import { registerDenSettings } from "./settings-registry.js";

export const shell = () => window.denShell;
export const t = (k, vars) => shell()?.t?.(k, vars) ?? k;

export function once(load) {
  let p = null;
  return () => {
    p ??= load();
    p.catch(() => {
      p = null;
    });
    return p;
  };
}

export async function loadSettings(more = []) {
  const sh = shell();
  registerDenSettings(sh);
  const made = settingsCtx({
    shell: sh,
    appearance: { appearanceState, ensureAppearance, setAppearance },
  });
  const [data, appearance, ...rest] = await Promise.all([
    made.getJson("/api/settings").catch(() => null),
    ensureAppearance().catch(() => ({})),
    ...more.map((url) => made.getJson(url).catch(() => null)),
  ]);
  if (!data) throw new Error(t("acd.loadFailed"));
  made.ctx.data = data;
  made.ctx.appearance = appearance;
  return { ...made, rest };
}

export function ensureCss(hrefs) {
  for (const href of hrefs)
    if (!document.querySelector(`link[href="${href}"]`)) {
      const l = document.createElement("link");
      l.rel = "stylesheet";
      l.href = href;
      document.head.append(l);
    }
}

let lit = null;
export function litWhileOpen(nav, id, param) {
  document.addEventListener("dn:open", (e) => {
    if (e.target !== nav.dialog?.()) return;
    lit = id;
    shell()?.setRailLit?.(id);
  });
  document.addEventListener("dn:close", (e) => {
    if (e.detail?.param !== param || lit !== id) return;
    lit = null;
    shell()?.setRailLit?.(null);
  });
}
