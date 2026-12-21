import { restartDen } from "/updates/ui/restart-den.js";

export const EN_FALLBACK = {
  "um.label": "Appearance",
  "um.title": "Appearance and theme",
  "um.appearance": "Appearance",
  "um.system": "System",
  "um.dark": "Dark",
  "um.light": "Light",
  "um.theme": "Theme",
  "um.language": "Language",
  "um.all": "All settings",
  "cmd.appearance": "Appearance: {mode}",
  "cmd.theme": "Theme: {name}",
  "cmd.language": "Language: {name}",
  "theme.orgDefault": "Org default ({name})",
  "theme.pinned": "{name} (pinned)",
  "theme.notInstalled": "Your theme {id} isn't installed, so {inUse} is in use",
  "theme.invalid": "Your theme {id} isn't valid ({why}), so {inUse} is in use",
  "theme.invalidBare": "Your theme {id} isn't valid, so {inUse} is in use",
  "rd.menu": "Restart Den",
};
function t(key, vars) {
  const sh = typeof window !== "undefined" ? window.denShell : null;
  if (sh?.t) return sh.t(key, vars);
  return String(EN_FALLBACK[key] ?? key).replace(/\{(\w+)\}/g, (m, k) =>
    vars && vars[k] != null ? String(vars[k]) : m,
  );
}

export function effectiveMode(mode, system, defaultMode) {
  if (mode === "dark" || mode === "light") return mode;
  if (system === "dark" || system === "light") return system;
  return defaultMode === "light" ? "light" : "dark";
}

export function markView(mark, mode, themeName) {
  const m = mark || {};
  const shape = ["square", "rounded", "circle"].includes(m.shape)
    ? m.shape
    : "rounded";
  if (m.svg)
    return {
      kind: "svg",
      src: mode === "dark" && m.svg_dark ? m.svg_dark : m.svg,
    };
  for (const k of ["png", "webp"])
    if (m[k])
      return {
        kind: "raster",
        src: mode === "dark" && m[`${k}_dark`] ? m[`${k}_dark`] : m[k],
        shape,
      };
  const text = (m.text || (themeName || "").trim().charAt(0) || "·").slice(
    0,
    3,
  );
  return { kind: "text", text, shape };
}

export function themeOptions(themes, prefsTheme, orgDefault) {
  const usable = (themes || []).filter((th) => th.ok);
  const chosen = usable.some((th) => th.id === prefsTheme) ? prefsTheme : null;
  return [
    {
      value: "",
      label: t("theme.orgDefault", { name: orgDefault?.name || "Den" }),
      selected: !prefsTheme,
    },
    ...usable.map((th) => ({
      value: th.id,
      label:
        th.id === chosen && th.id === orgDefault?.id
          ? t("theme.pinned", { name: th.name })
          : th.name,
      selected: th.id === chosen,
    })),
  ];
}

export function themeNotice(themes, prefsTheme, active) {
  if (!prefsTheme) return null;
  const th = (themes || []).find((x) => x.id === prefsTheme);
  if (th?.ok) return null;
  const inUse = active?.name || active?.id || "Den";
  if (!th) return t("theme.notInstalled", { id: prefsTheme, inUse });
  const first = String(th.problem || "")
    .split("; ")[0]
    .trim();
  return first
    ? t("theme.invalid", { id: prefsTheme, why: first, inUse })
    : t("theme.invalidBare", { id: prefsTheme, inUse });
}

const st = {
  mode: "system",
  defaultMode: "dark",
  themes: [],
  active: null,
  prefsTheme: null,
  orgDefault: null,
};

function systemMode() {
  const q = (s) =>
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia(`(prefers-color-scheme: ${s})`).matches;
  return q("light") ? "light" : q("dark") ? "dark" : null;
}

function currentMode() {
  return effectiveMode(st.mode, systemMode(), st.defaultMode);
}

export function faviconHref(active, mode) {
  const f = active?.favicon;
  if (!f) return null;
  return (mode === "dark" ? f.dark : f.light) || f.light || null;
}

function applyMode() {
  document.documentElement.dataset.mode = currentMode();
  renderMark();
  const href = faviconHref(st.active, currentMode());
  if (href) window.denShell?.setFavicon?.(href);
}

function renderMark() {
  const host = document.getElementById("den-mark");
  if (!host || !st.active) return;
  const v = markView(st.active.mark, currentMode(), st.active.name);
  const key = JSON.stringify(v);
  if (host.dataset.mark === key) return;
  host.dataset.mark = key;
  host.title = st.active.name || "";
  if (v.kind === "svg") {
    const html = window.DenUIShell?.markHtml?.({
      src: v.src,
      label: st.active.name || "",
    });
    if (!html) return;
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    const el = tpl.content.firstElementChild;
    if (!el) return;
    for (const a of [...el.attributes])
      if (a.name !== "id") host.setAttribute(a.name, a.value);
    host.replaceChildren(...el.childNodes);
  } else if (v.kind === "raster") {
    const img = document.createElement("img");
    img.src = v.src;
    img.alt = "";
    img.width = 18;
    img.height = 18;
    host.className = `den-mark den-mark-raster den-mark-${v.shape}`;
    host.replaceChildren(img);
  } else {
    host.className = `den-mark den-mark-text den-mark-${v.shape}`;
    host.dataset.len = String(v.text.length);
    host.textContent = v.text;
  }
}

function reloadThemeCss() {
  const old = document.getElementById("theme-css");
  const next = document.createElement("link");
  next.rel = "stylesheet";
  next.href = `/theme.css?t=${Date.now()}`;
  const done = () => {
    old?.remove();
    next.id = "theme-css";
    changed("css");
  };
  next.onload = done;
  next.onerror = done;
  if (old) old.after(next);
  else document.head.appendChild(next);
}

async function loadThemes() {
  const r = await fetch("/api/themes");
  if (!r.ok) throw new Error(`/api/themes: ${r.status}`);
  const data = await r.json();
  st.themes = data.themes || [];
  st.active = data.active || null;
  st.orgDefault = data.org_default || null;
  st.prefsTheme = data.prefs?.theme || null;
  st.mode = data.prefs?.mode || "system";
  st.defaultMode = data.active?.default_mode || "dark";
  return data;
}

export function appearanceState() {
  return {
    mode: st.mode,
    defaultMode: st.defaultMode,
    themes: st.themes.slice(),
    active: st.active,
    prefsTheme: st.prefsTheme,
    orgDefault: st.orgDefault,
    effectiveMode: currentMode(),
  };
}

function changed(what) {
  try {
    window.dispatchEvent(
      new CustomEvent("den:appearance", { detail: { what } }),
    );
  } catch {
    /* empty */
  }
}

export async function ensureAppearance() {
  if (!st.themes.length) await loadThemes();
  return appearanceState();
}

export async function setAppearance(patch) {
  const prev = st.mode;
  if (patch.mode !== undefined) {
    st.mode = patch.mode;
    applyMode();
  }
  try {
    await save(patch);
  } catch (err) {
    st.mode = prev;
    applyMode();
    syncMenu();
    changed("prefs");
    throw err;
  }
  if (patch.theme !== undefined) {
    await loadThemes();
    applyMode();
    reloadThemeCss();
  }
  syncMenu();
  changed("prefs");
}

function syncMenu() {
  registerCommands();
}

async function save(patch) {
  const api = typeof window !== "undefined" ? window.denShell?.api : null;
  // busy-ok: a mode, theme or language picked from a menu; the page shows it at once
  if (api) {
    await api("POST", "/api/settings", { appearance: patch });
    return;
  }
  // busy-ok: the same pick, on a page without the shell
  const r = await fetch("/api/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ appearance: patch }),
  });
  if (!r.ok) throw new Error(await r.text());
}

export async function setMode(mode) {
  const prev = st.mode;
  st.mode = mode;
  applyMode();
  registerCommands();
  try {
    await save({ mode });
  } catch {
    st.mode = prev;
    applyMode();
    registerCommands();
  }
  changed("prefs");
}

export async function setTheme(value) {
  try {
    await save({ theme: value || null });
    await loadThemes();
    applyMode();
    reloadThemeCss();
  } catch {
    /* empty */
  }
  registerCommands();
  changed("prefs");
}

export function appearanceMenu() {
  const opts = themeOptions(st.themes, st.prefsTheme, st.orgDefault);
  const sh = typeof window !== "undefined" ? window.denShell : null;
  const here = sh?.lang?.() ?? "en";
  return {
    mode: st.mode,
    modes: MODES.map(([value, key]) => ({ value, label: t(key) })),
    themes: opts.map((o) => ({
      value: o.value,
      label: o.label,
      selected: o.selected,
    })),
    notice: themeNotice(st.themes, st.prefsTheme, st.active),
    languages: sh?.languages
      ? sh.languages().map((l) => ({
          id: l.id,
          name: l.name,
          current: l.id === here,
        }))
      : [],
    items: [
      { label: t("rd.menu"), id: "restart" },
      { label: t("um.all"), href: "/settings#appearance" },
    ],
  };
}

export function appearancePick(kind, value) {
  if (kind === "mode") return setMode(value);
  if (kind === "theme") {
    const o = themeOptions(st.themes, st.prefsTheme, st.orgDefault).find(
      (x) => x.value === (value ?? ""),
    );
    return o?.selected ? null : setTheme(value);
  }
  const sh = typeof window !== "undefined" ? window.denShell : null;
  if (kind === "language")
    return value === (sh?.lang?.() ?? "en") ? null : sh?.setLanguage?.(value);
  if (kind === "item" && value === "restart")
    return void restartDen({ from: "menu" });
  return null;
}

const MODES = [
  ["system", "um.system"],
  ["dark", "um.dark"],
  ["light", "um.light"],
];

function registerCommands() {
  const sh = window.denShell;
  if (!sh?.registerCommand) return;
  for (const [v, key] of MODES)
    sh.registerCommand({
      id: `appearance-${v}`,
      label: t("cmd.appearance", { mode: t(key) }),
      keywords: ["mode", "appearance", "theme", v],
      kind: "action",
      run: () => setMode(v),
    });
  for (const c of sh.commands?.() ?? [])
    if (c.id.startsWith("theme-") || c.id.startsWith("language-"))
      sh.unregisterCommand(c.id);
  for (const o of themeOptions(st.themes, st.prefsTheme, st.orgDefault))
    sh.registerCommand({
      id: `theme-${o.value || "org-default"}`,
      label: t("cmd.theme", { name: o.label }),
      keywords: ["theme", "brand", "colors", o.value],
      kind: "action",
      run: () => setTheme(o.value),
    });
  for (const l of sh.languages?.() ?? [])
    sh.registerCommand({
      id: `language-${l.id}`,
      label: t("cmd.language", { name: l.name }),
      keywords: ["language", "lang", "locale", l.id, l.name],
      kind: "action",
      run: () => sh.setLanguage(l.id),
    });
}

function wire(btn) {
  if (btn.dataset.wired) return;
  btn.dataset.wired = "1";
  window.DenUIShell?.hydrateAppearance?.(btn, {
    lang: () => window.denShell?.lang?.() ?? "en",
    menu: appearanceMenu,
    onPick: (kind, value) => void appearancePick(kind, value),
  });
}

export function wireAppearance(btn) {
  if (btn) wire(btn);
}

let inited = false;
export async function initAppearance() {
  if (inited || typeof document === "undefined") return;
  inited = true;
  if (window.denShell?.apiOff?.() === true) return;
  const mq = window.matchMedia?.("(prefers-color-scheme: light)");
  mq?.addEventListener?.("change", () => {
    if (st.mode === "system") applyMode();
  });
  try {
    await loadThemes();
  } catch {
    return;
  }
  applyMode();
  registerCommands();
  const btn = document.getElementById("appearance-btn");
  if (btn) wire(btn);
  for (const b of document.querySelectorAll?.("[data-phone-item=appearance]") ??
    [])
    wire(b);
}
