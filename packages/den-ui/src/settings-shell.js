import { dialogNavHtml, mountDialogNav } from "./dialog-nav.js";
import { settingRowHtml, hydrateSettingRow, settingStateText } from "./setting-row.js";
import { settingFieldHtml, hydrateSettingField } from "./setting-field.js";
import { listRowHtml } from "./list-row.js";
import { buttonClass } from "./button.js";
import { askConfirm } from "./dialog.js";
import { esc, kitT } from "./strings.js";

const SHOWN_RADIOS = 6;
const shellId = (kind) => `dn-${kind}`;

const attrsOf = (a) =>
  Object.entries(a ?? {})
    .filter(([k, v]) => /^(data|aria)-[a-z0-9-]+$/.test(k) && v != null && v !== false)
    .map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${esc(v)}"`))
    .join("");

const csrfHtml = (f) => (f?.csrf ? `<input type="hidden" name="${esc(f.field ?? "csrf")}" value="${esc(f.csrf)}">` : "");
const formOpen = (f, extra = "") =>
  `<form method="${esc(f.method ?? "post")}" action="${esc(f.action)}"${extra}>${csrfHtml(f)}`;
const errId = (id) => `${id}-err`;
const errHtml = (id, error) =>
  error ? `<p class="dn-k-err" id="${esc(errId(id))}" role="alert">${esc(error)}</p>` : "";
const invalid = (id, error) => (error ? ` aria-invalid="true" aria-describedby="${esc(errId(id))}"` : "");
const head = (r) =>
  `<span class="dn-k-l">${esc(r.label)}</span>` + (r.help ? `<span class="dn-k-h">${esc(r.help)}</span>` : "");
const btn = (label, o = {}) =>
  `<button type="${o.type ?? "submit"}" class="${buttonClass(o.variant ?? "secondary", o.size ?? "sm")}${o.cls ? ` ${o.cls}` : ""}"${o.attrs ?? ""}>${esc(label)}</button>`;

function inputHtml(r) {
  const name = esc(r.name ?? r.id);
  const ro = r.readOnly ? " disabled" : "";
  if (r.kind === "toggle")
    return `<label class="dn-k-chk"><input type="checkbox" name="${name}" value="1"${r.checked ? " checked" : ""}${ro}> ${esc(r.label)}</label>`;
  if (r.kind === "picker") {
    const opts = r.options ?? [];
    const style = r.style ?? (opts.length <= 4 && opts.every((o) => !o.hint && String(o.label).length <= 12) ? "seg" : opts.length <= SHOWN_RADIOS ? "radio" : "select");
    if (style !== "select")
      return (
        `<span class="dn-k-opts${style === "seg" ? " dn-k-seg" : ""}" role="radiogroup" aria-labelledby="${esc(r.id)}-l"${invalid(r.id, r.error)}>` +
        opts
          .map(
            (o) =>
              `<label class="dn-k-opt"><input type="radio" name="${name}" value="${esc(o.value)}"${o.value === r.value ? " checked" : ""}${ro || o.disabled ? " disabled" : ""}> <span>${esc(o.label)}</span>${o.hint ? ` <span class="dn-k-hint">${esc(o.hint)}</span>` : ""}</label>`,
          )
          .join("") +
        `</span>`
      );
    return (
      `<select name="${name}" id="${esc(r.id)}-i" aria-labelledby="${esc(r.id)}-l"${invalid(r.id, r.error)}${ro}>` +
      opts.map((o) => `<option value="${esc(o.value)}"${o.value === r.value ? " selected" : ""}${o.disabled ? " disabled" : ""}>${esc(o.label)}${o.hint ? ` (${esc(o.hint)})` : ""}</option>`).join("") +
      `</select>`
    );
  }
  const type = r.type === "number" ? "number" : "text";
  const bounds = ["min", "max", "step"].map((k) => (r[k] != null ? ` ${k}="${esc(r[k])}"` : "")).join("");
  const val = Array.isArray(r.value) ? r.value.join("\n") : (r.value ?? "");
  if (r.multiline)
    return `<textarea name="${name}" id="${esc(r.id)}-i" rows="${esc(r.rows ?? 4)}"${invalid(r.id, r.error)}${ro}>${esc(val)}</textarea>`;
  const input = `<input type="${type}" name="${name}" id="${esc(r.id)}-i" value="${esc(val)}"${bounds}${r.placeholder ? ` placeholder="${esc(r.placeholder)}"` : ""}${invalid(r.id, r.error)}${ro}>`;
  return r.unit ? `<span class="dn-k-unit">${input}<span class="dn-k-u">${esc(r.unit)}</span></span>` : input;
}

function fieldHtml(r) {
  if (r.kind === "toggle") return `<div class="dn-k-f dn-k-f-toggle" data-entry="${esc(r.id)}">${inputHtml(r)}${r.help ? `<span class="dn-k-h">${esc(r.help)}</span>` : ""}</div>`;
  const lab =
    r.kind === "picker"
      ? `<span class="dn-k-l" id="${esc(r.id)}-l">${esc(r.label)}</span>`
      : `<label class="dn-k-l" for="${esc(r.id)}-i">${esc(r.label)}</label>`;
  return (
    `<div class="dn-k-f dn-k-f-${r.kind}"${r.inForm ? ` data-entry="${esc(r.id)}"` : ""}>${lab}` +
    (r.help ? `<span class="dn-k-h">${esc(r.help)}</span>` : "") +
    inputHtml(r) +
    (r.source ? `<span class="dn-k-src">${esc(r.source)}</span>` : "") +
    (r.preview ? `<div class="dn-k-preview" data-dn-preview="${esc(r.id)}">${r.preview}</div>` : "") +
    errHtml(r.id, r.error) +
    `</div>`
  );
}

const actionAttrs = (a) =>
  attrsOf({
    "data-dn-action": a.action ?? null,
    "data-dn-confirm": a.confirm ? JSON.stringify(a.confirm) : null,
    ...(a.attrs ?? {}),
  });

function actionsHtml(list, lang) {
  return (list ?? [])
    .map((a) => {
      const variant = a.danger ? "danger" : a.primary ? "primary" : "secondary";
      const off = a.disabled ? " disabled" : "";
      if (a.href)
        return a.disabled
          ? `<a class="${buttonClass(variant, "sm")}" role="link" aria-disabled="true"${actionAttrs(a)}>${esc(a.label)}</a>`
          : `<a class="${buttonClass(variant, "sm")}" href="${esc(a.href)}"${actionAttrs(a)}>${esc(a.label)}</a>`;
      if (a.form)
        return formOpen(a.form, ' class="dn-k-actf"') + btn(a.label, { variant, attrs: actionAttrs(a) + off }) + `</form>`;
      return btn(a.label, { variant, type: "button", attrs: actionAttrs(a) + off });
    })
    .join("");
}

function rowHtml(r, lang) {
  const wrap = (inner, cls = "") =>
    `<div class="dn-k dn-k-${r.kind}${cls}" data-dn-row="${esc(r.kind)}" data-entry="${esc(r.id)}"${attrsOf(r.attrs)}>${inner}</div>`;
  switch (r.kind) {
    case "toggle":
      if (r.instant)
        return wrap(
          `<label class="dn-k-chk dn-k-switch"><input type="checkbox" role="switch" name="${esc(r.name ?? r.id)}"${r.checked ? " checked" : ""}${r.readOnly ? " disabled" : ""}${r.help ? ` aria-describedby="${esc(r.id)}-h"` : ""}> <span class="dn-k-l">${esc(r.label)}</span></label>` +
            (r.help ? `<span class="dn-k-h dn-k-fullw" id="${esc(r.id)}-h">${esc(r.help)}</span>` : "") +
            `<span class="dn-k-state" role="status" aria-live="polite" data-lang="${esc(r.lang ?? lang)}"></span>`,
          " dn-k-instant",
        );
      return wrap(settingRowHtml({ ...r, lang: r.lang ?? lang }));
    case "text":
      if (!r.form && r.type !== "number") return wrap(settingFieldHtml({ ...r, lang: r.lang ?? lang }));
      return wrap(
        (r.form ? formOpen(r.form) : "") +
          fieldHtml(r) +
          (r.form && !r.readOnly ? `<div class="dn-k-act">${btn(r.save ?? kitT(lang, "kit.verb.save"), { variant: "primary" })}</div>` : "") +
          (r.form ? `</form>` : ""),
      );
    case "picker":
      return wrap(
        (r.form ? formOpen(r.form, " data-dn-auto") : "") +
          fieldHtml(r) +
          (r.form && !r.readOnly ? `<div class="dn-k-act dn-k-nojs">${btn(kitT(lang, "kit.verb.save"))}</div>` : "") +
          (r.form ? `</form>` : ""),
      );
    case "pickers":
      return wrap(
        `<div class="dn-k-txt">${head(r)}</div>` +
          `<div class="dn-k-grid">` +
          (r.items ?? [])
            .map(
              (it) =>
                `<label class="dn-k-gl" for="${esc(it.id)}-i" data-entry="${esc(it.id)}">${esc(it.label)}</label>` +
                inputHtml({ ...it, kind: "picker", style: "select", name: it.name ?? it.id, readOnly: r.readOnly || it.readOnly }).replace(/ aria-labelledby="[^"]*"/, ""),
            )
            .join("") +
          `</div>`,
      );
    case "form":
      return (
        `<form class="dn-k dn-k-form" data-dn-row="form" data-entry="${esc(r.id)}" method="${esc(r.method ?? "post")}" action="${esc(r.action)}"${r.saveState ? ` data-ss-form="${esc(r.saveState)}"` : ""}${attrsOf(r.attrs)}>` +
        csrfHtml(r) +
        (r.label ? `<p class="dn-k-l dn-k-ftitle">${esc(r.label)}</p>` : "") +
        (r.help ? `<p class="dn-k-h">${esc(r.help)}</p>` : "") +
        errHtml(r.id, r.error) +
        (r.rows ?? []).map((f) => fieldHtml({ ...f, inForm: true })).join("") +
        `<div class="dn-k-act">${btn(r.submit ?? kitT(lang, "kit.verb.save"), { variant: r.danger ? "danger" : "primary" })}</div>` +
        `</form>`
      );
    case "action":
      return wrap(
        `<div class="dn-k-txt">${head(r)}${r.status ? `<span class="dn-k-status" role="status">${esc(r.status)}</span>` : ""}</div>` +
          `<div class="dn-k-act">${actionsHtml(r.buttons, lang)}</div>`,
      );
    case "list": {
      const rows = (r.rows ?? [])
        .map((x) =>
          listRowHtml({
            ...x,
            lang,
            end: (x.end ?? "") + (x.actions?.length ? `<span class="dn-k-ra">${actionsHtml(x.actions, lang)}</span>` : ""),
          }),
        )
        .join("");
      const pager = r.pager
        ? `<nav class="dn-k-pager" aria-label="${esc(r.pager.label ?? r.label)}">` +
          (r.pager.prev ? `<a class="${buttonClass("ghost", "sm")}" href="${esc(r.pager.prev)}" data-dn-in-pane rel="prev">‹ ${esc(kitT(lang, "kit.lrow.prev"))}</a>` : "") +
          (r.pager.next ? `<a class="${buttonClass("ghost", "sm")}" href="${esc(r.pager.next)}" data-dn-in-pane rel="next">${esc(kitT(lang, "kit.lrow.next"))} ›</a>` : "") +
          `</nav>`
        : "";
      const add = !r.add
        ? ""
        : r.add.kind === "form"
          ? `<details class="dn-k-add"><summary class="${buttonClass("ghost", "sm")}">+ ${esc(r.add.label)}</summary>${rowHtml(r.add, lang)}</details>`
          : `<a class="${buttonClass("ghost", "sm")} dn-k-addl" href="${esc(r.add.href)}">+ ${esc(r.add.label)}</a>`;
      return wrap(
        `<div class="dn-k-txt">${head(r)}</div>` +
          (rows ? `<ul class="den-lrows" aria-label="${esc(r.label)}">${rows}</ul>` : `<p class="dn-k-empty">${esc(r.empty ?? "")}</p>`) +
          pager +
          add,
      );
    }
    case "note":
      return wrap(r.html ?? "");
    default:
      return wrap(`<p class="dn-k-err" role="alert">${esc(`Unknown row kind: ${r.kind}`)}</p>`);
  }
}

export function settingsPaneHtml(spec, paneId) {
  const lang = spec.lang || "en";
  const p = (spec.panes ?? []).find((x) => x.id === (paneId ?? spec.current)) ?? spec.panes?.[0];
  if (!p) return "";
  const notice = spec.notice && p.id === (spec.current ?? spec.panes[0].id) ? `<p class="dn-notice" role="status">${esc(spec.notice)}</p>` : "";
  if (p.rows) return notice + p.rows.map((r) => rowHtml(r, lang)).join("");
  return notice + `<div class="dn-kbody" data-dn-body="${esc(p.id)}">${p.body ?? ""}</div>`;
}

const flat = (levels) => (levels ?? []).flatMap((l) => [l, ...(l.children ?? [])]);

export function settingsShellHtml(spec) {
  const lang = spec.lang || "en";
  const cur = flat(spec.levels).find((l) => l.id === spec.level);
  const mark = (l) => ({ id: l.id, label: l.label, href: l.href, current: l.id === spec.level, ...(l.children ? { children: l.children.map(mark) } : {}) });
  const contexts = spec.levels?.length
    ? { key: spec.kind, label: spec.words?.settingsFor, items: spec.levels.map(mark) }
    : undefined;
  if (contexts && spec.words?.filter) for (const it of contexts.items) if (it.children) it.filterLabel = spec.words.filter;
  const panes = (spec.panes ?? []).map((p) => {
    const named = (p.rows ?? []).flatMap((r) => [r, ...(r.kind === "form" ? r.rows ?? [] : []), ...(r.kind === "pickers" ? r.items ?? [] : [])]);
    const entries = [...(p.entries ?? []), ...named.filter((r) => r.id && r.label).map((r) => ({ id: r.id, label: r.label }))];
    return {
      id: p.id,
      title: p.title,
      icon: p.icon,
      group: p.group,
      desc: p.desc,
      terms: p.terms,
      lazy: p.lazy,
      entries: entries.length ? entries : undefined,
      body: p.lazy && !p.rows && p.body == null ? undefined : settingsPaneHtml(spec, p.id),
    };
  });
  return dialogNavHtml({
    id: shellId(spec.kind),
    as: spec.as ?? "dialog",
    title: cur ? `${spec.title} · ${cur.label}` : spec.title,
    param: spec.kind,
    base: spec.base,
    closeHref: spec.closeHref,
    lang,
    current: spec.current,
    contexts,
    attrs: { "data-dn-shell": spec.kind },
    words: { search: spec.words?.search ?? (spec.kind === "settings" ? kitT(lang, "kit.dn.searchSettings") : undefined) },
    foot: spec.link
      ? [spec.link]
          .flat()
          .map((l) => `<a class="dn-k-link" href="${esc(l.href)}"${l.open === false ? "" : ` data-dn-open="${esc(l.href)}"`}>${esc(l.label)} ↗</a>`)
          .join('<span class="dn-k-sep" aria-hidden="true"> · </span>')
      : undefined,
    panes,
  });
}

async function swapInto(body, html, paneId) {
  let inner = html;
  if (/class="dn-pane-body/.test(html)) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const got = doc.querySelector(`.dn-pane[data-pane="${CSS.escape(paneId)}"] .dn-pane-body`) ?? doc.querySelector(".dn-pane:not([hidden]) .dn-pane-body");
    if (got) inner = got.innerHTML;
  }
  const at = document.activeElement;
  const keep = body.contains(at) ? (at.id ? `#${CSS.escape(at.id)}` : at.name ? `[name="${CSS.escape(at.name)}"]` : null) : null;
  body.innerHTML = inner;
  const back = body.querySelector('[aria-invalid="true"]') || (keep && body.querySelector(keep)) || body.querySelector('[role="alert"], [role="status"]');
  if (back) {
    if (!back.matches("input, select, textarea, button, a[href]")) back.setAttribute("tabindex", "-1");
    back.focus({ preventScroll: false });
  }
}

export function mountSettingsShell(o) {
  const kind = o.kind;
  const sel = `#${shellId(kind)}`;
  const headers = { accept: "text/html", "x-dn-pane": "1" };
  const nav = mountDialogNav({
    param: kind,
    keys: o.keys ?? ["project"],
    openers: o.openers,
    onFail: o.onFail,
    fromUrl: o.fromUrl,
    src:
      typeof o.src === "string"
        ? o.src
        : async (pane, ctx) => settingsShellHtml({ ...(await o.src(pane, ctx)), kind, as: "dialog" }),
  });
  const currentBody = () => document.querySelector(`${sel} .dn-pane:not([hidden]) .dn-pane-body`);
  const currentPane = () => document.querySelector(`${sel} .dn-pane:not([hidden])`)?.dataset.pane ?? "";
  const save = async (row, id, value, el) => {
    if (!o.onChange) return;
    const st = row.querySelector(":scope > .dn-k-state");
    const say = (k) => {
      if (st) st.textContent = settingStateText(k, st.dataset.lang || "en");
    };
    say("saving");
    row.setAttribute("aria-busy", "true");
    row.querySelector(":scope > .dn-k-err[data-dn-save]")?.remove();
    try {
      await o.onChange(id, value, el);
      say("saved");
    } catch (err) {
      say("");
      if (el?.type === "checkbox" && row.matches(".dn-k-instant")) el.checked = !el.checked;
      const p = document.createElement("p");
      p.className = "dn-k-err";
      p.setAttribute("role", "alert");
      p.dataset.dnSave = "";
      p.textContent = err?.message || kitT(document.documentElement.lang || "en", "kit.dn.failed");
      row.append(p);
      throw err;
    } finally {
      row.removeAttribute("aria-busy");
    }
  };
  const after = (body) => {
    if (!body) return;
    if (o.onChange)
      for (const row of body.querySelectorAll('[data-dn-row="toggle"], [data-dn-row="text"]')) {
        const inner = row.firstElementChild;
        if (!inner || inner.tagName === "FORM" || inner.dataset.dnHydrated) continue;
        inner.dataset.dnHydrated = "1";
        const id = row.dataset.entry;
        if (row.dataset.dnRow === "toggle") hydrateSettingRow(inner, { onSave: (v) => save(row, id, v, inner) });
        else if (inner.matches(".dn-k-f")) continue;
        else hydrateSettingField(inner, { onSave: (v) => save(row, id, v, inner) });
      }
    if (o.onPane) o.onPane(currentPane(), body);
  };
  const onChangeEv = (e) => {
    const t = e.target;
    if (!o.onChange || !t.closest?.(sel) || t.form || !t.matches("input, select, textarea")) return;
    const row = t.closest('[data-dn-row="picker"], [data-dn-row="pickers"], [data-dn-row="text"], .dn-k-instant');
    if (!row || (row.dataset.dnRow === "text" && !row.querySelector(":scope > .dn-k-f"))) return;
    const id = row.dataset.dnRow === "pickers" ? t.name : row.dataset.entry;
    const value = t.type === "checkbox" ? t.checked : t.type === "number" ? (t.value === "" ? null : Number(t.value)) : t.value;
    void save(row, id, value, t).catch(() => {});
  };
  async function answer(r, body) {
    const leave = r.headers.get("x-dn-leave");
    if (leave) {
      location.assign(leave);
      return;
    }
    if (r.url && new URL(r.url).origin !== location.origin) {
      location.assign(r.url);
      return;
    }
    await swapInto(body, await r.text(), currentPane());
    after(body);
  }
  async function load(url) {
    const body = currentBody();
    if (!body) return;
    body.setAttribute("aria-busy", "true");
    const r = await fetch(new URL(url, location.href), { credentials: "same-origin", headers }).catch(() => null);
    body.removeAttribute("aria-busy");
    if (!r) {
      location.assign(url);
      return;
    }
    await answer(r, body);
  }
  const onSubmit = async (e) => {
    const f = e.target;
    if (!(f instanceof HTMLFormElement) || !f.closest(sel) || f.matches(".dk-x-f") || f.method === "dialog") return;
    const body = f.closest(".dn-pane-body");
    if (!body || (o.onForm && o.onForm(f) === false)) return;
    e.preventDefault();
    const method = (f.getAttribute("method") || "get").toUpperCase();
    const data = new FormData(f, e.submitter ?? undefined);
    const u = new URL(f.getAttribute("action") || location.href, location.href);
    if (method === "GET") for (const [k, v] of data) u.searchParams.set(k, String(v));
    f.setAttribute("aria-busy", "true");
    const r = await fetch(u, { method, body: method === "GET" ? undefined : data, credentials: "same-origin", headers }).catch(() => null);
    f.removeAttribute("aria-busy");
    if (!r) {
      HTMLFormElement.prototype.submit.call(f);
      return;
    }
    await answer(r, body);
  };
  const onClick = async (e) => {
    const t = e.target.closest?.(`${sel} [data-dn-in-pane], ${sel} [data-dn-confirm], ${sel} button[data-dn-action]`);
    if (!t || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    if (t.dataset.dnConfirm) {
      e.preventDefault();
      e.stopPropagation();
      const c = JSON.parse(t.dataset.dnConfirm);
      for (const step of c.steps ?? [c]) if (!(await askConfirm({ danger: !!c.danger, ...step }))) return;
      delete t.dataset.dnConfirm;
      try {
        if (t.form) t.form.requestSubmit(t);
        else t.click();
      } finally {
        t.dataset.dnConfirm = JSON.stringify(c);
      }
      return;
    }
    if (t.matches("[data-dn-in-pane]")) {
      e.preventDefault();
      await load(t.getAttribute("href"));
      return;
    }
    if (t.matches("button[data-dn-action]") && !t.form)
      t.dispatchEvent(new CustomEvent("dn:action", { bubbles: true, detail: { action: t.dataset.dnAction, row: t.closest("[data-dn-row]")?.dataset.entry } }));
  };
  const onPaneShown = (e) => {
    if (e.target.closest?.(sel)) after(currentBody());
  };
  document.addEventListener("submit", onSubmit, true);
  document.addEventListener("click", onClick, true);
  document.addEventListener("dn:pane", onPaneShown);
  document.addEventListener("dn:open", onPaneShown);
  document.addEventListener("change", onChangeEv);
  return {
    ...nav,
    load,
    destroy() {
      document.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("dn:pane", onPaneShown);
      document.removeEventListener("dn:open", onPaneShown);
      document.removeEventListener("change", onChangeEv);
      nav.destroy();
    },
  };
}

const KINDS = new Set(["toggle", "text", "picker", "pickers", "form", "action", "list", "note"]);

export function assertSettingsShell(root) {
  const bad = [];
  const shell = root?.matches?.("[data-dn-shell]") ? root : root?.querySelector?.("[data-dn-shell]");
  if (!shell) throw new Error("assertSettingsShell: no kit shell ([data-dn-shell]) found");
  if (!shell.matches("dialog.dn, .dn.dn-page")) bad.push("the shell root is not the kit's dialog-nav");
  if (shell.matches("dialog") && !shell.querySelector(".dk-x")) bad.push("no kit ✕ in the header");
  if (shell.querySelectorAll(".dn-side").length !== 1) bad.push("not exactly one kit side column");
  if (!shell.querySelector(".dn-side > .dn-search .dn-q")) bad.push("no kit search box");
  if (!shell.querySelector(".dn-side > .dn-list")) bad.push("no kit pane list");
  for (const a of shell.querySelectorAll(".dn-list > :not(.dn-row):not(.dn-cap):not(.dn-empty)")) bad.push(`a product item in the pane list: <${a.tagName.toLowerCase()} class="${a.className}">`);
  for (const n of shell.querySelectorAll(".dn-side > *:not(.dn-search):not(.dn-ctx):not(.dn-list):not(.dn-foot):not([data-dn-none])"))
    bad.push(`a product part in the side column: <${n.tagName.toLowerCase()} class="${n.className}">`);
  for (const n of shell.querySelectorAll("nav, header"))
    if (!n.closest(".dn-list, .dn-ctx, [data-dn-body], .dk-hd") && !n.matches(".dn-list, .dn-ctx-list, .dn-k-pager, .dk-hd"))
      bad.push(`a product <${n.tagName.toLowerCase()}> outside a body pane`);
  const bodyPanes = [];
  for (const b of shell.querySelectorAll(".dn-pane-body")) {
    if (b.hasAttribute("data-dn-load") || b.hasAttribute("data-dn-lazy")) continue;
    for (const c of b.children) {
      if (c.matches("[data-dn-body]")) {
        bodyPanes.push(c.getAttribute("data-dn-body"));
        continue;
      }
      if (c.matches(".dn-notice")) continue;
      if (!c.matches("[data-dn-row]") || !KINDS.has(c.getAttribute("data-dn-row")))
        bad.push(`pane "${b.closest(".dn-pane")?.dataset.pane}": a row that is not a kit row kind: <${c.tagName.toLowerCase()} class="${c.className}">`);
    }
  }
  if (bad.length) throw new Error(`assertSettingsShell:\n- ${bad.join("\n- ")}`);
  const previews = [...shell.querySelectorAll("[data-dn-preview]")].map((n) => n.getAttribute("data-dn-preview"));
  return { bodyPanes, previews };
}
