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

// The pane id a category answers to at a level: a project's names are
// shared with Hub, and This Den's first category is its "general".
function paneIdOf(cat, level) {
  if (level === "project") return PANE_OF[cat] || cat;
  if (level === "den" && categoriesAt("den")[0]?.id === cat) return "general";
  return cat;
}
function catOf(pane, level) {
  if (level === "project") return CAT_OF[pane] || pane;
  if (level === "den" && pane === "general")
    return categoriesAt("den")[0]?.id ?? pane;
  return pane;
}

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

// Settings rows say what a setting does in plain words, with no command
// lines (Ward's rule): a sentence that is a command goes, and a sentence
// ending in ": <command>" stops at the colon.
const CLI = "__DEN_CLI__";
const IS_CMD = new RegExp(`^(?:Same as |Equivale a )?${CLI} [a-z]`);
const IN_PARENS = new RegExp(`\\s*[(（]${CLI} [a-z][^)）]*[)）]`, "g");
const TAIL_CMD = new RegExp(`\\s*[:：]\\s*${CLI} [a-z].*$`);
export function plainDesc(d) {
  if (typeof d !== "string" || !d.includes(`${CLI} `)) return d;
  const out = d
    .split(/(?<=[.!?])\s+(?=\S)|(?<=。)/)
    .filter((x) => !IS_CMD.test(x.trim()))
    .map((x) => x.replace(IN_PARENS, "").replace(TAIL_CMD, "."))
    .join(" ")
    .replace(/。 /g, "。")
    .trim();
  return out || d;
}

function rowsOf(cat) {
  const sh = shell();
  return sh
    .settings()
    .filter((r) => r.category === cat && shown(r))
    .map((r) => localizeRow(r, sh.tr))
    .map((r) => ({ ...r, description: plainDesc(r.description) }))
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
          `<div class="ctl"><a class="den-btn sm" data-dn-open="${esc(hrefFor("general", w))}" href="${esc(hrefFor("general", w))}">${esc(t("pj.setup"))}</a></div></div></div>`,
      )
      .join("") +
    "</div>"
  );
}

const has = (v) => v != null && v !== "" && !(Array.isArray(v) && !v.length);
const OVERRIDES = [
  [
    "workspace.hub_delivery_loop",
    "agents.hub_delivery_loop",
    "hub_delivery_loop",
  ],
  [
    "workspace.agents_max_per_project",
    "agents.max_per_project",
    "agents_max_per_project",
  ],
  ["workspace.agents_mode", "agents.default_mode", null],
  ["workspace.approvals_policy", "agents.approvals_policy", "approvals_policy"],
  ["workspace.approvals_watch", "agents.approvals_watch", "approvals_watch"],
  [
    "workspace.approvals_critical",
    "agents.approvals_critical",
    "approvals_critical",
  ],
];

function rowById(id) {
  const sh = shell();
  const r = sh.settings().find((x) => x.id === id);
  return r ? localizeRow(r, sh.tr) : null;
}

function valueText(r, ctx) {
  let v;
  try {
    v = r.read?.(ctx);
  } catch {
    v = null;
  }
  if (!has(v)) return null;
  let opts = r.control?.options;
  if (typeof opts === "function") opts = opts(ctx);
  const o = Array.isArray(opts)
    ? opts.find((x) => String(x.value) === String(v))
    : null;
  return o ? o.label : String(v);
}

function noteHtml(text, href, link) {
  return (
    `<p class="set-default">${esc(text)} ` +
    `(<a href="${esc(href)}" data-dn-open="${esc(href)}">${esc(link)}</a>)</p>`
  );
}

async function overrideCounts(made) {
  const { ctx, getJson } = made;
  const all = await Promise.all(
    ctx.workspaces.map((w) =>
      getJson(
        `/api/workspaces/settings?workspace=${encodeURIComponent(w)}`,
      ).catch(() => null),
    ),
  );
  const n = {};
  for (const [, def, field] of OVERRIDES)
    if (field) n[def] = all.filter((x) => x && has(x[field])).length;
  return n;
}

function addNotes(body, cat, ctx, counts) {
  const all = levelLabel("projects");
  for (const [own, def] of OVERRIDES) {
    if (cat === "project-agents" || cat === "workspace") {
      const el = body.querySelector(`[data-setting="${own}"]`);
      const d = rowById(def);
      if (!el || !d) continue;
      const v = valueText(d, ctx);
      el.insertAdjacentHTML(
        "beforeend",
        noteHtml(
          v ? t("set.ui.defaultIs", { value: v }) : t("set.ui.defaultNone"),
          hrefFor("defaults", null),
          all,
        ),
      );
    } else if (cat === "defaults" && counts?.[def] != null) {
      const el = body.querySelector(`[data-setting="${def}"]`);
      if (!el) continue;
      const n = counts[def];
      el.insertAdjacentHTML(
        "beforeend",
        `<p class="set-default">${esc(
          n === 0
            ? t("set.ui.ownNone")
            : n === 1
              ? t("set.ui.ownOne")
              : t("set.ui.ownMany", { n: String(n) }),
        )}</p>`,
      );
    }
  }
}

let current = { level: "den", project: null };

async function load(pane, body) {
  const made = await ready();
  const { ctx } = made;
  const cat = catOf(pane, current.level);
  if (current.level === "project") {
    ctx.workspace = current.project;
    await made.loadWorkspaceSettings();
  }
  const rows = rowsOf(cat);
  const counts = cat === "defaults" ? await overrideCounts(made) : null;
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
    addNotes(body, cat, ctx, counts);
  }
  draw();
}

function html(ctx, pane, project) {
  if (project && ctx.workspaces.includes(project))
    current = { level: "project", project };
  else current = { level: levelOf(pane, null), project: null };
  const level = current.level;
  const cats = categoriesAt(level);
  const panes = cats.map((c) => ({
    id: paneIdOf(c.id, level),
    title: c.label,
    desc: c.description ? esc(c.description) : undefined,
    terms: rowsOf(c.id)
      .map((r) => r.label)
      .join(" "),
  }));
  const label =
    level === "project" ? wsName(current.project) : levelLabel(level);
  const here = level === "project" ? `project:${current.project}` : level;
  const items = [
    {
      id: "den",
      label: levelLabel("den"),
      href: hrefFor("general", null),
      current: here === "den",
    },
    {
      id: "projects",
      label: levelLabel("projects"),
      href: hrefFor("projects", null),
      current: here === "projects",
      children: ctx.workspaces.map((w) => ({
        id: `project:${w}`,
        label: wsName(w),
        href: hrefFor("general", w),
        current: here === `project:${w}`,
      })),
    },
  ];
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
    contexts: { label: t("set.ui.settingsFor"), key: "settings", items },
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
function settingsNav(fromUrl) {
  if (nav) return nav;
  ensureCss();
  registerDenSettings(shell());
  nav = mountDialogNav({
    param: "settings",
    keys: ["project"],
    src: async (pane, c) => html((await ready()).ctx, pane, c?.project ?? null),
    fromUrl,
    load,
    words: { title: t("n.settings"), close: t("acd.close") },
  });
  return nav;
}

function paneFor(pane, level) {
  const cats = categoriesAt(level).map((c) => paneIdOf(c.id, level));
  if (pane && cats.includes(pane)) return pane;
  return cats[0] ?? null;
}

// Opens Settings at a pane, and a project when the pane is a project's.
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
  const want =
    paneFor(level === "den" ? paneIdOf(pane, "den") : pane, level) || "general";
  return settingsNav(false).open(want, {
    opener: opener ?? null,
    ctx: level === "project" ? { project } : {},
  });
}
