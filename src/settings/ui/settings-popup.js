import { dialogNavHtml, mountDialogNav } from "/kit/dialog-nav.js";
import {
  localizeCategory,
  localizeRow,
  settingRows,
  settingsCtx,
} from "/settings-page.js";
import { projectLabel } from "/workspace-picker.js";
import {
  appearanceState,
  ensureAppearance,
  setAppearance,
} from "/appearance.js";
import { registerDenSettings, SETTING_LEVELS } from "./settings-registry.js";

const PANE_OF = { workspace: "general", "project-agents": "agents" };
const CAT_OF = { general: "workspace", agents: "project-agents" };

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
let wsPayload = null;
function ready() {
  setup ??= (async () => {
    const sh = shell();
    registerDenSettings(sh);
    const made = settingsCtx({
      shell: sh,
      appearance: { appearanceState, ensureAppearance, setAppearance },
    });
    const { ctx, getJson } = made;
    const [data, appearance, scope, ws] = await Promise.all([
      getJson("/api/settings").catch(() => null),
      ensureAppearance().catch(() => ({})),
      getJson("/api/scope").catch(() => null),
      getJson("/api/workspaces").catch(() => null),
    ]);
    if (!data) throw new Error(t("acd.loadFailed"));
    ctx.data = data;
    ctx.appearance = appearance;
    ctx.scope = scope;
    wsPayload = ws;
    const all = Object.keys(ws?.workspaces || {});
    ctx.workspaces = all.length ? all : scope?.inView || [];
    return made;
  })();
  setup.catch(() => {
    setup = null;
  });
  return setup;
}

const wsName = (slug) => (wsPayload ? projectLabel(wsPayload, slug) : slug);

function here() {
  const q = new URLSearchParams(location.search);
  return { pane: q.get("settings"), project: q.get("project") };
}

function shown(r) {
  return typeof r.account !== "string";
}

function categoriesAt(level) {
  const sh = shell();
  const rows = sh.settings().filter(shown);
  return sh
    .settingsCategories()
    .filter((c) => (c.level || "den") === level)
    .filter((c) => rows.some((r) => r.category === c.id))
    .map((c) => localizeCategory(c, sh.tr));
}

function levelOf(pane, project) {
  if (project) return "project";
  if (!pane || pane === "general") return "den";
  const cat = shell()
    .settingsCategories()
    .find((c) => c.id === pane);
  if (cat) return cat.level || "den";
  const row = shell()
    .settings()
    .find((r) => r.id === pane);
  const rc =
    row &&
    shell()
      .settingsCategories()
      .find((c) => c.id === row.category);
  return rc ? rc.level || "den" : "den";
}

function rowsOf(cat) {
  const sh = shell();
  return sh
    .settings()
    .filter((r) => r.category === cat && shown(r))
    .map((r) => localizeRow(r, sh.tr))
    .sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

function levelLabel(id) {
  const l = SETTING_LEVELS.find((x) => x.id === id);
  return shell()?.tr
    ? shell().tr(`set.level.${id}`, l?.label ?? id)
    : (l?.label ?? id);
}

function hrefFor(pane, project) {
  const u = new URL(location.href);
  u.searchParams.delete("at");
  u.searchParams.set("settings", pane);
  if (project) u.searchParams.set("project", project);
  else u.searchParams.delete("project");
  return u.pathname + u.search;
}

function projectListHtml(ctx) {
  return (
    `<div class="acct-rows set-projects" role="list">` +
    ctx.workspaces
      .map(
        (w) =>
          `<div class="set-row" role="listitem"><div class="row"><span class="l">${esc(wsName(w))}</span>` +
          `<div class="ctl"><a class="den-btn sm dn-ctx-row-link" data-context="project:${esc(w)}" href="${esc(hrefFor("general", w))}">${esc(t("pj.setup"))}</a></div></div></div>`,
      )
      .join("") +
    "</div>"
  );
}

let current = { level: "den", project: null };
let rebuilding = false;

async function load(pane, body) {
  const made = await ready();
  const { ctx } = made;
  const cat = current.level === "project" ? CAT_OF[pane] || pane : pane;
  if (current.level === "project") {
    ctx.workspace = current.project;
    await made.loadWorkspaceSettings();
  }
  const rows = rowsOf(cat);
  const kit = settingRows(ctx, {
    redraw: () => draw(),
    tag: () => "",
    wsName,
  });
  function draw() {
    body.innerHTML =
      (cat === "projects" ? projectListHtml(ctx) : "") +
      `<div class="acct-rows">${rows.map(kit.drawRow).join("")}</div>`;
    for (const r of rows) kit.wireRow(r);
  }
  draw();
}

function html(ctx) {
  const level = current.level;
  const cats = categoriesAt(level);
  const panes = cats.map((c) => ({
    id: level === "project" ? PANE_OF[c.id] || c.id : c.id,
    title: c.label,
    desc: c.description ? esc(c.description) : undefined,
    terms: rowsOf(c.id)
      .map((r) => r.label)
      .join(" "),
  }));
  const label =
    level === "project" ? wsName(current.project) : levelLabel(level);
  const items = [
    { id: "den", label: levelLabel("den"), href: hrefFor("general", null) },
    {
      id: "projects",
      label: levelLabel("projects"),
      href: hrefFor("projects", null),
    },
    ...ctx.workspaces.map((w) => ({
      id: `project:${w}`,
      label: wsName(w),
      href: hrefFor("general", w),
    })),
  ].map((it) => ({
    ...it,
    current:
      it.id === (level === "project" ? `project:${current.project}` : level),
  }));
  const base = new URL(location.href);
  base.searchParams.delete("settings");
  const close = new URL(base);
  close.searchParams.delete("project");
  return dialogNavHtml({
    id: "dn-settings",
    title: `${t("n.settings")} · ${label}`,
    param: "settings",
    as: "dialog",
    base: base.pathname + base.search,
    closeHref: close.pathname + close.search,
    lang: shell()?.lang?.() || document.documentElement.lang || "en",
    contexts: { label: t("set.ui.settingsFor"), items },
    panes,
    foot: `<a href="?account=appearance" data-acct-open>${esc(t("set.ui.account"))} ↗</a>`,
    words: {
      search: t("set.ui.search"),
      list: `${t("n.settings")} · ${label}`,
      close: t("acd.close"),
      back: t("acd.back"),
      none: t("acd.none"),
    },
  });
}

function ensureCss() {
  for (const href of [
    "/kit/dialog-nav.css",
    "/kit/group-header.css",
    "/settings/ui/settings-rows.css",
    "/settings/ui/settings-widgets.css",
  ])
    if (!document.querySelector(`link[href="${href}"]`)) {
      const l = document.createElement("link");
      l.rel = "stylesheet";
      l.href = href;
      document.head.append(l);
    }
}

let nav = null;
function settingsNav() {
  if (nav) return nav;
  ensureCss();
  registerDenSettings(shell());
  nav = mountDialogNav({
    param: "settings",
    src: async () => html((await ready()).ctx),
    fromUrl: false,
    openers: "a[data-settings-open]",
    load,
    words: { title: t("n.settings"), close: t("acd.close") },
  });
  return nav;
}

function paneFor(pane, level) {
  const cats = categoriesAt(level).map((c) =>
    level === "project" ? PANE_OF[c.id] || c.id : c.id,
  );
  if (pane && cats.includes(pane)) return pane;
  return cats[0] ?? null;
}

document.addEventListener("dn:context", (e) => {
  if (!e.target?.closest?.("#dn-settings")) return;
  e.preventDefault();
  const u = new URL(e.detail.href, location.href);
  history.replaceState(history.state, "", u.pathname + u.search);
  void openSettings(u.searchParams.get("settings"), null, {
    project: u.searchParams.get("project"),
    rebuild: true,
  });
});
document.addEventListener("click", (e) => {
  const a = e.target?.closest?.("#dn-settings a.dn-ctx-row-link");
  if (!a || e.metaKey || e.ctrlKey || e.button) return;
  e.preventDefault();
  const u = new URL(a.getAttribute("href"), location.href);
  history.replaceState(history.state, "", u.pathname + u.search);
  void openSettings("general", null, {
    project: u.searchParams.get("project"),
    rebuild: true,
  });
});
document.addEventListener("dn:close", (e) => {
  if (rebuilding || !e.target?.closest?.("#dn-settings")) return;
  const u = new URL(location.href);
  if (!u.searchParams.has("project")) return;
  u.searchParams.delete("project");
  history.replaceState(history.state, "", u.pathname + u.search + u.hash);
});

export async function openSettings(pane, opener, o = {}) {
  const { ctx } = await ready();
  let project = o.project !== undefined ? o.project : here().project;
  const row = shell()
    .settings()
    .find((r) => r.id === pane);
  if (row) pane = row.category;
  let level = levelOf(pane, project);
  if (level === "project") {
    if (!ctx.workspaces.includes(project)) {
      const sc = ctx.scope;
      const inScope = sc && sc.scope !== "all" ? sc.scope : sc?.focus;
      project = ctx.workspaces.includes(inScope)
        ? inScope
        : (ctx.workspaces[0] ?? null);
    }
    if (!project) level = "projects";
    else if (PANE_OF[pane]) pane = PANE_OF[pane];
  }
  const want = paneFor(
    level === "den" && pane === "general" ? null : pane,
    level,
  );
  const changed =
    level !== current.level || (project || null) !== current.project;
  current = { level, project: project || null };
  if (nav && (changed || o.rebuild)) {
    rebuilding = true;
    try {
      nav.destroy();
    } finally {
      rebuilding = false;
    }
    nav = null;
  }
  return settingsNav().open(want, { opener: opener ?? null, push: !o.rebuild });
}
