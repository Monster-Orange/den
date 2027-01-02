import { mountSettingsShell } from "/kit/settings-shell.js";
import {
  redrawLine,
  viewerReadOnly,
  withLines,
} from "/settings/ui/setting-lines.js";
import { latestRun } from "/settings/ui/redraw-latest.js";
import { useDenDialog } from "/page-kit/ui/dialog-den.js";
import { localizeCategory, localizeRow, settingRows } from "/settings-page.js";
import { projectColour, projectLabel } from "/workspace-picker.js";
import { layoutRows, sectionOf } from "./settings-layout.js";
import { registerDenSettings, SETTING_LEVELS } from "./settings-registry.js";
import { escHtml as esc, submitRow } from "./settings-common.js";
import { hookOf } from "./shell-rows.js";
import "./settings-ui-hub-mounted.js";
import { ensureCss, loadSettings, once, shell, t } from "./popup-common.js";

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

let wsPayload = null;
const ready = once(async () => {
  const made = await loadSettings(
    shell().configInvalid?.() === true
      ? ["/api/scope"]
      : ["/api/scope", "/api/workspaces"],
  );
  const [scope, ws] = made.rest;
  made.ctx.scope = scope;
  wsPayload = ws;
  const all = Object.keys(ws?.workspaces || {});
  made.ctx.workspaces = all.length ? all : scope?.inView || [];
  return made;
});

const wsName = (slug) => {
  const name = wsPayload ? projectLabel(wsPayload, slug) : slug;
  return wsPayload?.focus === slug
    ? `${name} ${shell().tr("ws.defaultTag", "(default)")}`
    : name;
};

function here() {
  const q = new URLSearchParams(location.search);
  return { pane: q.get("settings"), project: q.get("project") };
}

function takeSearch() {
  const u = new URL(location.href);
  const typed = u.searchParams.get("q");
  if (!typed || !u.searchParams.has("settings")) return "";
  u.searchParams.delete("q");
  history.replaceState(history.state, "", u.pathname + u.search + u.hash);
  return typed;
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
const OWN_DEFAULT_LINE = new Set(["workspace.approvals_policy"]);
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
    if (
      (cat === "project-agents" || cat === "workspace") &&
      !OWN_DEFAULT_LINE.has(own)
    ) {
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

function scoped(row, r, ctx) {
  if (!row) return row;
  const file = ctx.data?.distribution?.file;
  const note =
    r.scope === "distribution"
      ? t(file ? "set.ui.setByIn" : "set.ui.setBy", { file })
      : "";
  const one = (x) => ({
    ...withSource(x, note),
    attrs: { ...x.attrs, "data-scope": r.scope ?? "user" },
  });
  return Array.isArray(row) ? row.map(one) : one(row);
}

function sourceOf(r, cat, ctx, counts) {
  for (const [own, def] of OVERRIDES) {
    if (r.id === own && cat !== "defaults" && !OWN_DEFAULT_LINE.has(own)) {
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
    label: t("set.ui.yourProjects"),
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
    failed: true,
  };
}

const drawn = new Map();
async function kitRowOf(r, ctx) {
  if (drawn.has(r.id)) {
    const kept = drawn.get(r.id);
    drawn.delete(r.id);
    return kept;
  }
  const row = await Promise.resolve(shellOf(r)(ctx, r)).catch((e) => {
    console.warn(`settings: ${r.id} failed to draw`, e);
    return null;
  });
  if (row) return row;
  console.warn(`settings: ${r.id} drew nothing`);
  return failedRow(r);
}

function foundBy(r) {
  const key = `set.${r.id}.find`;
  const words = t(key);
  return words === key ? "" : words;
}

function searched(r, made) {
  const terms = [foundBy(r), ...(r.keywords ?? [])].filter(Boolean).join(" ");
  const first = [made].flat()[0];
  if (terms && first) first.terms = terms;
  return made;
}

const termsOf = (c) =>
  rowsOf(c.id)
    .filter((r) => sectionOf(r) !== null)
    .flatMap((r) => [r.label, ...(r.keywords ?? []), foundBy(r)])
    .join(" ");

async function paneOf(c, level, ctx, counts, conv) {
  const rows = rowsOf(c.id);
  const base = {
    id: paneIdOf(c.id, level),
    title: c.label,
    desc: c.description ? esc(c.description) : undefined,
    terms: termsOf(c),
  };
  const readOnly = await viewerReadOnly();
  const kit = await Promise.all(
    rows.map(async (r) =>
      searched(
        r,
        await withLines(
          scoped(
            withSource(
              shellOf(r) ? await kitRowOf(r, ctx) : conv(r, ctx),
              sourceOf(r, c.id, ctx, counts),
            ),
            r,
            ctx,
          ),
          r,
          ctx,
          { t, readOnly },
        ),
      ),
    ),
  );
  if (kit.every(Boolean)) {
    bodyCats.delete(base.id);
    return {
      ...base,
      rows: [
        ...(c.id === "projects" ? [projectListRow(ctx)] : []),
        ...layoutRows(c.id, kit.flat(), t),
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

function navTree(ctx) {
  const at = (level) =>
    categoriesAt(level).map((c) => {
      const id = paneIdOf(c.id, level);
      const terms = termsOf(c);
      return { id, title: c.label, terms, href: hrefFor(id, null) };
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
        }
      : undefined,
    level: current.level,
    ...(current.project ? { project: current.project } : {}),
  };
}

const drawnPanes = new Map();
async function spec(pane, project) {
  const made = await ready();
  const { ctx } = made;
  if (project && ctx.workspaces.includes(project))
    current = { level: "project", project };
  else current = { level: levelOf(pane, null), project: null };
  const level = current.level;
  if (level === "project") {
    ctx.workspace = current.project;
    await made.loadWorkspaceSettings();
  }
  const counts = level === "projects" ? await overrideCounts(made) : null;
  const conv = await converter();
  const panes = [];
  for (const c of categoriesAt(level)) {
    const one = await paneOf(c, level, ctx, counts, conv);
    drawnPanes.set(c.id, one);
    panes.push(one);
  }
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

async function mountRows(body) {
  if (!body) return;
  const { ctx } = await ready();
  for (const r of shell().settings()) {
    const m = hookOf(r, "mounted");
    const el = m && body.querySelector(`[data-entry="${CSS.escape(r.id)}"]`);
    if (el) m(el, ctx);
  }
}

let saver = null;
async function saving() {
  if (saver) return saver;
  const { ctx } = await ready();
  const { shellSaver } = await import("/settings/ui/shell-rows.js");
  saver = shellSaver(() => shell().settings(), ctx);
  return saver;
}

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

async function refreshRow(id) {
  const { ctx } = await ready();
  const all = shell().settings();
  const r =
    all.find((x) => x.id === id.split("|")[0]) ??
    all.find((x) =>
      [x.id, `${x.id}|`, `${x.id}.`].some((k) => id.startsWith(k)),
    );
  if (!r || !shellOf(r)) return null;
  const rows = await kitRowOf(r, ctx);
  const readOnly = await viewerReadOnly();
  const next = [withLines(rows, r, ctx, { t, readOnly })]
    .flat()
    .find((x) => x?.id === id);
  if (next?.refresh) return next;
  if (next?.settle) return loadingRow(id) ? next : null;
  drawn.set(r.id, rows);
  void redrawPane();
  return null;
}

const loadingRow = (id) =>
  nav
    ?.dialog?.()
    ?.querySelector(`[data-dn-row="action"][data-entry="${CSS.escape(id)}"]`);

const redrawPane = latestRun(() => redrawNow());

async function redrawNow() {
  const dlg = nav?.dialog?.();
  const pane =
    dlg?.querySelector(".dn-pane:not([hidden])")?.dataset.pane ||
    dlg?.dataset.dnCurrent;
  nav.reset?.();
  await nav.open(pane ?? null, {
    push: false,
    ctx: current.level === "project" ? { project: current.project } : {},
  });
}

const ensureCssHere = () =>
  ensureCss([
    "/kit/settings-shell.css",
    "/kit/group-header.css",
    "/settings/ui/settings-rows.css",
    "/settings/ui/settings-widgets.css",
  ]);

const REACT_PANES = new Set([
  "agents",
  "tests",
  "general",
  "server",
  "github",
  "updates",
  "embed",
]);
const reactMounted = new WeakMap();
const reactOwned = new Map();
const reactPanes = new Set();

async function saveThroughClient(id, value) {
  const saver = await saving();
  const own = reactOwned.get(id);
  if (!own || !window.denQuery) return saver.onChange(id, value);
  let res;
  await window.denQuery.save(
    ["settings", own.pane],
    async () => {
      res = await saver.onChange(id, value);
      return own.fresh();
    },
    {
      also: [...reactPanes]
        .filter((p) => p !== own.pane)
        .map((p) => ["settings", p]),
    },
  )(null);
  return res;
}

async function mountReactPane(pane, body) {
  if (reactMounted.has(body)) return;
  reactMounted.set(body, null);
  body.setAttribute("data-react-pending", "");
  try {
    await mountReactPaneNow(pane, body);
  } finally {
    if (!reactMounted.get(body)) body.removeAttribute("data-react-pending");
  }
}

async function mountReactPaneNow(pane, body) {
  const cat = categoriesAt("den").find((c) => paneIdOf(c.id, "den") === pane);
  if (!cat) return;
  const [{ mountOverlay, reactable }, made, conv] = await Promise.all([
    import("/islands/settings.js"),
    ready(),
    converter(),
  ]);
  const { ctx } = made;
  const fresh = async () => {
    ctx.data = await made.getJson("/api/settings");
    const again = await paneOf(cat, "den", ctx, null, conv);
    return { rows: again.rows ?? [] };
  };
  const drawn = drawnPanes.get(cat.id);
  drawnPanes.delete(cat.id);
  const rows = drawn?.rows ?? (await fresh()).rows;
  for (const r of rows) if (reactable(r)) reactOwned.set(r.id, { pane, fresh });
  reactPanes.add(pane);
  window.denQuery.client.setQueryData(["settings", pane], { rows });
  reactMounted.set(
    body,
    mountOverlay(body, {
      pane,
      lang: shell()?.lang?.() || document.documentElement.lang || "en",
      key: ["settings", pane],
      load: fresh,
      rowsOf: (d) => d.rows,
    }),
  );
}

let nav = null;
function settingsNav() {
  if (nav) return nav;
  const styled = ensureCssHere();
  registerDenSettings(shell());
  useDenDialog();
  nav = mountSettingsShell({
    kind: "settings",
    keys: ["project"],
    fromUrl: false,
    src: async (pane, c) => {
      const drawn = await spec(pane, c?.project ?? null);
      await styled;
      return drawn;
    },
    onChange: async (id, value, el) => {
      const r = shell()
        .settings()
        .find((x) => x.id === String(id).split("|")[0]);
      if (!actOf(r) || !String(id).includes("|")) {
        const res = await saveThroughClient(id, value);
        const { ctx: saved } = await ready();
        await redrawLine(
          nav?.dialog?.(),
          String(id).split("|")[0],
          r,
          saved,
          t,
        );
        const { noticesInPlace } = await import("/settings/ui/shell-rows.js");
        noticesInPlace(
          nav?.dialog?.(),
          r ? rowsOf(r.category) : [],
          (await ready()).ctx,
        );
        return res;
      }
      const { ctx } = await ready();
      const drawn = el?.closest?.(
        '[data-dn-row="multipicker"], [data-dn-row="toggles"]',
      );
      const row = el?.closest?.("[data-dn-row]");
      const footerRedraws = row && !row.hasAttribute("data-dn-apply");
      if (
        (await actOf(r)(id, ctx, el, value)) !== false &&
        !drawn &&
        !footerRedraws
      )
        void redrawPane();
    },
    onSubmit: async (_rowId, form, submitter) => {
      const { ctx } = await ready();
      return submitRow(form, submitter, shell().settings(), actOf, ctx);
    },
    refreshRow,
    onPane: (pane, body) => {
      void wireBody(pane, body);
      void mountRows(body);
      if (REACT_PANES.has(pane) && current.level !== "project" && body)
        void mountReactPane(pane, body);
    },
  });
  return nav;
}

function paneFor(pane, level) {
  const cats = categoriesAt(level).map((c) => paneIdOf(c.id, level));
  if (pane && cats.includes(pane)) return pane;
  return cats[0] ?? null;
}

function rowNamed(rows, head, tail) {
  const row = rows.find((r) => r.id === head);
  if (row) return { row, key: tail };
  const many = rows.find(
    (r) => r.control?.type === "keyed" && head.startsWith(`${r.id}.`),
  );
  return { row: many, key: many && head.slice(many.id.length + 1) };
}

export async function openSettings(pane, opener, o = {}) {
  const { ctx } = await ready();
  let project = o.project !== undefined ? o.project : here().project;
  const reads = /^project-agents\.reads\.(.+)$/.exec(String(pane ?? ""));
  const [head, tail] = reads
    ? ["workspace.agent_reads", reads[1]]
    : String(pane ?? "").split("|");
  const { row, key } = rowNamed(shell().settings(), head, tail);
  if (row) pane = row.category;
  const entry = key ? `${row.id}|${key}` : row?.id;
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
  const typed = takeSearch();
  await settingsNav().open(typed ? null : want, {
    opener: opener ?? null,
    ctx: level === "project" ? { project } : {},
    entry,
  });
  if (new URLSearchParams(location.search).has("persona"))
    void (await import("/persona-pane.js")).openLinked();
  const box = typed && settingsNav().dialog()?.querySelector(".dn-q");
  if (!box) return;
  box.value = typed;
  box.dispatchEvent(new Event("input", { bubbles: true }));
}
