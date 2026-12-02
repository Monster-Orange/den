import { mountSettingsShell } from "/kit/settings-shell.js";
import {
  localizeCategory,
  localizeRow,
  settingRows,
  settingsCtx,
} from "/settings-page.js";
import { projectColour, projectLabel } from "/workspace-picker.js";
import {
  appearanceState,
  ensureAppearance,
  setAppearance,
} from "/appearance.js";
import { registerDenSettings, SETTING_LEVELS } from "./settings-registry.js";

const PANE_OF = { workspace: "general", "project-agents": "agents" };
const CAT_OF = { general: "workspace", agents: "project-agents" };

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

const hook = (r, k) =>
  typeof r?.[k] === "function"
    ? r[k]
    : typeof r?.control?.render?.[k] === "function"
      ? r.control.render[k]
      : null;
const shellOf = (r) => hook(r, "shell");
const actOf = (r) => hook(r, "act");

let convert = null;
function converter() {
  convert ??= import("/settings/ui/shell-rows.js")
    .then((m) => m.shellRowOf)
    .catch(() => () => null);
  return convert;
}

function withSource(row, text) {
  if (!row || !text) return row;
  if (row.kind === "picker") return { ...row, source: text };
  if (row.kind === "text" || row.kind === "toggle")
    return { ...row, help: row.help ? `${row.help} ${text}` : text };
  return row;
}

function sourceOf(r, cat, ctx, counts) {
  for (const [own, def] of OVERRIDES) {
    if (r.id === own && cat !== "defaults") {
      const d = rowById(def);
      const v = d && valueText(d, ctx);
      return `${v ? t("set.ui.defaultIs", { value: v }) : t("set.ui.defaultNone")} (${levelLabel("projects")})`;
    }
    if (r.id === def && cat === "defaults" && counts?.[def] != null) {
      const n = counts[def];
      return n === 0
        ? t("set.ui.ownNone")
        : n === 1
          ? t("set.ui.ownOne")
          : t("set.ui.ownMany", { n: String(n) });
    }
  }
  return null;
}

function projectListRow(ctx) {
  return {
    kind: "list",
    id: "projects.list",
    label: levelLabel("projects"),
    rows: ctx.workspaces.map((w) => ({
      title: wsName(w),
      actions: [
        {
          label: t("pj.setup"),
          href: hrefFor("general", w),
          attrs: { "data-dn-open": hrefFor("general", w) },
        },
      ],
    })),
  };
}

const bodyCats = new Map();

function failedRow(r) {
  return {
    kind: "action",
    id: r.id,
    label: r.label,
    help: r.description,
    buttons: [],
    status: t("set.ui.rowFailed"),
  };
}

async function paneOf(c, level, ctx, counts, conv) {
  const rows = rowsOf(c.id);
  const base = {
    id: paneIdOf(c.id, level),
    title: c.label,
    desc: c.description ? esc(c.description) : undefined,
    terms: rows.map((r) => r.label).join(" "),
  };
  const kit = await Promise.all(
    rows.map(async (r) =>
      withSource(
        shellOf(r)
          ? await Promise.resolve(shellOf(r)(ctx, r)).catch(() => failedRow(r))
          : conv(r, ctx),
        sourceOf(r, c.id, ctx, counts),
      ),
    ),
  );
  if (kit.every(Boolean)) {
    bodyCats.delete(base.id);
    return {
      ...base,
      rows: [
        ...(c.id === "projects" ? [projectListRow(ctx)] : []),
        ...kit.flat(),
      ],
    };
  }
  const draw = settingRows(ctx, { redraw: () => {}, tag: () => "", wsName });
  bodyCats.set(base.id, c.id);
  return {
    ...base,
    body:
      (c.id === "projects" ? projectListHtml(ctx) : "") +
      `<div class="acct-rows">${rows.map(draw.drawRow).join("")}</div>`,
  };
}

const RECENT = "den-settings-recent-projects";
function recentProjects() {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function noteRecent(project) {
  try {
    localStorage.setItem(
      RECENT,
      JSON.stringify(
        [project, ...recentProjects().filter((x) => x !== project)].slice(
          0,
          12,
        ),
      ),
    );
  } catch {
    return;
  }
}

function navTree(ctx) {
  const at = (level) =>
    categoriesAt(level).map((c) => {
      const id = paneIdOf(c.id, level);
      return { id, title: c.label, href: hrefFor(id, null) };
    });
  const panes = categoriesAt("project").map((c) => ({
    id: paneIdOf(c.id, "project"),
    title: c.label,
  }));
  const colour = (w) => projectColour(wsPayload, w);
  return {
    levels: [
      { id: "den", label: levelLabel("den"), panes: at("den") },
      { id: "projects", label: levelLabel("projects"), panes: at("projects") },
    ],
    projects: ctx.workspaces.length
      ? {
          label: t("pj.title"),
          items: ctx.workspaces.map((w) => ({
            id: w,
            label: wsName(w),
            ...(colour(w) ? { color: `var(--pc-${colour(w)})` } : {}),
          })),
          panes,
          href: hrefFor("PANE", "PROJECT")
            .replace("PANE", "{pane}")
            .replace("PROJECT", "{project}"),
          recent: recentProjects().filter((w) => ctx.workspaces.includes(w)),
        }
      : undefined,
    level: current.level,
    ...(current.project ? { project: current.project } : {}),
  };
}

async function spec(pane, project) {
  const made = await ready();
  const { ctx } = made;
  if (project && ctx.workspaces.includes(project)) {
    current = { level: "project", project };
    noteRecent(project);
  } else current = { level: levelOf(pane, null), project: null };
  const level = current.level;
  if (level === "project") {
    ctx.workspace = current.project;
    await made.loadWorkspaceSettings();
  }
  const counts = level === "projects" ? await overrideCounts(made) : null;
  const conv = await converter();
  const panes = [];
  for (const c of categoriesAt(level))
    panes.push(await paneOf(c, level, ctx, counts, conv));
  const base = new URL(location.href);
  base.searchParams.delete("settings");
  const close = new URL(base);
  close.searchParams.delete("project");
  return {
    kind: "settings",
    title: t("n.settings"),
    nav: navTree(ctx),
    panes,
    current: pane || undefined,
    link: { label: t("set.ui.account"), href: "/?account=appearance" },
    base: base.pathname + base.search,
    closeHref: close.pathname + close.search,
    lang: shell()?.lang?.() || document.documentElement.lang || "en",
    words: { settingsFor: t("set.ui.settingsFor"), search: t("set.ui.search") },
  };
}

async function wireBody(pane, body) {
  const cat = bodyCats.get(pane);
  if (!cat || !body || body.dataset.denWired) return;
  body.dataset.denWired = "1";
  const made = await ready();
  const { ctx } = made;
  const rows = rowsOf(cat);
  const counts = cat === "defaults" ? await overrideCounts(made) : null;
  const host = body.querySelector(".acct-rows")?.parentElement ?? body;
  const kit = settingRows(ctx, { redraw: () => draw(), tag: () => "", wsName });
  function draw() {
    host.innerHTML =
      (cat === "projects" ? projectListHtml(ctx) : "") +
      `<div class="acct-rows">${rows.map(kit.drawRow).join("")}</div>`;
    wire();
  }
  function wire() {
    for (const r of rows) kit.wireRow(r);
    addNotes(host, cat, ctx, counts);
  }
  wire();
}

let saver = null;
async function saving() {
  if (saver) return saver;
  const { ctx } = await ready();
  const { shellSaver } = await import("/settings/ui/shell-rows.js");
  saver = shellSaver(() => shell().settings(), ctx);
  return saver;
}

window.addEventListener(
  "submit",
  (e) => {
    const f = e.target;
    const id = f?.dataset?.denAct;
    if (!id || !f.closest?.("dialog.dn")) return;
    e.preventDefault();
    e.stopPropagation();
    f.dispatchEvent(
      new CustomEvent("dn:action", {
        bubbles: true,
        detail: { action: `${id}|submit`, row: id },
      }),
    );
  },
  true,
);

document.addEventListener("dn:action", async (e) => {
  const dlg = e.target?.closest?.("dialog.dn");
  if (!dlg || !nav?.isOpen() || e.detail?.action == null) return;
  const { ctx } = await ready();
  const all = shell().settings();
  const r =
    all.find((x) => x.id === String(e.detail.action).split("|")[0]) ??
    all.find((x) => x.id === String(e.detail.row ?? "").split("|")[0]);
  let again = false;
  try {
    again = actOf(r)
      ? (await actOf(r)(e.detail.action, ctx, e.target)) !== false
      : await (await saving()).onAction(e.detail.action);
  } catch (err) {
    shell()?.errorToast?.(err);
  }
  if (again) await redrawPane();
});

async function redrawPane() {
  const dlg = nav?.dialog?.();
  const pane = dlg?.querySelector(".dn-pane:not([hidden])")?.dataset.pane;
  nav.reset?.();
  await nav.open(pane ?? null, {
    push: false,
    ctx: current.level === "project" ? { project: current.project } : {},
  });
}

function ensureCss() {
  for (const href of [
    "/kit/settings-shell.css",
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
  nav = mountSettingsShell({
    kind: "settings",
    keys: ["project"],
    fromUrl: false,
    src: (pane, c) => spec(pane, c?.project ?? null),
    onChange: async (id, value, el) => {
      const r = shell()
        .settings()
        .find((x) => x.id === String(id).split("|")[0]);
      if (!actOf(r) || !String(id).includes("|"))
        return (await saving()).onChange(id, value);
      const { ctx } = await ready();
      const drawn = el?.closest?.(
        '[data-dn-row="multipicker"], [data-dn-row="toggles"]',
      );
      if ((await actOf(r)(id, ctx, el, value)) !== false && !drawn)
        void redrawPane();
    },
    onPane: (pane, body) => void wireBody(pane, body),
  });
  return nav;
}

function paneFor(pane, level) {
  const cats = categoriesAt(level).map((c) => paneIdOf(c.id, level));
  if (pane && cats.includes(pane)) return pane;
  return cats[0] ?? null;
}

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
  return settingsNav().open(want, {
    opener: opener ?? null,
    ctx: level === "project" ? { project } : {},
  });
}
