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

const CSS_WAIT_MS = 5_000;
const cssLoads = new Map();

function importsLoaded(sheet) {
  try {
    return [...sheet.cssRules].every(
      (r) =>
        !(r instanceof CSSImportRule) ||
        (r.styleSheet && importsLoaded(r.styleSheet)),
    );
  } catch {
    return true;
  }
}

function loadCss(href) {
  const there = document.querySelector(`link[href="${href}"]`);
  if (there?.sheet && importsLoaded(there.sheet)) return Promise.resolve();
  const link = there ?? document.createElement("link");
  const done = new Promise((resolve) => {
    link.addEventListener("load", () => resolve(), { once: true });
    link.addEventListener("error", () => resolve(), { once: true });
    setTimeout(resolve, CSS_WAIT_MS);
  });
  if (!there) {
    link.rel = "stylesheet";
    link.href = href;
    document.head.append(link);
  }
  return done;
}

export function ensureCss(hrefs) {
  return Promise.all(
    hrefs.map((href) => {
      if (!cssLoads.has(href)) cssLoads.set(href, loadCss(href));
      return cssLoads.get(href);
    }),
  );
}
