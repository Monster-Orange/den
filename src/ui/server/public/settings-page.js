import { groupHeaderHtml } from "/kit/group-header.js";
import { projectLabel } from "./workspace-picker.js";

export function terms(q) {
  return String(q || "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

export function rowMatches(row, q) {
  const ts = terms(q);
  if (!ts.length) return true;
  const hay = [
    row.label,
    row.description,
    row.en?.label,
    row.en?.description,
    ...(row.keywords || []),
  ]
    .join(" ")
    .toLowerCase();
  return ts.every((t) => hay.includes(t));
}

export function localizeRow(r, tr) {
  if (typeof tr !== "function") return r;
  const k = `set.${r.id}`;
  const own = r.messages;
  const control =
    r.control && Array.isArray(r.control.options)
      ? {
          ...r.control,
          options: r.control.options.map((o) => ({
            ...o,
            label: tr(`${k}.o.${o.value}`, o.label, own),
          })),
        }
      : r.control;
  return {
    ...r,
    en: { label: r.label, description: r.description },
    label: tr(k, r.label, own),
    description: tr(`${k}.d`, r.description, own),
    control,
  };
}

export function localizeCategory(c, tr) {
  if (typeof tr !== "function") return c;
  const k = `setc.${c.id}`;
  return {
    ...c,
    label: tr(k, c.label, c.messages),
    description: tr(`${k}.d`, c.description, c.messages),
  };
}

export function sections(categories, rows, q) {
  const out = [];
  const ordered = rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.order ?? 100) - (b.r.order ?? 100) || a.i - b.i)
    .map((x) => x.r);
  for (const c of categories) {
    const rs = ordered.filter((r) => r.category === c.id && rowMatches(r, q));
    if (rs.length) out.push({ category: c, rows: rs });
  }
  return out;
}

export function levelGroups(list, levels) {
  const out = [];
  for (const level of levels) {
    const secs = list.filter((s) => (s.category.level || "den") === level.id);
    if (secs.length) out.push({ level, sections: secs });
  }
  return out;
}

const PANES = {
  general: ["den", "workspace"],
  projects: ["projects", "projects"],
  defaults: ["defaults", "defaults"],
  agents: ["agents", "project-agents"],
};

export function paneCategory(pane, project) {
  if (!pane) return null;
  const p = PANES[pane];
  return p ? p[project ? 1 : 0] : pane;
}

export function readLocation(loc) {
  const params = new URLSearchParams(loc.search || "");
  const hash = decodeURIComponent(String(loc.hash || "").replace(/^#/, ""));
  const pane = paneCategory(params.get("settings"), !!params.get("project"));
  return { category: hash || pane || null, q: params.get("q") || "" };
}

export function settingsUrl(loc, { category, q }) {
  const params = new URLSearchParams(loc.search || "");
  if (q) params.set("q", q);
  else params.delete("q");
  const search = params.toString();
  return (
    (loc.pathname || "/settings") +
    (search ? "?" + search : "") +
    (category ? "#" + encodeURIComponent(category) : "")
  );
}

const EN_FALLBACK = {
  "set.ui.countNone": "No settings match",
  "set.ui.count": "{n} settings match",
  "set.ui.count.one": "{n} setting matches",
  "set.ui.scopeDist": "Distribution · read-only",
  "set.ui.scopeWs": "Project setup · {ws}",
  "set.ui.scopeWsNone": "Project setup",
  "set.ui.scopeUser": "User",
};
function enT(key, vars) {
  const k =
    vars && vars.n === 1 && EN_FALLBACK[`${key}.one`] ? `${key}.one` : key;
  return String(EN_FALLBACK[k] ?? key).replace(/\{(\w+)\}/g, (m, x) =>
    vars && vars[x] != null ? String(vars[x]) : m,
  );
}

export function countText(n, t = enT) {
  if (!n) return t("set.ui.countNone");
  return t("set.ui.count", { n });
}

export function scopeText(row, workspace, t = enT) {
  if (row.scope === "distribution") return t("set.ui.scopeDist");
  if (row.scope === "workspace")
    return workspace
      ? t("set.ui.scopeWs", { ws: workspace })
      : t("set.ui.scopeWsNone");
  return t("set.ui.scopeUser");
}

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const slug = (id) => String(id).replace(/[^a-zA-Z0-9_-]/g, "-");
const SWATCHES = ["accent", "ok", "warn", "bad", "bg", "surface", "text"];
export const ANCHOR_MS = 10_000;
export const MARK_MS = 2_500;

function saveSlot(url, body) {
  const paths = (v, at) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.keys(v).flatMap((k) => paths(v[k], at ? `${at}.${k}` : k))
      : [at];
  return ["save", url, body.workspace, paths(body, "").join(",")]
    .filter(Boolean)
    .join(":");
}

export function settingsCtx(deps) {
  const shell = deps.shell;
  const ctx = {
    data: {},
    appearance: {},
    scope: null,
    workspace: null,
    workspaces: [],
    wsSettings: null,
    shell,
    post,
    setAppearance: async (patch) => {
      await deps.appearance.setAppearance(patch);
      ctx.appearance = deps.appearance.appearanceState();
      return true;
    },
    saveWorkspace,
  };
  const CONTROL = "button, input, select, textarea";
  let last = null;
  const note = (e) => {
    last = e.target?.closest?.(CONTROL) ?? last;
  };
  globalThis.document?.addEventListener?.("click", note, true);
  globalThis.document?.addEventListener?.("change", note, true);
  const pressed = () => {
    const el = last?.isConnected ? last : globalThis.document?.activeElement;
    return el?.matches?.(CONTROL) ? el : undefined;
  };
  Object.defineProperty(ctx, "pressed", { get: pressed });

  async function getJson(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  }
  function busySave(url, body) {
    const sh = window.denShell;
    const run = (headers) => sh.api("POST", url, body, { headers });
    if (!sh?.busyAction) return run({}).catch(() => null);
    return sh.busyAction("save", run, {
      button: pressed(),
      slot: saveSlot(url, body),
      toastFast: false,
    });
  }
  async function post(patch) {
    const reply = await busySave("/api/settings", patch);
    if (!reply) return false;
    for (const [k, v] of Object.entries(reply))
      if (k !== "ok" && v !== undefined) ctx.data[k] = v;
    return true;
  }
  async function saveWorkspace(patch) {
    if (!ctx.workspace) return false;
    const reply = await busySave("/api/workspaces/settings", {
      workspace: ctx.workspace,
      ...patch,
    });
    if (!reply) return false;
    const { ok: _ok, ...fields } = reply;
    ctx.wsSettings = { ...(ctx.wsSettings || {}), ...fields };
    return true;
  }
  async function loadWorkspaceSettings() {
    if (window.denShell?.configInvalid?.() === true) {
      ctx.wsSettings = null;
      return;
    }
    ctx.wsSettings = ctx.workspace
      ? await getJson(
          `/api/workspaces/settings?workspace=${encodeURIComponent(ctx.workspace)}`,
        ).catch(() => null)
      : null;
  }
  return { ctx, getJson, loadWorkspaceSettings };
}

export function settingRows(ctx, { redraw, tag, wsName }) {
  const shell = ctx.shell;
  const L = (k, v) => shell.t(k, v);
  const $ = (id) => document.getElementById(id);
  const pending = new Map();
  const PENDING_TYPES = [
    "toggle",
    "number",
    "select",
    "text",
    "seg",
    "theme",
    "radio",
  ];
  function value(r) {
    if (pending.has(r.id)) return pending.get(r.id).v;
    try {
      return r.read(ctx);
    } catch {
      return undefined;
    }
  }
  function opts(o) {
    const v = typeof o === "function" ? o(ctx) : o;
    return Array.isArray(v) ? v : [];
  }
  function drawsItself(r) {
    return (
      r.control?.type === "custom" && typeof r.control.render === "function"
    );
  }
  function drawRow(r) {
    const id = slug(r.id);
    const lid = `l-${id}`;
    const cid = `c-${id}`;
    const did = `d-${id}`;
    const v = value(r);
    const t = r.control?.type || "readonly";
    const ro = !r.write && !drawsItself(r);
    const single = ["number", "select", "toggle", "text"].includes(t);
    const label = single
      ? `<label class="l" id="${lid}" for="${cid}">${esc(r.label)}</label>`
      : `<span class="l" id="${lid}">${esc(r.label)}</span>`;
    const desc = `aria-describedby="${did}"`;
    let ctl = "";
    if (ro || t === "readonly") {
      ctl = `<output class="set-ro" id="${cid}" aria-labelledby="${lid}" ${desc}>${esc(v ?? "")}</output>`;
    } else if (t === "seg" || t === "theme") {
      ctl =
        `<div class="seg" role="group" aria-labelledby="${lid}" ${desc}>` +
        opts(r.control.options)
          .map(
            (o) =>
              `<button type="button" data-v="${esc(o.value)}" data-focus-key="${id}:${esc(o.value)}" aria-pressed="${String(o.value) === String(v) || !!o.selected}">${esc(o.label)}</button>`,
          )
          .join("") +
        "</div>";
      if (t === "theme") {
        const notice = r.control.notice?.(ctx);
        ctl +=
          (notice
            ? `<p class="set-warn" role="status">${esc(notice)}</p>`
            : "") +
          `<div class="swatches" aria-label="${esc(L("set.ui.swatches"))}" role="img">${swatches()}</div>`;
      }
    } else if (t === "radio") {
      ctl =
        `<div class="set-radios" role="radiogroup" aria-labelledby="${lid}" ${desc}>` +
        opts(r.control.options)
          .map(
            (o) =>
              `<label class="set-radio${o.disabled ? " off" : ""}"><input type="radio" name="${cid}" value="${esc(o.value)}" data-focus-key="${id}:${esc(o.value)}"${String(o.value) === String(v) ? " checked" : ""}${o.disabled ? " disabled" : ""}>` +
              `<span>${esc(o.label)}</span>${(o.tags || [])
                .filter(Boolean)
                .map((x) => `<span class="set-tag">${esc(x)}</span>`)
                .join("")}</label>`,
          )
          .join("") +
        "</div>";
    } else if (t === "select") {
      ctl =
        `<select id="${cid}" data-focus-key="${id}" ${desc}>` +
        opts(r.control.options)
          .map(
            (o) =>
              `<option value="${esc(o.value)}"${String(o.value) === String(v) ? " selected" : ""}>${esc(o.label)}</option>`,
          )
          .join("") +
        "</select>";
      const notice = r.control.notice?.(ctx);
      if (notice) ctl += `<p class="set-warn" role="status">${esc(notice)}</p>`;
    } else if (t === "number") {
      const c = r.control;
      ctl =
        `<input type="number" id="${cid}" data-focus-key="${id}" value="${esc(v)}"` +
        (c.min != null ? ` min="${c.min}"` : "") +
        (c.max != null ? ` max="${c.max}"` : "") +
        (c.step != null ? ` step="${c.step}"` : "") +
        ` ${desc}>` +
        (c.unit
          ? `<span class="set-unit" aria-hidden="true">${esc(c.unit)}</span>`
          : "");
    } else if (t === "text") {
      const ml = r.control.maxLength;
      const max = Number.isInteger(ml) ? ` maxlength="${ml}"` : "";
      ctl = `<input type="text" id="${cid}" data-focus-key="${id}" value="${esc(v)}"${max} ${desc}>`;
    } else if (t === "toggle") {
      ctl = `<input type="checkbox" class="set-check" id="${cid}" data-focus-key="${id}"${v ? " checked" : ""} ${desc}>`;
      const notice = r.control.notice?.(ctx);
      if (notice) ctl += `<p class="set-warn" role="status">${esc(notice)}</p>`;
    } else if (t === "langmap") {
      const map = v || {};
      const eds = opts(r.control.options);
      ctl =
        `<div class="set-langs" role="group" aria-labelledby="${lid}" ${desc}>` +
        opts(r.control.languages)
          .map((l) => {
            const sid = `${cid}-${slug(l.key)}`;
            return (
              `<div class="set-lang"><label for="${sid}">${esc(l.name)}</label>` +
              `<select id="${sid}" data-lang="${esc(l.key)}" data-focus-key="${sid}">` +
              `<option value="">${esc(L("set.ui.inherit"))}</option>` +
              eds
                .map(
                  (e) =>
                    `<option value="${esc(e.value)}"${map[l.key] === e.value ? " selected" : ""}>${esc(e.label)}</option>`,
                )
                .join("") +
              "</select></div>"
            );
          })
          .join("") +
        "</div>";
    } else if (t === "navlist") {
      ctl = navlist(r, v, lid, desc);
    } else if (t === "pins") {
      const pins = v || [];
      ctl = pins.length
        ? `<div class="navlist" role="list" aria-labelledby="${lid}" ${desc}>` +
          pins
            .map(
              (p, i) =>
                `<div class="it" role="listitem"><span class="nm den-mono">${esc(p)}</span>` +
                `<button type="button" class="den-btn sm" data-pin-move="${esc(p)}" data-d="-1" data-focus-key="pin-up-${esc(p)}"${i === 0 ? " disabled" : ""} aria-label="${esc(L("set.ui.moveUp", { name: p }))}">↑</button>` +
                `<button type="button" class="den-btn sm" data-pin-move="${esc(p)}" data-d="1" data-focus-key="pin-down-${esc(p)}"${i === pins.length - 1 ? " disabled" : ""} aria-label="${esc(L("set.ui.moveDown", { name: p }))}">↓</button>` +
                `<button type="button" class="den-btn sm" data-pin-remove="${esc(p)}" data-focus-key="pin-x-${esc(p)}" aria-label="${esc(L("set.ui.unpinX", { name: p }))}">${esc(L("act.unpin"))}</button></div>`,
            )
            .join("") +
          "</div>"
        : `<output class="set-ro" aria-labelledby="${lid}" ${desc}>${esc(L("set.ui.noPins"))}</output>`;
    } else if (t === "workspace-editor") {
      ctl = wsEditor(v, lid, cid, desc);
    } else if (t === "custom") {
      ctl = `<div class="set-custom" id="${cid}" role="group" aria-labelledby="${lid}" ${desc}></div>`;
    }
    const dist = r.scope === "distribution";
    const note = dist
      ? ` ${esc(
          ctx.data.distribution?.file
            ? L("set.ui.setByIn", { file: ctx.data.distribution.file })
            : L("set.ui.setBy"),
        )}`
      : "";
    return (
      `<div class="set-row" id="setting-${id}" data-setting="${esc(r.id)}" data-scope="${esc(r.scope)}">` +
      `<div class="row">${label}<div class="ctl">${ctl}</div>` +
      (r.scope === "distribution"
        ? `<span class="set-scope" data-scope="${esc(r.scope)}">${esc(scopeText(r, null, L))}</span>`
        : "") +
      "</div>" +
      `<div class="d${r.helpInControl ? " den-sr" : ""}" id="${did}">${esc(r.description)}${note}${tag(r.from)}</div>` +
      `<span class="set-saved" role="status" id="s-${id}"></span>` +
      "</div>"
    );
  }
  function navlist(r, v, lid, desc) {
    const hidden = (v && v.hidden) || [];
    const items = shell.orderedNav();
    const groups = shell.groups();
    const gl = (id) => {
      const g = groups.find((x) => x.id === id);
      return g ? shell.t(g.label) : id;
    };
    return (
      `<div class="navlist" role="list" aria-labelledby="${lid}" ${desc}>` +
      items
        .map((n, i) => {
          const off = hidden.includes(n.id);
          const name = shell.t(n.label);
          const sameGroup = (j) => items[j] && items[j].group === n.group;
          return (
            `<div class="it${off ? " off" : ""}" role="listitem"><span class="nm">${esc(name)} <span class="set-grp">· ${esc(gl(n.group))}</span>${tag(n.from)}</span>` +
            `<button type="button" class="den-btn sm" data-move="${esc(n.id)}" data-d="-1" data-focus-key="nav-up-${esc(n.id)}"${sameGroup(i - 1) ? "" : " disabled"} aria-label="${esc(L("set.ui.moveUp", { name }))}">↑</button>` +
            `<button type="button" class="den-btn sm" data-move="${esc(n.id)}" data-d="1" data-focus-key="nav-down-${esc(n.id)}"${sameGroup(i + 1) ? "" : " disabled"} aria-label="${esc(L("set.ui.moveDown", { name }))}">↓</button>` +
            `<button type="button" class="den-btn sm" data-hide="${esc(n.id)}" data-focus-key="nav-hide-${esc(n.id)}" aria-pressed="${off}" aria-label="${esc(L(off ? "set.ui.showX" : "set.ui.hideX", { name }))}">${esc(L(off ? "set.ui.show" : "set.ui.hide"))}</button></div>`
          );
        })
        .join("") +
      "</div>"
    );
  }
  function wsEditor(v, lid, cid, desc) {
    if (!ctx.workspace)
      return `<output class="set-ro" aria-labelledby="${lid}" ${desc}>${esc(L("set.ui.noProject"))}</output>`;
    const eds = ctx.data.editors || [];
    const def =
      eds.find(
        (e) => e.key === (ctx.data.editor ?? eds.find((x) => x.available)?.key),
      )?.name || L("set.ui.none");
    const radio = (val, name, tagText) =>
      `<label class="set-radio"><input type="radio" name="${cid}" value="${esc(val)}" data-focus-key="ws-ed-${esc(val)}"${(v || "") === val ? " checked" : ""}>` +
      `<span>${esc(name)}</span>${tagText ? `<span class="set-tag">${esc(tagText)}</span>` : ""}</label>`;
    return (
      `<div class="set-radios" role="radiogroup" aria-labelledby="${lid}" ${desc}>` +
      radio("", L("set.ui.default"), def) +
      eds
        .filter((e) => e.available)
        .map((e) =>
          radio(e.key, e.name, e.terminal ? L("set.ui.terminalTag") : null),
        )
        .join("") +
      "</div>"
    );
  }
  function swatches() {
    const cs = getComputedStyle(document.documentElement);
    return SWATCHES.map((n) => {
      const c = cs.getPropertyValue(`--${n}`).trim();
      return `<div class="sw" style="background:${esc(c)}" title="--${n} ${esc(c)}"><span>${esc(n)}</span></div>`;
    }).join("");
  }

  async function save(r, v) {
    const el = $(`s-${slug(r.id)}`);
    let ok = false;
    const mine = { v };
    if (PENDING_TYPES.includes(r.control?.type)) pending.set(r.id, mine);
    try {
      ok = (await r.write(v, ctx)) !== false;
    } catch {
      ok = false;
    } finally {
      if (pending.get(r.id) === mine) pending.delete(r.id);
    }
    redraw();
    const again = $(`s-${slug(r.id)}`) || el;
    if (!again) return;
    again.className = "set-saved " + (ok ? "ok" : "bad");
    again.textContent = L(ok ? "set.ui.saved" : "set.ui.saveFailed");
    if (ok)
      setTimeout(() => {
        if (again.isConnected) again.textContent = "";
      }, 2000);
  }
  function wireRow(r) {
    if (!r.write && !drawsItself(r)) return;
    const row = $(`setting-${slug(r.id)}`);
    if (!row) return;
    const t = r.control?.type;
    if (t === "seg" || t === "theme")
      row.querySelectorAll(".seg button").forEach((b) =>
        b.addEventListener("click", () => {
          if (b.getAttribute("aria-pressed") === "true") return;
          save(r, b.dataset.v);
        }),
      );
    else if (t === "radio")
      row
        .querySelectorAll('input[type="radio"]')
        .forEach((i) => i.addEventListener("change", () => save(r, i.value)));
    else if (t === "select" || t === "text")
      row
        .querySelector(".ctl select, .ctl input")
        ?.addEventListener("change", (e) => save(r, e.target.value));
    else if (t === "number")
      row.querySelector(".ctl input")?.addEventListener("change", (e) => {
        const n = Number(e.target.value);
        if (!Number.isFinite(n)) return;
        const c = r.control;
        if ((c.min != null && n < c.min) || (c.max != null && n > c.max)) {
          e.target.reportValidity?.();
          return;
        }
        save(r, n);
      });
    else if (t === "toggle")
      row
        .querySelector(".ctl input")
        ?.addEventListener("change", (e) => save(r, e.target.checked));
    else if (t === "langmap")
      row.querySelectorAll("select[data-lang]").forEach((s) =>
        s.addEventListener("change", () => {
          const map = {};
          row.querySelectorAll("select[data-lang]").forEach((x) => {
            if (x.value) map[x.dataset.lang] = x.value;
          });
          save(r, map);
        }),
      );
    else if (t === "navlist")
      row.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b || b.disabled) return;
        const cur = value(r) || { hidden: [], order: [] };
        if (b.dataset.hide) {
          const id = b.dataset.hide;
          const hidden = cur.hidden.includes(id)
            ? cur.hidden.filter((x) => x !== id)
            : [...cur.hidden, id];
          save(r, { hidden });
        } else if (b.dataset.move) {
          const ids = shell.orderedNav().map((n) => n.id);
          const i = ids.indexOf(b.dataset.move);
          const j = i + Number(b.dataset.d);
          if (i < 0 || j < 0 || j >= ids.length) return;
          [ids[i], ids[j]] = [ids[j], ids[i]];
          save(r, { order: ids });
        }
      });
    else if (t === "pins")
      row.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b || b.disabled) return;
        const pins = (value(r) || []).slice();
        if (b.dataset.pinRemove)
          save(
            r,
            pins.filter((p) => p !== b.dataset.pinRemove),
          );
        else if (b.dataset.pinMove) {
          const i = pins.indexOf(b.dataset.pinMove);
          const j = i + Number(b.dataset.d);
          if (i < 0 || j < 0 || j >= pins.length) return;
          [pins[i], pins[j]] = [pins[j], pins[i]];
          save(r, pins);
        }
      });
    else if (t === "workspace-editor")
      row.addEventListener("change", (e) => {
        if (e.target.type === "radio" && e.target.checked)
          save(r, e.target.value);
      });
    else if (t === "custom" && typeof r.control.render === "function") {
      const host = row.querySelector(".set-custom");
      r.control.render(host, ctx, {
        value: value(r),
        save: (v) => save(r, v),
      });
    }
  }
  return { drawRow, wireRow };
}

export async function mountSettings(deps) {
  const shell = deps.shell;
  const L = (k, v) => shell.t(k, v);
  let wsPayload = null;
  const wsName = (slug) => (wsPayload ? projectLabel(wsPayload, slug) : slug);
  const $ = (id) => document.getElementById(id);
  const body = $("set-body");
  const navEl = $("set-nav");
  navEl.setAttribute("aria-label", shell.t("set.ui.cats"));
  const search = $("set-q");
  const count = $("set-count");
  const scroller = $("den-content");

  const { ctx, getJson, loadWorkspaceSettings } = settingsCtx(deps);

  const [data, appearance, scope] = await Promise.all([
    getJson("/api/settings").catch(() => null),
    deps.appearance.ensureAppearance().catch(() => ({})),
    getJson("/api/scope").catch(() => null),
  ]);
  wsPayload =
    shell.configInvalid?.() === true
      ? null
      : await getJson("/api/workspaces").catch(() => null);
  if (!data) {
    body.innerHTML = `<div class="empty"><b>${esc(L("set.ui.loadFailed"))}</b> ${esc(L("set.ui.reload"))}</div>`;
    return;
  }
  ctx.data = data;
  ctx.appearance = appearance;
  ctx.scope = scope;
  const allProjects = Object.keys(wsPayload?.workspaces || {});
  ctx.workspaces = allProjects.length ? allProjects : scope?.inView || [];
  const q = new URLSearchParams(location.search);
  const wanted = q.get("project") || q.get("ws");
  const inScope =
    scope && scope.scope !== "all" ? scope.scope : (scope?.focus ?? null);
  ctx.workspace = ctx.workspaces.includes(wanted)
    ? wanted
    : ctx.workspaces.includes(inScope)
      ? inScope
      : (ctx.workspaces[0] ?? null);
  ctx.askWorkspace = false;
  await loadWorkspaceSettings();

  let state = readLocation(location);
  search.value = state.q;

  function tag(from) {
    return from
      ? ` <span class="den-tagx" title="${esc(L("set.ui.from", { from }))}">${esc(from)}</span>`
      : "";
  }
  function currentCategory(list) {
    const ids = list.map((s) => s.category.id);
    if (ids.includes(state.category)) return state.category;
    const lv = list.find((s) => (s.category.level || "den") === state.category);
    if (lv) return lv.category.id;
    const holds = list.find((s) => s.rows.some((r) => r.id === state.category));
    return holds ? holds.category.id : (ids[0] ?? null);
  }
  const levels = deps.levels || [{ id: "den", label: "" }];
  function levelLabel(level) {
    if (level.id === "project" && ctx.workspace) return wsName(ctx.workspace);
    return shell.tr
      ? shell.tr(`set.level.${level.id}`, level.label)
      : level.label;
  }
  function navLink({ category: c, rows }, cur) {
    return (
      `<a class="set-ni" href="${esc(catHref(c))}" data-cat="${esc(c.id)}"${c.id === cur ? ' aria-current="true"' : ""}>` +
      `<span class="set-ni-l">${esc(c.label)}</span>${tag(c.from)}` +
      (state.q
        ? `<span class="den-bdg" aria-label="${esc(L("set.ui.matching", { n: rows.length }))}">${rows.length}</span>`
        : "") +
      "</a>"
    );
  }
  function catHref(c) {
    return c.level === "project" && ctx.workspace
      ? `?project=${encodeURIComponent(ctx.workspace)}#${c.id}`
      : `#${c.id}`;
  }
  function contextOf(all) {
    if (new URLSearchParams(location.search).get("project")) return "project";
    const at = state.category;
    if (!at) return "den";
    if (
      levels.some((l) => l.id === at) &&
      !all.some((x) => x.category.id === at)
    )
      return at;
    const sec =
      all.find((x) => x.category.id === at) ||
      all.find((x) => x.rows.some((r) => r.id === at));
    return sec ? sec.category.level || "den" : "den";
  }
  function contexts() {
    return [
      {
        id: "den",
        label: levelLabel({ id: "den", label: "This Den" }),
        href: "/settings?settings=general",
      },
      {
        id: "projects",
        label: levelLabel({ id: "projects", label: "All projects" }),
        href: "/settings?settings=projects",
      },
      ...ctx.workspaces.map((w) => ({
        id: `project:${w}`,
        label: wsName(w),
        href: `/settings?settings=general&project=${encodeURIComponent(w)}`,
      })),
    ];
  }
  function contextsHtml(here) {
    const list = contexts();
    const forL = L("set.ui.settingsFor");
    return (
      `<div class="set-ctx">` +
      `<nav class="set-ctx-list" aria-label="${esc(forL)}">` +
      groupHeaderHtml({ name: esc(forL), slug: "for" }) +
      list
        .map(
          (c) =>
            `<a class="set-ni" href="${esc(c.href)}" data-context="${esc(c.id)}"${c.id === here ? ' aria-current="true"' : ""}><span class="set-ni-l">${esc(c.label)}</span></a>`,
        )
        .join("") +
      "</nav>" +
      `<label class="set-ctx-pick"><span class="den-sr">${esc(forL)}</span>` +
      `<select data-context-pick data-focus-key="set-ctx">${list
        .map(
          (c) =>
            `<option value="${esc(c.href)}"${c.id === here ? " selected" : ""}>${esc(forL)}: ${esc(c.label)}</option>`,
        )
        .join("")}</select></label>` +
      "</div>"
    );
  }
  function drawNav(list) {
    const cur = currentCategory(list);
    const c = contextOf(allSections());
    const here = c === "project" ? `project:${ctx.workspace}` : c;
    const label = contexts().find((x) => x.id === here)?.label || "";
    const h1 = document.querySelector(".ph h1");
    if (h1)
      h1.textContent =
        label && !state.q ? `${L("n.settings")} · ${label}` : L("n.settings");
    navEl.innerHTML =
      contextsHtml(here) +
      levelGroups(list, levels)
        .map(
          ({ level, sections: secs }) =>
            `<div class="set-ng" role="group" data-level="${esc(level.id)}" aria-label="${esc(levelLabel(level))}">` +
            (state.q
              ? groupHeaderHtml({
                  name: esc(levelLabel(level)),
                  slug: level.id,
                })
              : "") +
            secs.map((x) => navLink(x, cur)).join("") +
            "</div>",
        )
        .join("") +
      `<div class="set-foot"><a href="?account=appearance" data-acct-open>` +
      `<span>${esc(L("set.ui.account"))}</span> <span aria-hidden="true">↗</span></a></div>`;
  }
  function localSections() {
    const all = allSections();
    if (state.q) return all;
    const c = contextOf(all);
    return all.filter((x) => (x.category.level || "den") === c);
  }
  function allSections() {
    const tr = shell.tr;
    const rows = shell.settings().filter(rowShown);
    return sections(
      shell.settingsCategories().map((c) => localizeCategory(c, tr)),
      rows.map((r) => localizeRow(r, tr)),
      state.q,
    );
  }
  function rowShown(r) {
    if (r.account) return false;
    try {
      return typeof r.shown !== "function" || r.shown(ctx) !== false;
    } catch {
      return true;
    }
  }
  function draw() {
    const list = localSections();
    const total = list.reduce((n, s) => n + s.rows.length, 0);
    count.textContent = state.q ? countText(total, L) : "";
    drawNav(list);
    const keep = document.activeElement?.dataset?.focusKey || null;
    body.innerHTML = list.length
      ? levelGroups(list, levels)
          .map(
            ({ level, sections: secs }) =>
              `<div class="set-lv" id="lv-${esc(level.id)}" data-level="${esc(level.id)}">` +
              (state.q
                ? groupHeaderHtml({
                    name: esc(levelLabel(level)),
                    slug: level.id,
                  })
                : "") +
              secs.map(drawSection).join("") +
              "</div>",
          )
          .join("")
      : `<div class="empty" id="set-empty"><b>${esc(L("set.ui.noMatch", { q: state.q }))}</b>` +
        ` <button type="button" class="den-btn sm" data-clear>${esc(L("set.ui.clearSearch"))}</button></div>`;
    for (const { rows } of list) for (const r of rows) wireRow(r);
    if (keep) body.querySelector(`[data-focus-key="${keep}"]`)?.focus();
  }
  function projectList() {
    if (!ctx.workspaces.length) return "";
    return (
      `<div class="set-projects" role="list">` +
      ctx.workspaces
        .map(
          (w) =>
            `<div class="row" role="listitem"><span class="l">${esc(wsName(w))}</span>` +
            `<div class="ctl"><a class="den-btn sm" href="/settings?settings=general&amp;project=${encodeURIComponent(w)}"${w === ctx.workspace ? ' aria-current="true"' : ""}>${esc(L("pj.setup"))}</a></div></div>`,
        )
        .join("") +
      "</div>"
    );
  }
  function drawSection({ category: c, rows }) {
    const list = c.id === "projects" ? projectList() : "";
    const ws =
      rows.some((r) => r.scope === "workspace") && ctx.askWorkspace
        ? `<div class="row set-ask"><label class="l" for="set-ws">${esc(L("set.ui.project"))}</label>` +
          `<select id="set-ws" data-focus-key="set-ws">${ctx.workspaces
            .map(
              (w) =>
                `<option value="${esc(w)}"${w === ctx.workspace ? " selected" : ""}>${esc(wsName(w))}</option>`,
            )
            .join("")}</select>` +
          `<span class="set-note">${esc(L("set.ui.pickProject"))}</span></div>`
        : "";
    const none =
      rows.some((r) => r.scope === "workspace") && !ctx.workspace
        ? `<p class="set-note">${esc(L("set.ui.noActive"))}</p>`
        : "";
    return (
      `<section id="cat-${esc(c.id)}" data-cat="${esc(c.id)}" aria-labelledby="h-${esc(c.id)}">` +
      `<h2 id="h-${esc(c.id)}">${esc(c.label)}${tag(c.from)}</h2>` +
      (c.description ? `<p>${esc(c.description)}</p>` : "") +
      list +
      ws +
      none +
      rows.map(drawRow).join("") +
      "</section>"
    );
  }
  const { drawRow, wireRow } = settingRows(ctx, {
    redraw: () => draw(),
    tag,
    wsName,
  });

  function go({ category, q }, how) {
    state = { category: category ?? state.category, q: q ?? state.q };
    const url = settingsUrl(location, state);
    if (how === "push") history.pushState(null, "", url);
    else if (how === "replace") history.replaceState(null, "", url);
  }
  function scrollToCategory(id, smooth) {
    const el = id && $(`cat-${id}`);
    if (!el) return;
    el.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
  }
  function markCurrent(id) {
    navEl.querySelectorAll(".set-ni[data-cat]").forEach((a) => {
      if (a.dataset.cat === id) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    });
  }
  search.addEventListener("input", () => {
    go({ q: search.value.trim() }, "replace");
    draw();
  });
  body.addEventListener("click", (e) => {
    if (e.target.closest("[data-clear]")) {
      search.value = "";
      go({ q: "" }, "replace");
      draw();
      search.focus();
    }
  });
  body.addEventListener("change", async (e) => {
    if (e.target.id !== "set-ws") return;
    ctx.workspace = e.target.value;
    const params = new URLSearchParams(location.search);
    params.set("ws", ctx.workspace);
    history.replaceState(
      null,
      "",
      location.pathname + "?" + params.toString() + location.hash,
    );
    await loadWorkspaceSettings();
    draw();
  });
  navEl.addEventListener("change", (e) => {
    const pick = e.target.closest("[data-context-pick]");
    if (pick && pick.value) location.assign(pick.value);
  });
  navEl.addEventListener("click", (e) => {
    const a = e.target.closest(".set-ni");
    if (!a || a.dataset.context) return;
    e.preventDefault();
    go({ category: a.dataset.cat }, "push");
    markCurrent(a.dataset.cat);
    lockCurrent(a.dataset.cat);
    scrollToCategory(a.dataset.cat, true);
    focusHeading(a.dataset.cat);
  });
  function focusHeading(id) {
    const h = id && $(`h-${id}`);
    if (!h) return;
    h.setAttribute("tabindex", "-1");
    h.focus({ preventScroll: true });
  }
  const arrive = () => {
    const list = localSections();
    const cur = currentCategory(list);
    markCurrent(cur);
    if (!state.category) {
      unanchor();
      return;
    }
    const isRow = list.some((x) => x.rows.some((r) => r.id === state.category));
    const rowId = isRow && state.category !== cur ? slug(state.category) : null;
    anchorTo(
      () => (rowId ? $(`setting-${rowId}`) : $(`cat-${cur}`)),
      () => {
        if (state.q) return;
        if (!rowId) return focusHeading(cur);
        const l = $(`l-${rowId}`);
        if (!l) return;
        l.setAttribute("tabindex", "-1");
        l.focus({ preventScroll: true });
      },
    );
  };
  let anchor = null;
  const LET_GO = ["wheel", "keydown", "pointerdown", "touchstart"];
  function unanchor() {
    if (!anchor) return;
    const a = anchor;
    anchor = null;
    a.ro?.disconnect();
    a.mo.disconnect();
    clearTimeout(a.end);
    for (const ev of LET_GO)
      window.removeEventListener(ev, unanchor, { capture: true });
    a.unmark();
  }
  function anchorTo(find, focus) {
    unanchor();
    let last = null;
    let markTimer = 0;
    let marked = null;
    let focused = false;
    const unmark = (later) => {
      clearTimeout(markTimer);
      const drop = () => marked?.classList.remove("set-arrived");
      if (later) markTimer = setTimeout(drop, MARK_MS);
      else drop();
    };
    const place = () => {
      const el = find();
      if (!el) return;
      if (marked !== el) {
        marked?.classList.remove("set-arrived");
        marked = el;
      }
      el.classList.add("set-arrived");
      const top = el.getBoundingClientRect().top;
      if (last === null || Math.abs(top - last) > 1) {
        el.scrollIntoView({ block: "start" });
        last = el.getBoundingClientRect().top;
      }
      if (!focused) {
        focused = true;
        focus();
      }
      unmark(true);
    };
    const a = {
      ro:
        typeof ResizeObserver === "function"
          ? new ResizeObserver(() => anchor === a && place())
          : null,
      mo: new MutationObserver(() => anchor === a && place()),
      end: setTimeout(unanchor, ANCHOR_MS),
      unmark: () => unmark(true),
    };
    anchor = a;
    a.ro?.observe(body);
    a.mo.observe(body, { childList: true });
    for (const ev of LET_GO)
      window.addEventListener(ev, unanchor, { capture: true, passive: true });
    place();
  }
  const fromUrl = () => {
    state = readLocation(location);
    if (search.value !== state.q) search.value = state.q;
    draw();
    arrive();
  };
  window.addEventListener("popstate", fromUrl);
  window.addEventListener("hashchange", fromUrl);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
    const tg = e.target;
    if (
      tg &&
      (tg.isContentEditable ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName || ""))
    )
      return;
    e.preventDefault();
    search.focus();
    search.select();
  });
  let locked = null;
  let lockTimer = 0;
  let lockedHeight = 0;
  const hasScrollEnd = scroller && "onscrollend" in scroller;
  function unlock() {
    if (!locked) return;
    const id = locked;
    locked = null;
    clearTimeout(lockTimer);
    if (scroller && scroller.scrollHeight !== lockedHeight && offTarget(id))
      scrollToCategory(id, false);
    spy();
  }
  function offTarget(id) {
    const el = $(`cat-${id}`);
    if (!el || !scroller) return false;
    const under =
      parseFloat(getComputedStyle(scroller).getPropertyValue("--set-top")) || 0;
    const box = scroller.getBoundingClientRect();
    const top = el.getBoundingClientRect().top - box.top - under;
    if (Math.abs(top) <= 8) return false;
    const atEnd =
      scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
    return !(atEnd && top > 0 && top < scroller.clientHeight);
  }
  function lockCurrent(id) {
    locked = id;
    lockedHeight = scroller ? scroller.scrollHeight : 0;
    clearTimeout(lockTimer);
    lockTimer = setTimeout(unlock, 1000);
  }
  scroller?.addEventListener("scrollend", unlock);
  scroller?.addEventListener("scroll", () => {
    if (locked) {
      markCurrent(locked);
      clearTimeout(lockTimer);
      lockTimer = setTimeout(unlock, hasScrollEnd ? 1000 : 150);
      return;
    }
    spy();
  });
  function spy() {
    const box = scroller.getBoundingClientRect();
    const under =
      parseFloat(getComputedStyle(scroller).getPropertyValue("--set-top")) || 0;
    const top = box.top + under + 24;
    const all = [...body.querySelectorAll("section[data-cat]")];
    let cur = null;
    all.forEach((s) => {
      if (s.getBoundingClientRect().top <= top) cur = s.dataset.cat;
    });
    const atEnd =
      scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
    if (atEnd && all.length) {
      const picked = all.find((s) => s.dataset.cat === state.category);
      const r = picked?.getBoundingClientRect();
      cur =
        r && r.top < box.bottom && r.bottom > box.top
          ? picked.dataset.cat
          : all[all.length - 1].dataset.cat;
    }
    if (cur) markCurrent(cur);
  }
  window.addEventListener("den:settings", () => draw());
  window.addEventListener("den:appearance", () => {
    ctx.appearance = deps.appearance.appearanceState();
    draw();
  });
  window.addEventListener("den:pins", () => draw());

  draw();
  arrive();
  return ctx;
}
