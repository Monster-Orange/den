import { dialogNavHtml, mountDialogNav } from "./dialog-nav.js";
import { settingRowHtml, hydrateSettingRow, settingStateText, settingLineHtml } from "./setting-row.js";
import { settingFieldHtml, hydrateSettingField } from "./setting-field.js";
import { listRowHtml } from "./list-row.js";
import { buttonClass } from "./button.js";
import { switchHtml } from "./switch.js";
import { codeInputHtml, wireCodeInput } from "./code-input.js";
import { askConfirm, dialogHtml, mountDialog } from "./dialog.js";
import { esc, kitT } from "./strings.js";
import { icon } from "./icons.js";

const SHOWN_RADIOS = 6;
const shellId = (kind) => `dn-${kind}`;

const attrsOf = (a) =>
  Object.entries(a ?? {})
    .filter(([k, v]) => /^(data|aria)-[a-z0-9-]+$/.test(k) && v != null && v !== false)
    .map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${esc(v)}"`))
    .join("");

const csrfHtml = (f) =>
  (f?.csrf ? `<input type="hidden" name="${esc(f.field ?? "csrf")}" value="${esc(f.csrf)}">` : "") +
  Object.entries(f?.hidden ?? {})
    .filter(([k, v]) => k && v != null)
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
    .join("");
const formOpen = (f, extra = "") =>
  `<form method="${esc(f.method ?? "post")}" action="${esc(f.action)}"${extra}>${csrfHtml(f)}`;
const errId = (id) => `${id}-err`;
const errHtml = (id, error) =>
  error ? `<p class="dn-k-err" id="${esc(errId(id))}" role="alert">${esc(error)}</p>` : "";
const counted = (r) => r.maxLength != null && r.type !== "number" && !r.readOnly && r.counter !== false;
const countId = (id) => `${id}-n`;
const helpId = (id) => `${id}-h`;
const DESCRIBED = ["aria-describedby", "aria-invalid"];
const copyDescribed = (from, to) => {
  for (const a of DESCRIBED) {
    if (from.hasAttribute(a)) to.setAttribute(a, from.getAttribute(a));
    else to.removeAttribute(a);
  }
};
const described = (r) => {
  const ids = [r.helpId, r.error ? errId(r.id) : null, counted(r) ? countId(r.id) : null].filter(Boolean);
  return (r.error ? ' aria-invalid="true"' : "") + (ids.length ? ` aria-describedby="${esc(ids.join(" "))}"` : "");
};
const countText = (lang, n, max) => kitT(lang, "kit.form.count", { n, max });
const countState = (n, max) => (n >= max ? "full" : n >= max * 0.9 ? "near" : "");
const countHtml = (r) => {
  if (!counted(r)) return "";
  const n = [...String(Array.isArray(r.value) ? r.value.join("\n") : (r.value ?? ""))].length;
  const st = countState(n, r.maxLength);
  return (
    `<span class="dn-k-count${st ? ` dn-k-${st}` : ""}" id="${esc(countId(r.id))}" data-dn-max="${esc(r.maxLength)}" data-lang="${esc(r.lang ?? "en")}" data-st="${st}">` +
    `${icon("warn")}<span class="dn-k-cn">${esc(countText(r.lang ?? "en", n, r.maxLength))}</span></span>` +
    `<span class="dn-k-sr" role="status" aria-live="polite" data-dn-count-live></span>`
  );
};
const metaId = (r) => `${r.id}-meta`;
const lineHtml = (r, lang, tag) => settingLineHtml({ ...r, lang: r.lang ?? lang }, metaId(r), tag);
const head = (r, lang) =>
  `<span class="dn-k-l">${esc(r.label)}</span>` + (r.help ? `<span class="dn-k-h" data-dk="help">${esc(r.help)}</span>` : "") + lineHtml(r, lang, "span");
const btn = (label, o = {}) =>
  `<button type="${o.type ?? "submit"}" class="${buttonClass(o.variant ?? "secondary", o.size ?? "sm")}${o.cls ? ` ${o.cls}` : ""}"${o.attrs ?? ""}>${esc(label)}</button>`;

function inputHtml(r) {
  const name = esc(r.name ?? r.id);
  const ro = r.readOnly ? " disabled" : "";
  if (r.kind === "toggle") return switchHtml({ id: `${r.id}-i`, name: r.name ?? r.id, label: r.label, help: r.help, on: r.checked, disabled: r.readOnly });
  if (r.kind === "picker") {
    const opts = r.options ?? [];
    const style = r.style ?? (opts.length <= 4 && opts.every((o) => !o.hint && String(o.label).length <= 12) ? "seg" : opts.length <= SHOWN_RADIOS ? "radio" : "select");
    if (style !== "select")
      return (
        `<span class="dn-k-opts${style === "seg" ? " dn-k-seg" : ""}" role="radiogroup" aria-labelledby="${esc(r.id)}-l"${described(r)}>` +
        opts
          .map(
            (o) =>
              `<label class="dn-k-opt"><input type="radio" name="${name}" value="${esc(o.value)}"${o.value === r.value ? " checked" : ""}${ro || o.disabled ? " disabled" : ""}> <span>${esc(o.label)}</span>${o.hint ? ` <span class="dn-k-hint">${esc(o.hint)}</span>` : ""}</label>`,
          )
          .join("") +
        `</span>`
      );
    return (
      `<select name="${name}" id="${esc(r.id)}-i" aria-labelledby="${esc(r.id)}-l"${r.required ? " required" : ""}${described(r)}${ro}>` +
      opts.map((o) => `<option value="${esc(o.value)}"${o.value === r.value ? " selected" : ""}${o.disabled ? " disabled" : ""}>${esc(o.label)}${o.hint ? ` (${esc(o.hint)})` : ""}</option>`).join("") +
      `</select>`
    );
  }
  if (r.code)
    return codeInputHtml({ id: `${r.id}-i`, name: r.name ?? r.id, length: r.code.reduce((a, b) => a + b, 0), groups: r.code, required: r.required });
  const type = r.type === "number" ? "number" : r.type === "password" ? "password" : "text";
  const req = r.required ? " required" : "";
  const bounds =
    ["min", "max", "step"].map((k) => (r[k] != null ? ` ${k}="${esc(r[k])}"` : "")).join("") +
    (r.maxLength != null ? ` maxlength="${esc(r.maxLength)}"` : "") +
    (r.autofocus ? " autofocus" : "") +
    (type === "password" ? ' autocomplete="off"' : "") +
    req;
  const val = type === "password" ? "" : Array.isArray(r.value) ? r.value.join("\n") : (r.value ?? "");
  const desc = described(r);
  const mono = r.mono ? ' class="dn-k-mono"' : "";
  if (r.multiline)
    return `<textarea name="${name}" id="${esc(r.id)}-i"${mono} rows="${esc(r.rows ?? 4)}"${r.maxLength != null ? ` maxlength="${esc(r.maxLength)}"` : ""}${r.placeholder ? ` placeholder="${esc(r.placeholder)}"` : ""}${req}${desc}${ro}>${esc(val)}</textarea>`;
  const input = `<input type="${type}" name="${name}" id="${esc(r.id)}-i"${mono} value="${esc(val)}"${bounds}${r.placeholder ? ` placeholder="${esc(r.placeholder)}"` : ""}${desc}${ro}>`;
  return r.unit ? `<span class="dn-k-unit">${input}<span class="dn-k-u">${esc(r.unit)}</span></span>` : input;
}

const mpValsHtml = (name, list) => list.map((v) => `<input type="hidden" name="${esc(name)}" value="${esc(v)}">`).join("");

function fieldHtml(r) {
  if (r.kind === "multipicker")
    return (
      `<div class="dn-k dn-k-multipicker dn-k-f dn-k-f-mp" data-dn-row="multipicker" data-entry="${esc(r.id)}">${multipickerHtml(r, r.lang ?? "en")}` +
      `<span class="dn-k-mp-vals" data-name="${esc(r.name ?? r.id)}" hidden>${mpValsHtml(r.name ?? r.id, r.value ?? [])}</span></div>`
    );
  if (r.kind === "toggles")
    return (
      `<fieldset class="dn-k-f dn-k-f-toggles dn-k-tg" data-entry="${esc(r.id)}"${r.readOnly ? " disabled" : ""}${r.help ? ` aria-describedby="${esc(r.id)}-h"` : ""}>` +
      `<legend class="dn-k-l">${esc(r.label)}</legend>` +
      (r.help ? `<span class="dn-k-h" data-dk="help" id="${esc(r.id)}-h">${esc(r.help)}</span>` : "") +
      (r.groups ?? [{ items: r.items ?? [] }])
        .map(
          (g) =>
            (g.label ? `<span class="dn-k-tg-l">${esc(g.label)}</span>` : "") +
            (g.items ?? []).map((it) => switchHtml({ id: `${r.id}-${it.value}`, name: r.name ?? r.id, value: it.value, label: it.label, help: it.help, on: (r.value ?? []).includes(it.value), disabled: r.readOnly })).join(""),
        )
        .join("") +
      errHtml(r.id, r.error) +
      `</fieldset>`
    );
  if (r.kind === "toggle") return `<div class="dn-k-f dn-k-f-toggle" data-entry="${esc(r.id)}">${inputHtml(r)}</div>`;
  if (r.kind === "group")
    return `<div class="dn-k-fg"${r.id ? ` data-entry="${esc(r.id)}"` : ""}><h4 class="dn-k-fg-l">${esc(r.label)}</h4>${r.help ? `<span class="dn-k-h" data-dk="help">${esc(r.help)}</span>` : ""}</div>`;
  if (r.kind === "value")
    return (
      `<div class="dn-k-f dn-k-f-value" data-entry="${esc(r.id)}"><span class="dn-k-l" id="${esc(r.id)}-l">${esc(r.label)}</span>` +
      `<span class="dn-k-v${r.mono ? " dn-k-mono" : ""}">${esc(r.value ?? "")}</span>` +
      (r.help ? `<span class="dn-k-h" data-dk="help">${esc(r.help)}</span>` : "") +
      `</div>`
    );
  const help = r.help && !r.code ? helpId(r.id) : null;
  const line = r.inForm ? "" : lineHtml(r, r.lang ?? "en", "span");
  const req = r.required ? ` <span class="dn-k-req">${esc(kitT(r.lang ?? "en", "kit.form.required"))}</span>` : "";
  const lab =
    r.kind === "picker"
      ? `<span class="dn-k-l" id="${esc(r.id)}-l">${esc(r.label)}${req}</span>`
      : `<label class="dn-k-l" for="${esc(r.id)}-i">${esc(r.label)}${req}</label>`;
  return (
    `<div class="dn-k-f dn-k-f-${r.kind}"${r.inForm ? ` data-entry="${esc(r.id)}"` : ""}>${lab}` +
    (r.help ? `<span class="dn-k-h" data-dk="help"${help ? ` id="${esc(help)}"` : ""}>${esc(r.help)}</span>` : "") +
    (r.kind === "picker" ? line : "") +
    inputHtml({ ...r, helpId: help }) +
    countHtml(r) +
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

function actionsHtml(list, lang, name) {
  const size = name ? "sm" : "md";
  return (list ?? [])
    .map((a) => {
      if (a.switch)
        return `<label class="dn-k-rsw"><span class="dn-k-rsw-l" aria-hidden="true">${esc(a.label)}</span><input type="checkbox" role="switch" class="den-switch-input" data-den-switch data-dn-rsw="${esc(a.action ?? "")}" aria-label="${esc(name ? `${a.label}: ${name}` : a.label)}"${a.checked ? " checked" : ""}${a.disabled ? " disabled" : ""}></label>`;
      const variant = a.danger ? "danger" : a.primary ? "primary" : "secondary";
      const off = a.disabled ? " disabled" : "";
      if (a.href)
        return a.disabled
          ? `<a class="${buttonClass(variant, size)}" role="link" aria-disabled="true"${actionAttrs(a)}>${esc(a.label)}</a>`
          : `<a class="${buttonClass(variant, size)}" href="${esc(a.href)}"${a.external ? ' target="_blank" rel="noopener noreferrer"' : ""}${actionAttrs(a)}>${esc(a.label)}</a>`;
      if (a.form)
        return formOpen(a.form, ' class="dn-k-actf"') + btn(a.label, { variant, size, attrs: actionAttrs(a) + off }) + `</form>`;
      return btn(a.label, { variant, size, type: "button", attrs: actionAttrs(a) + off });
    })
    .join("");
}

const stateHtml = (r, lang) => `<span class="dn-k-state" role="status" aria-live="polite" data-lang="${esc(r.lang ?? lang)}"></span>`;
const postLine = (r, lang) => `<span class="dn-k-state" role="status" aria-live="polite" data-lang="${esc(r.lang ?? lang)}"${r.saved ? ' data-dn-said="saved"' : ""}></span>`;

function mpItems(r) {
  const m = new Map();
  for (const g of r.groups ?? []) for (const it of g.items ?? []) m.set(it.value, { ...it, group: g.label, tag: g.tag, live: true });
  return m;
}

const prefixOf = (v) => (String(v).includes(":") ? String(v).split(":")[0] : "");

function prefixTags(r) {
  const m = new Map();
  for (const g of r.groups ?? []) for (const it of g.items ?? []) if (g.tag && prefixOf(it.value) && !m.has(prefixOf(it.value))) m.set(prefixOf(it.value), { tag: g.tag, group: g.label });
  return m;
}

function chipHtml(v, it, lang, off) {
  const gone = !it?.live;
  const label = it?.label ?? (String(v).includes(":") ? String(v).split(":").slice(1).join(":") : String(v));
  return (
    `<li class="dn-k-chip${gone ? " dn-k-chip-gone" : ""}" data-v="${esc(v)}"${it?.group ? ` title="${esc(it.group)}"` : ""}>${it?.tag ? `<span class="dn-k-chip-k">${esc(it.tag)}</span>` : ""}<span class="dn-k-chip-t">${esc(label)}</span>` +
    (gone ? `<span class="dn-k-chip-g">${esc(kitT(lang, "kit.mp.gone"))}</span>` : "") +
    `<button type="button" class="dn-k-chip-x" aria-label="${esc(kitT(lang, "kit.mp.remove", { label }))}"${off ? " disabled" : ""}><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg></button></li>`
  );
}

function mpPopHtml(r, lang, pop, mark, ph) {
  const filter = ph ?? r.filterLabel ?? kitT(lang, "kit.mp.filter");
  return (
    `<div class="dn-k-mp-pop" id="${esc(pop)}"${r.free ? " data-free" : ""} hidden>` +
    `<input class="dn-k-mp-q" type="search" autocomplete="off" spellcheck="false" placeholder="${esc(filter)}" aria-label="${esc(filter)}">` +
    (r.free ? `<p class="dn-k-mp-err" id="${esc(pop)}-err" role="alert" hidden></p>` : "") +
    `<div class="dn-k-mp-list">` +
    (r.free ? `<button type="button" class="dn-k-mp-opt dn-k-mp-free" id="${esc(pop)}-free" data-word="${esc(kitT(lang, "kit.mp.addFree"))}" hidden></button>` : "") +
    (r.groups ?? [])
      .map(
        (g, gi) =>
          `<div class="dn-k-mp-g" role="group" aria-labelledby="${esc(`${pop}-g${gi}`)}"><div class="dn-k-mp-gh" id="${esc(`${pop}-g${gi}`)}">${esc(g.label)}</div>` +
          (g.items ?? [])
            .map(
              (it) =>
                `<button type="button" class="dn-k-mp-opt" data-v="${esc(it.value)}" data-label="${esc(it.label)}" data-group="${esc(g.label)}"${g.tag ? ` data-tag="${esc(g.tag)}"` : ""}${mark(it.value)}>` +
                `<span class="dn-k-mp-ol">${esc(it.label)}</span>${it.hint ? `<span class="dn-k-mp-oh">${esc(it.hint)}</span>` : ""}</button>`,
            )
            .join("") +
          `</div>`,
      )
      .join("") +
    `</div><p class="dn-k-mp-none" hidden data-none="${esc(kitT(lang, "kit.mp.none"))}"></p></div>`
  );
}

function searchpickerHtml(r, lang) {
  const pop = `${r.id}-mp`;
  const cur = r.value == null ? null : (r.groups ?? []).flatMap((g) => g.items ?? []).find((it) => it.value === r.value) ?? { value: r.value, label: r.value };
  const ro = !!r.readOnly;
  const nowHtml = cur
    ? `<span class="dn-k-sp-now"><span class="dn-k-sp-l">${esc(cur.label)}</span>${cur.hint ? `<span class="dn-k-mp-oh">${esc(cur.hint)}</span>` : ""}</span>`
    : `<span class="dn-k-sp-now dn-k-sp-empty">${esc(r.empty ?? kitT(lang, "kit.sp.empty"))}</span>`;
  return (
    `<div class="dn-k-txt">${head(r, lang)}</div>` +
    `<div class="dn-k-sp-cur" data-empty="${esc(r.empty ?? kitT(lang, "kit.sp.empty"))}" data-clear="${esc(r.clearLabel ?? kitT(lang, "kit.sp.clear"))}">${nowHtml}` +
    (ro
      ? ""
      : `<button type="button" class="${buttonClass("secondary", "md")} dn-k-mp-add" aria-expanded="false" aria-controls="${esc(pop)}" aria-label="${esc(kitT(lang, cur ? "kit.sp.changeOf" : "kit.sp.chooseOf", { label: r.label }))}">${esc(kitT(lang, cur ? "kit.sp.change" : "kit.sp.choose"))}</button>` +
        (cur ? `<button type="button" class="${buttonClass("ghost", "md")} dn-k-sp-clear">${esc(r.clearLabel ?? kitT(lang, "kit.sp.clear"))}</button>` : "")) +
    `</div>` +
    (ro ? "" : mpPopHtml({ ...r, free: false }, lang, pop, (v) => (v === r.value ? ' aria-current="true"' : ""), r.placeholder)) +
    stateHtml(r, lang)
  );
}

function multipickerHtml(r, lang) {
  const items = mpItems(r);
  const value = r.value ?? [];
  const pop = `${r.id}-mp`;
  const ro = !!r.readOnly;
  return (
    `<div class="dn-k-txt">${head(r, lang)}</div>` +
    `<ul class="dn-k-chips" aria-label="${esc(r.label)}" data-empty="${esc(r.empty ?? kitT(lang, "kit.mp.empty"))}">` +
    value.map((v) => chipHtml(v, items.get(v) ?? { ...prefixTags(r).get(prefixOf(v)), label: r.names?.[v], live: !!r.free }, lang, ro)).join("") +
    `</ul>` +
    (ro
      ? ""
      : `<button type="button" class="${buttonClass("secondary", "sm")} dn-k-mp-add" aria-expanded="false" aria-controls="${esc(pop)}">+ ${esc(r.addLabel ?? kitT(lang, "kit.mp.add"))}</button>` +
        mpPopHtml(r, lang, pop, (v) => (value.includes(v) ? ' aria-disabled="true"' : ""))) +
    stateHtml(r, lang)
  );
}

const liveAttrs = (f) => {
  if (!f) return "";
  const every = Number(f.every) > 0 ? ` data-dn-every="${Math.max(1, Math.round(Number(f.every)))}"` : "";
  const on = typeof f.on === "string" && /^[\w:.-]{1,64}$/.test(f.on) ? ` data-dn-on="${f.on}"` : "";
  return every + on;
};

const moveBtnHtml = (lang, item, name, dir, off) =>
  `<button type="button" class="${buttonClass("secondary", "sm")} dn-k-mv" data-dn-action="move-${dir}" data-dn-item="${esc(item)}" aria-label="${esc(kitT(lang, `kit.lrow.move${dir === "up" ? "Up" : "Down"}`, { name }))}"${off ? " disabled" : ""}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="${dir === "up" ? "M4 10l4-4 4 4" : "M4 6l4 4 4-4"}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;

function rowHtml(r, lang) {
  const wrap = (inner, cls = "") => {
    const grouped = r.kind !== "toggle" && lineHtml(r, lang) ? ` role="group"${r.label ? ` aria-label="${esc(r.label)}"` : ""} aria-describedby="${esc(metaId(r))}"` : "";
    return `<div class="dn-k dn-k-${r.kind}${cls}" data-dn-row="${esc(r.kind)}" data-entry="${esc(r.id)}"${liveAttrs(r.refresh)}${attrsOf(r.attrs)}${grouped}>${inner}</div>`;
  };
  switch (r.kind) {
    case "toggle":
      if (r.instant)
        return wrap(
          switchHtml({ id: `${r.id}-i`, label: r.label, help: r.help, on: r.checked, disabled: r.readOnly, meta: lineHtml(r, lang, "span"), metaId: metaId(r) }) +
            `<span class="dn-k-state" role="status" aria-live="polite" data-lang="${esc(r.lang ?? lang)}"></span>`,
          " dn-k-instant",
        );
      return wrap(settingRowHtml({ ...r, lang: r.lang ?? lang }));
    case "multipicker":
      return wrap(multipickerHtml(r, lang));
    case "searchpicker":
      return wrap(searchpickerHtml(r, lang));
    case "toggles":
      return wrap(
        `<div class="dn-k-txt">${head(r, lang)}</div>` +
          (r.groups ?? [])
            .map((g) => {
              const items = g.items ?? [];
              const sw = items
                .map((it) => switchHtml({ id: `${r.id}-${it.value}`, name: r.name ?? r.id, value: it.value, label: it.label, help: it.help, badge: it.badge, on: (r.value ?? []).includes(it.value), disabled: r.readOnly }))
                .join("");
              if (!g.label) return `<div class="dn-k-tg">${sw}</div>`;
              const on = items.filter((it) => (r.value ?? []).includes(it.value)).length;
              return (
                `<details class="dn-k-tg dn-k-tg-fold"${on || g.open ? " open" : ""}><summary class="dn-k-tg-s" aria-expanded="${on || g.open ? "true" : "false"}"><svg class="dn-k-tg-c" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="dn-k-tg-l">${esc(g.label)}</span>` +
                `<span class="dn-k-tg-n" data-of="${esc(kitT(r.lang ?? lang, "kit.tg.count", { on: "{on}", n: items.length }))}">${esc(kitT(r.lang ?? lang, "kit.tg.count", { on, n: items.length }))}</span></summary>${sw}</details>`
              );
            })
            .join("") +
          stateHtml(r, lang),
      );
    case "text":
      if (!r.form && r.type !== "number") return wrap(settingFieldHtml({ ...r, lang: r.lang ?? lang }));
      const meta = lineHtml(r, lang);
      const save = r.form && !r.readOnly ? btn(r.save ?? kitT(lang, "kit.verb.save"), { variant: "primary", size: "md", attrs: " data-dn-rowsave" }) : "";
      const bar = save || meta ? `<div class="dn-k-act">${meta}${save}</div>` : "";
      return wrap(
        (r.form ? formOpen(r.form) : "") +
          (meta ? fieldHtml({ lang, ...r }) + bar : withAct(fieldHtml({ lang, ...r }), bar)) +
          (r.form ? `${postLine(r, lang)}</form>` : ""),
      );
    case "picker":
      return wrap(
        (r.form ? formOpen(r.form, " data-dn-auto") : "") +
          fieldHtml({ lang, ...r }) +
          (r.form && !r.readOnly ? `<div class="dn-k-act dn-k-nojs">${btn(kitT(lang, "kit.verb.save"), { size: "md" })}</div>` : "") +
          (r.form ? `${postLine(r, lang)}</form>` : ""),
      );
    case "pickers":
      return wrap(
        `<div class="dn-k-txt">${head(r, lang)}</div>` +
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
    case "form": {
      const meta = lineHtml(r, lang);
      const aside = r.readOnly ? null : r.aside;
      return (
        `<form class="dn-k dn-k-form" data-dn-row="form" data-entry="${esc(r.id)}" method="${esc(r.method ?? "post")}" action="${esc(r.action)}"${r.saveState ? ` data-ss-form="${esc(r.saveState)}"` : ""}${meta ? ` aria-describedby="${esc(metaId(r))}"` : ""}${attrsOf(r.attrs)}>` +
        csrfHtml(r) +
        (r.label ? `<p class="dn-k-l dn-k-ftitle">${esc(r.label)}</p>` : "") +
        (r.help ? `<p class="dn-k-h" data-dk="help">${esc(r.help)}</p>` : "") +
        (r.status ? `<p class="dn-k-status" role="status">${esc(r.status)}</p>` : "") +
        errHtml(r.id, r.error) +
        formBody(r, lang, !meta && r.readOnly && !r.cancel ? "" : `<div class="dn-k-act${r.cancel ? " dn-k-foot" : ""}">` +
        (aside
          ? btn(aside.label, {
              type: aside.formAction ? "submit" : "button",
              variant: aside.danger === false ? "secondary" : "danger",
              size: "md",
              cls: "dn-k-aside",
              attrs:
                (aside.formAction ? ` formaction="${esc(aside.formAction)}" formnovalidate` : "") +
                actionAttrs({ action: aside.formAction ? null : (aside.action ?? "aside"), confirm: aside.confirm }),
            })
          : "") +
        meta +
        (r.cancel
          ? r.cancel.href
            ? `<a class="${buttonClass("secondary", "md")}" href="${esc(r.cancel.href)}"${r.cancel.inPane ? " data-dn-in-pane" : ""}>${esc(r.cancel.label ?? kitT(lang, "kit.verb.cancel"))}</a>`
            : btn(r.cancel.label ?? kitT(lang, "kit.verb.cancel"), { type: "button", size: "md", attrs: ` data-dn-action="${esc(r.cancel.action ?? "cancel")}"` })
          : "") +
        (r.readOnly ? "" : btn(r.submit ?? kitT(lang, "kit.verb.save"), { variant: r.danger ? "danger" : "primary", size: "md" })) +
        `</div>`) + `<span class="dn-k-state" role="status" aria-live="polite" data-lang="${esc(r.lang ?? lang)}"${r.saved ? ' data-dn-said="saved"' : ""}></span></form>`
      );
    }
    case "action":
      return wrap(
        `<div class="dn-k-txt">${head(r, lang)}${r.status ? `<span class="dn-k-status${r.failed ? ' dn-k-failed" role="alert"' : '" role="status"'}>${esc(r.status)}</span>` : ""}</div>` +
          `<div class="dn-k-act">${actionsHtml(r.buttons, lang)}</div>`,
      );
    case "list": {
      const all = r.rows ?? [];
      const moveBtn = (x, i, dir) => moveBtnHtml(lang, x.id ?? String(i), x.title, dir, dir === "up" ? i === 0 : i === all.length - 1);
      const rows = all
        .map((x, i) => {
          const acts = (r.move ? moveBtn(x, i, "up") + moveBtn(x, i, "down") : "") + actionsHtml(x.actions, lang, x.title);
          return listRowHtml({ ...x, lang, end: (x.end ?? "") + (acts ? `<span class="dn-k-ra">${acts}</span>` : "") });
        })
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
      const more = r.more?.href
        ? `<a class="dn-k-more" href="${esc(r.more.href)}"${attrsOf(r.more.attrs)}>${esc(r.more.label)}${r.more.external ? " ↗" : ""}</a>`
        : "";
      const txt = r.labelHidden ? (r.help ? `<span class="dn-k-h" data-dk="help">${esc(r.help)}</span>` : "") : head(r, lang);
      return wrap(
        (txt ? `<div class="dn-k-txt">${txt}</div>` : "") +
          (rows ? `<ul class="den-lrows" aria-label="${esc(r.label)}">${rows}</ul>` : `<p class="dn-k-empty">${esc(r.empty ?? "")}</p>`) +
          more +
          add +
          pager,
      );
    }
    case "swatch": {
      const tok = (v) => (typeof v === "string" && /^[a-z0-9-]{1,32}$/i.test(v) ? v : null);
      const dot = (v) => (tok(v) ? `<span class="dn-k-sw-dot" style="background:var(--pc-${tok(v)})" aria-hidden="true"></span>` : `<span class="dn-k-sw-dot" aria-hidden="true"></span>`);
      const opts = [...(r.auto ? [{ value: "", label: r.auto.label, shows: r.auto.value }] : []), ...(r.options ?? []).filter((x) => tok(x.value)).map((x) => ({ ...x, shows: x.value }))];
      const cur = r.value == null ? "" : String(r.value);
      const now = opts.find((x) => x.value === cur);
      const ro = r.readOnly ? " disabled" : "";
      return wrap(
        `<div class="dn-k-txt">${head(r, lang)}<span class="dn-k-sw-now">${now ? dot(now.shows) + `<span class="dn-k-sw-nl">${esc(now.label)}</span>` : ""}</span></div>` +
          `<div class="dn-k-sw" role="radiogroup" aria-label="${esc(r.label)}">` +
          opts
            .map(
              (x) =>
                `<label class="dn-k-sw-o${x.value === "" ? " dn-k-sw-auto" : ""}" title="${esc(x.label)}"><input type="radio" name="${esc(r.name ?? r.id)}" value="${esc(x.value)}" data-dn-shows="${esc(tok(x.shows) ?? "")}"${x.value === cur ? " checked" : ""}${ro}>${dot(x.shows)}<span class="dn-k-sw-l">${esc(x.label)}</span></label>`,
            )
            .join("") +
          `</div>` +
          stateHtml(r, lang),
      );
    }
    case "order": {
      const all = r.items ?? [];
      const off = !!r.readOnly;
      const items = all
        .map((x, i) =>
          listRowHtml({
            lang,
            title: x.label,
            kind: x.hint ? esc(x.hint) : "",
            attrs: { "data-v": x.value },
            end: `<span class="dn-k-ra">${moveBtnHtml(lang, x.value, x.label, "up", off || i === 0)}${moveBtnHtml(lang, x.value, x.label, "down", off || i === all.length - 1)}</span>`,
          }),
        )
        .join("");
      return wrap(
        `<div class="dn-k-txt">${head(r, lang)}</div>` +
          `<ol class="den-lrows dn-k-ord" aria-label="${esc(r.label)}">${items}</ol>` +
          `<span class="dn-k-ord-live" aria-live="polite"></span>` +
          (r.reset && !off ? `<div class="dn-k-act">${btn(r.reset.label, { type: "button", variant: "ghost", size: "md", attrs: ` data-dn-action="${esc(r.id)}|reset"` })}</div>` : "") +
          stateHtml(r, lang),
      );
    }
    case "note":
      return wrap(r.html ?? "");
    default:
      return wrap(`<p class="dn-k-err" role="alert">${esc(`Unknown row kind: ${r.kind}`)}</p>`);
  }
}

const CONTROL = /<input (?![^>]*type="(?:hidden|checkbox|radio)")[^>]*>|<select\b[\s\S]*?<\/select>|<textarea\b[\s\S]*?<\/textarea>/;

function withAct(field, act) {
  if (!act) return field;
  if (field.match(new RegExp(CONTROL.source, "g"))?.length !== 1 || /type="(?:checkbox|radio)"/.test(field)) return field + act;
  const withCount = new RegExp(`(${CONTROL.source})(<span class="dn-k-count"[^>]*>[\\s\\S]*?</span></span>)?`);
  return field.replace(withCount, (_, control, count) => `<div class="dn-k-inrow"><div class="dn-k-incol">${control}${count ?? ""}</div>${act}</div>`);
}

function formBody(r, lang, act) {
  const off = r.readOnly ? { readOnly: true } : {};
  const fields = (r.rows ?? []).map((f) => fieldHtml({ lang, ...f, ...off, inForm: true }));
  const shown = (r.rows ?? []).filter((f) => f.kind !== "hidden");
  if (fields.length === 1 && shown.length === 1 && !shown[0].code && !r.cancel && !lineHtml(r, lang)) return withAct(fields[0], act);
  return fields.join("") + act;
}

const speaks = (r) => Boolean(r.failed || r.error || r.saved || r.alert);

function headHtml(r, seen) {
  const head = r.heading && r.heading !== seen.heading ? `<h4 class="dn-k-gh">${esc(r.heading)}</h4>` : "";
  seen.heading = r.heading;
  return head;
}

const runHtml = (rows, lang, seen = {}) => rows.map((r) => headHtml(r, seen) + rowHtml(r, lang)).join("");

function foldHtml(id, label, rows, lang, seen) {
  const open = rows.some(speaks);
  return (
    `<button type="button" class="dn-k-morebtn" aria-expanded="${open}" aria-controls="${esc(id)}" data-dn-count="${rows.length}">${esc(label)}</button>` +
    `<div class="dn-k-morebox" id="${esc(id)}"${open ? "" : " hidden"}>${runHtml(rows, lang, seen)}</div>`
  );
}

function foldedHtml(rows, pane, lang) {
  const parts = [];
  const folds = new Map();
  let run = null;
  for (const r of rows) {
    if (!r.fold) {
      if (!run) parts.push((run = []));
      run.push(r);
      continue;
    }
    if (!folds.has(r.fold)) {
      folds.set(r.fold, []);
      parts.push(r.fold);
      run = null;
    }
    folds.get(r.fold).push(r);
  }
  let n = 0;
  const seen = {};
  return parts
    .map((p) => {
      if (Array.isArray(p)) return runHtml(p, lang, seen);
      const under = folds.get(p);
      return headHtml(under[0], seen) + foldHtml(`dn-fold-${pane}-${++n}`, p, under, lang, seen);
    })
    .join("");
}

function rowsWithMore(rows, pane, lang) {
  const under = rows.filter((r) => r.more === true);
  const shown = foldedHtml(rows.filter((r) => r.more !== true), pane, lang);
  if (!under.length) return shown;
  return shown + foldHtml(`dn-more-${pane}`, kitT(lang, "kit.dn.more", { n: under.length }), under, lang);
}

export function settingsPaneHtml(spec, paneId) {
  const lang = spec.lang || "en";
  const p = (spec.panes ?? []).find((x) => x.id === (paneId ?? spec.current)) ?? spec.panes?.[0];
  if (!p) return "";
  const notice = spec.notice && p.id === (spec.current ?? spec.panes[0].id) ? `<p class="dn-notice" role="status">${esc(spec.notice)}</p>` : "";
  const said = p.id === (spec.current ?? spec.panes[0].id) ? spec.saved : undefined;
  const isSaid = (r) => r.kind === "form" && (said === true || (typeof said === "string" && said !== "" && (said === r.id || said === r.saveState)));
  if (p.rows) return notice + rowsWithMore(p.rows.map((r) => (isSaid(r) ? { ...r, saved: true } : r)), p.id, lang);
  return notice + `<div class="dn-kbody" data-dn-body="${esc(p.id)}">${p.body ?? ""}</div>`;
}

const flat = (levels) => (levels ?? []).flatMap((l) => [l, ...(l.children ?? [])]);

export function settingsShellHtml(spec) {
  const lang = spec.lang || "en";
  const cur = flat(spec.levels).find((l) => l.id === spec.level);
  const mark = (l) => ({ id: l.id, label: l.label, href: l.href, current: l.id === spec.level, ...(l.children ? { children: l.children.map(mark) } : {}) });
  const tree = spec.nav ?? null;
  const contexts = !tree && spec.levels?.length
    ? { key: spec.kind, label: spec.words?.settingsFor, items: spec.levels.map(mark) }
    : undefined;
  if (contexts && spec.words?.filter) for (const it of contexts.items) if (it.children) it.filterLabel = spec.words.filter;
  const panes = (spec.panes ?? []).map((p) => {
    const named = (p.rows ?? []).flatMap((r) => [r, ...(r.kind === "form" ? r.rows ?? [] : []), ...(r.kind === "pickers" ? r.items ?? [] : [])]);
    const under = new Set((p.rows ?? []).filter((r) => r.more === true || r.fold).flatMap((r) => [r, ...(r.rows ?? []), ...(r.items ?? [])]));
    const entries = [...(p.entries ?? []), ...named.filter((r) => r.id && r.label).map((r) => ({ id: r.id, label: r.label, ...(r.terms ? { terms: r.terms } : {}), ...(under.has(r) ? { more: true } : {}) }))];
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
    title: cur && !tree ? `${spec.title} · ${cur.label}` : spec.title,
    param: spec.kind,
    base: spec.base,
    closeHref: spec.closeHref,
    lang,
    current: spec.current,
    named: spec.named,
    contexts,
    tree: tree ?? undefined,
    attrs: { "data-dn-shell": spec.kind },
    words: { search: spec.words?.search ?? (tree ? kitT(lang, "kit.dn.searchTree") : spec.kind === "settings" ? kitT(lang, "kit.dn.searchSettings") : undefined) },
    foot: spec.link
      ? [spec.link]
          .flat()
          .map((l) => `<a class="dn-k-link" href="${esc(l.href)}"${l.open === false ? "" : ` data-dn-open="${esc(l.href)}"`}>${esc(l.label)} ↗</a>`)
          .join('<span class="dn-k-sep" aria-hidden="true"> · </span>')
      : undefined,
    panes,
  });
}

function scrollerOf(el) {
  let n = el;
  while (n && !(n.scrollHeight > n.clientHeight && /auto|scroll/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
  return n;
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
  const opened = [...body.querySelectorAll(".dn-k-morebox:not([hidden])")].map((b) => b.id);
  body.innerHTML = inner;
  for (const id of opened) {
    const again = body.querySelector(`#${CSS.escape(id)}`);
    if (!again) continue;
    again.hidden = false;
    again.previousElementSibling?.setAttribute("aria-expanded", "true");
  }
  const back = body.querySelector('[aria-invalid="true"]') || (keep && body.querySelector(keep)) || body.querySelector('[role="alert"], [role="status"]');
  if (back) {
    if (!back.matches("input, select, textarea, button, a[href]")) back.setAttribute("tabindex", "-1");
    back.focus({ preventScroll: false });
  }
}

export function updateField(root, id, patch = {}) {
  const box = root?.querySelector?.(`[data-entry="${CSS.escape(id)}"]`);
  if (!box) return false;
  const radios = box.querySelector(".dn-k-opts");
  const select = box.querySelector(`select#${CSS.escape(id)}-i`);
  if (patch.options && (radios || select)) {
    const first = box.querySelector("input[type=radio], select");
    const cur = patch.value ?? (select ? select.value : box.querySelector("input[type=radio]:checked")?.value);
    const html = inputHtml({
      kind: "picker",
      id,
      name: first.name,
      style: select ? "select" : radios.classList.contains("dn-k-seg") ? "seg" : "radio",
      options: patch.options,
      value: patch.options.some((o) => o.value === cur) ? cur : undefined,
      required: select?.required,
      readOnly: [...box.querySelectorAll("input[type=radio], select")].every((i) => i.disabled),
    });
    const old = radios ?? select;
    if (old.nextElementSibling?.matches(".dn-k-seg-sel")) old.nextElementSibling.remove();
    old.insertAdjacentHTML("afterend", html);
    copyDescribed(old, old.nextElementSibling);
    old.remove();
    window.dispatchEvent(new Event("resize"));
  } else if (patch.value !== undefined) {
    const v = String(patch.value);
    const field = box.querySelector(`#${CSS.escape(id)}-i`);
    if (field && field.matches("input:not([type=radio]), textarea, select")) {
      field.value = v;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    } else for (const r of box.querySelectorAll("input[type=radio]")) r.checked = r.value === v;
    const folded = radios?.nextElementSibling?.matches(".dn-k-seg-sel") ? radios.nextElementSibling : null;
    if (folded) folded.value = v;
  }
  if (patch.error !== undefined) {
    box.querySelector(`#${CSS.escape(errId(id))}`)?.remove();
    const ctl = box.querySelector(`#${CSS.escape(id)}-i`) ?? box.querySelector(".dn-k-opts, .dn-k-mp-add");
    const ids = (ctl?.getAttribute("aria-describedby") ?? "").split(" ").filter((x) => x && x !== errId(id));
    if (patch.error) {
      box.insertAdjacentHTML("beforeend", errHtml(id, patch.error));
      ids.splice(ids.findIndex((x) => x === helpId(id) || x === `${id}-help`) + 1, 0, errId(id));
    }
    ctl?.toggleAttribute("aria-invalid", !!patch.error);
    if (patch.error) ctl?.setAttribute("aria-invalid", "true");
    if (ids.length) ctl?.setAttribute("aria-describedby", ids.join(" "));
    else ctl?.removeAttribute("aria-describedby");
    if (ctl?.nextElementSibling?.matches(".dn-k-seg-sel")) copyDescribed(ctl, ctl.nextElementSibling);
  }
  if (patch.ask !== undefined) {
    box.querySelector(":scope > .dn-k-ask")?.remove();
    if (patch.ask) {
      const a = patch.ask;
      box.insertAdjacentHTML(
        "beforeend",
        `<div class="dn-k-ask" role="status" data-dn-ask="${esc(id)}"><p class="dn-k-ask-t">${esc(a.text)}</p><div class="dn-k-ask-b">` +
          (a.buttons ?? []).map((b, i) => btn(b.label, { type: "button", variant: b.primary ?? i === 0 ? "primary" : "secondary", size: "md", attrs: ` data-dn-action="${esc(b.action)}"` })).join("") +
          `</div></div>`,
      );
      box.querySelector(":scope > .dn-k-ask button")?.focus();
    }
  }
  return true;
}

export function formDialog(spec, o = {}) {
  const id = spec.id ?? "dn-form-dlg";
  const lang = spec.lang ?? (document.documentElement.lang || "en");
  const f = spec.form ?? {};
  const form = { ...f, kind: "form", id: f.id ?? `${id}-f`, action: f.action ?? "", cancel: f.cancel ?? {}, lang };
  const h = mountDialog(dialogHtml({ kind: "panel", sheet: true, id, title: spec.title, subtitle: spec.subtitle, className: "dn-k-fdlg", body: `<div class="dn-k-fbody">${rowHtml(form, lang)}</div>` }));
  const d = h.dialog;
  const el = d.querySelector("form.dn-k-form");
  el.noValidate = true;
  const w = wireShell({ kind: "form", sel: `#${CSS.escape(id)}`, noNav: true, validate: o.validate });
  let result = null;
  const done = (v) => {
    result = v;
    h.close(v ? "submit" : "cancel");
  };
  const bad = () =>
    [...el.querySelectorAll("input, select, textarea")].find((i) => !i.disabled && i.type !== "hidden" && ((i.required && !String(i.value).trim()) || !i.checkValidity()));
  const errorsIn = async (errors) => {
    let first = null;
    for (const [k, msg] of Object.entries(errors ?? {})) {
      if (!updateField(d, k, { error: msg })) continue;
      first ??= d.querySelector(`[data-entry="${CSS.escape(k)}"]`);
    }
    first?.querySelector(`#${CSS.escape(first.dataset.entry)}-i, input:not([type=hidden]), select, textarea, button`)?.focus();
    return Boolean(first);
  };
  const onSubmit = async (e) => {
    if (e.target !== el) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const b = e.submitter ?? null;
    if (!b?.formNoValidate) {
      const x = bad();
      if (x) {
        const box = x.closest("[data-entry]");
        if (box) updateField(d, box.dataset.entry, { error: x.validationMessage || kitT(lang, "kit.form.required") });
        x.focus();
        return;
      }
    }
    if (!o.onSubmit) return done({ data: new FormData(el, b ?? undefined), submitter: b });
    const data = new FormData(el, b ?? undefined);
    el.setAttribute("aria-busy", "true");
    if (b) b.disabled = true;
    try {
      const r = await o.onSubmit(data, { form: el, submitter: b, dialog: d });
      if (r?.errors && (await errorsIn(r.errors))) return;
      done({ data, submitter: b, result: r });
    } catch (err) {
      if (!(await errorsIn(err?.errors))) {
        updateField(d, form.id, { error: err?.message || kitT(lang, "kit.dn.failed") });
        b?.focus();
      }
    } finally {
      el.removeAttribute("aria-busy");
      if (b) b.disabled = false;
      w.reqForms(d);
    }
  };
  const onInput = (e) => {
    const box = e.target.closest?.("[data-entry]");
    if (box && el.contains(box) && box.querySelector(":scope > .dn-k-err")) updateField(d, box.dataset.entry, { error: null });
  };
  const onAction = (e) => {
    if (e.detail?.action === "cancel" && e.detail.row === form.id) return void h.close("cancel");
    o.onAction?.(e.detail.action, e.detail.row, e);
  };
  d.addEventListener("submit", onSubmit, true);
  d.addEventListener("input", onInput);
  d.addEventListener("dn:action", onAction);
  const closed = new Promise((res) =>
    d.addEventListener(
      "close",
      () => {
        w.destroy();
        res(result);
      },
      { once: true },
    ),
  );
  h.show(o.opener);
  const ft = [...d.querySelectorAll(":scope > .dk-ft")].pop();
  const foot = el.querySelector(".dn-k-foot");
  foot?.setAttribute("data-dk-foot", "");
  if (ft && foot) {
    const rep = [...ft.children];
    foot.prepend(...ft.childNodes);
    ft.remove();
    rep[0]?.classList.add("dn-k-rep");
    for (const b of foot.querySelectorAll("button:not([type])")) b.type = "button";
  }
  w.reqForms(d);
  return { dialog: d, form: el, closed, close: () => h.close("cancel"), update: (fid, patch) => updateField(d, fid, patch) };
}

export function saveErrorHtml(lang, text) {
  return `<p class="dn-k-err dn-k-err-save" role="alert" data-dn-save><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="6.75" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 4.5v4M8 11.2v.1" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg><span>${esc(text)}</span>${btn(kitT(lang, "kit.verb.tryAgain"), { type: "button", cls: "dn-k-retry" })}</p>`;
}

export function footerHtml(lang) {
  return `<span class="dn-k-savestatus" role="status" aria-live="polite" data-dn-savestatus></span>${btn(kitT(lang, "kit.verb.cancel"), { type: "button", size: "md", attrs: ' data-dn-foot="cancel"' })}${btn(kitT(lang, "kit.verb.save"), { type: "button", variant: "primary", size: "md", attrs: ' data-dn-foot="save" disabled' })}`;
}

const FIELDS = ".dn-pane input:not([type=search]):not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]), .dn-pane textarea, .dn-pane select";

const selectMoved = (c) => {
  const ops = [...c.options];
  const was = ops.some((op) => op.defaultSelected) ? ops.map((op) => op.defaultSelected) : ops.map((_, i) => !c.multiple && i === 0);
  return ops.some((op, i) => op.selected !== was[i]);
};

const fieldMoved = (c) =>
  c.matches("input[type=checkbox], input[type=radio]") ? c.checked !== c.defaultChecked : c.matches("select") ? selectMoved(c) : c.value !== c.defaultValue;

const fieldKey = (c) => `${c.closest("[data-dn-row]")?.dataset.entry ?? ""}|${c.name || c.id}|${c.matches("input[type=checkbox], input[type=radio]") ? c.value : ""}`;
const fieldNow = (c) => (c.matches("input[type=checkbox], input[type=radio]") ? c.checked : c.value);

const fieldSnapshot = (root) => new Map([...root.querySelectorAll(FIELDS)].map((c) => [fieldKey(c), fieldNow(c)]));

const editedSince = (root, was) => [...root.querySelectorAll(FIELDS)].filter((c) => was.has(fieldKey(c)) && was.get(fieldKey(c)) !== fieldNow(c)).map((c) => [fieldKey(c), fieldNow(c)]);

const restoreEdits = (root, edited) => {
  if (!root || !edited.length) return;
  const want = new Map(edited);
  for (const c of root.querySelectorAll(FIELDS)) {
    const k = fieldKey(c);
    if (!want.has(k)) continue;
    if (c.matches("input[type=checkbox], input[type=radio]")) c.checked = want.get(k);
    else c.value = want.get(k);
  }
};

export function changedField(root) {
  for (const c of root.querySelectorAll(FIELDS)) if (fieldMoved(c)) return c;
  return null;
}

export function settleFields(root, keep) {
  for (const c of root.querySelectorAll(FIELDS)) {
    if (c.matches("input[type=checkbox], input[type=radio]")) {
      if (keep) c.defaultChecked = c.checked;
      else c.checked = c.defaultChecked;
    } else if (c.matches("select")) {
      const ops = [...c.options];
      if (keep) for (const op of ops) op.defaultSelected = op.selected;
      else {
        const any = ops.some((op) => op.defaultSelected);
        ops.forEach((op, i) => (op.selected = any ? op.defaultSelected : !c.multiple && i === 0));
      }
    } else if (keep) c.defaultValue = c.value;
    else c.value = c.defaultValue;
  }
}

export function mountSettingsShell(o) {
  return wireShell(o);
}

function wireShell(o) {
  const kind = o.kind;
  const sel = o.sel ?? `#${shellId(kind)}`;
  const headers = { accept: "text/html", "x-dn-pane": "1" };
  const nav = o.noNav ? { destroy() {} } : mountDialogNav({
    param: kind,
    onMount: (d) => mountFooter(d),
    words: o.words,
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
  const footerMode = Boolean(o.onChange) && o.footer !== false;
  const pending = new Map();
  const dlgEl = () => document.querySelector(sel);
  const pageLang = () => document.documentElement.lang || "en";
  const footBtn = (k) => dlgEl()?.querySelector(`[data-dn-foot="${k}"]`);
  const changedFieldIn = (f) => [...f.querySelectorAll("input:not([type=hidden]):not([type=submit]):not([type=button]), textarea, select")].some(fieldMoved);
  const formsChanged = () => [...(dlgEl()?.querySelectorAll(".dn-pane [data-dn-row] form") ?? [])].filter((f) => !f.matches(".dk-x-f") && changedFieldIn(f));
  let committing = false;
  const labelOf = (row) => {
    const l = row.querySelector(".dn-k-l, .den-switch-l, .den-lrow-t, label");
    if (!l) return (row.getAttribute("aria-label") ?? row.dataset.entry ?? "").trim();
    const c = l.cloneNode(true);
    c.querySelector("[data-dn-tag]")?.remove();
    return c.textContent.trim();
  };
  const rowsChanged = () => {
    const d = dlgEl();
    if (!d) return [];
    const set = new Set();
    for (const c of pending.values()) if (c.row.isConnected) set.add(c.row);
    for (const c of d.querySelectorAll(FIELDS)) {
      const r = c.closest("[data-dn-row]");
      if (r && fieldMoved(c)) set.add(r);
    }
    return [...set];
  };
  const setStatus = (text) => {
    const el = dlgEl()?.querySelector("[data-dn-savestatus]");
    if (el) el.textContent = text;
  };
  const markRows = (rows) => {
    const d = dlgEl();
    if (!d) return;
    for (const r of d.querySelectorAll("[data-dn-changed]")) {
      if (rows.includes(r)) continue;
      r.removeAttribute("data-dn-changed");
      r.querySelector(":scope [data-dn-tag]")?.remove();
    }
    for (const r of rows) {
      if (!r.hasAttribute("data-dn-changed")) r.setAttribute("data-dn-changed", "");
      if (!r.querySelector("[data-dn-tag]")) {
        const l = r.querySelector(".dn-k-l, .den-switch-l, .den-lrow-t, label");
        const tag = `<span class="dn-k-tag" data-dn-tag>${esc(kitT(pageLang(), r.hasAttribute("data-dn-removing") ? "kit.dn.willRemove" : "kit.dn.notSaved"))}</span>`;
        if (l) l.insertAdjacentHTML(l.matches(".dn-k-l, .den-switch-l, .den-lrow-t") || !l.querySelector(FIELDS) ? "beforeend" : "afterend", tag);
        else r.insertAdjacentHTML("afterbegin", tag);
      }
    }
  };
  let said = "";
  const syncFooter = () => {
    const rows = rowsChanged();
    markRows(rows);
    const b = footBtn("save");
    if (b) b.disabled = committing || !rows.length;
    if (!committing && !said) setStatus(rows.length ? (rows.length === 1 ? kitT(pageLang(), "kit.dn.changeOne") : kitT(pageLang(), "kit.dn.changeMany", { n: rows.length })) : "");
  };
  const valueText = (row, now) => {
    const c = row.querySelector(FIELDS);
    if (!c || c.matches("input[type=checkbox], input[type=radio]")) return "";
    if (c.matches("select")) return (now ? c.selectedOptions[0] : [...c.options].find((op) => op.defaultSelected) ?? c.options[0])?.textContent.trim() ?? "";
    return now ? c.value : c.defaultValue;
  };
  const summary = () => {
    const rows = rowsChanged();
    const lang = pageLang();
    if (rows.length === 1) {
      const row = rows[0];
      const was = valueText(row, false);
      const now = valueText(row, true);
      if (was !== "" || now !== "") return kitT(lang, "kit.dn.askFromTo", { what: labelOf(row), from: was, to: now });
      return kitT(lang, "kit.dn.askOne", { what: labelOf(row) });
    }
    return kitT(lang, "kit.dn.askMany", { n: rows.length, what: rows.map(labelOf).join(", ") });
  };
  const refuse = (rows) => {
    said = "x";
    for (const r of rows) r.setAttribute("data-dn-changed", "error");
    setStatus(rows.length === 1 ? kitT(pageLang(), "kit.dn.refusedOne") : kitT(pageLang(), "kit.dn.refusedMany", { n: rows.length }));
    rows[0].querySelector("input, textarea, select")?.focus();
  };
  const invalid = () => {
    const out = [];
    for (const row of rowsChanged()) {
      const c = row.querySelector("input[type=number]");
      if (!c || c.checkValidity()) continue;
      let err = row.querySelector(":scope .dn-k-err[data-dn-refused]");
      if (!err) {
        err = document.createElement("p");
        err.className = "dn-k-err";
        err.setAttribute("data-dn-refused", "");
        err.setAttribute("role", "alert");
        c.closest(".dn-k-f")?.append(err);
      }
      err.textContent = kitT(pageLang(), "kit.dn.numberRange", { min: c.min, max: c.max });
      c.setAttribute("aria-invalid", "true");
      out.push(row);
    }
    return out;
  };
  const saveNow = (row, id, value, el, retry) =>
    saveWith(row, () => o.onChange(id, value, el), retry ?? (() => {
      if (el?.type === "checkbox" && row.matches('.dn-k-instant, [data-dn-row="toggles"], .den-lrow')) {
        el.checked = !el.checked;
        el.dispatchEvent(new Event("change", { bubbles: true }));
      } else void saveNow(row, id, value, el).catch(() => {});
    }), el);
  const save = (row, id, value, el, retry) => {
    if (!o.onChange) return undefined;
    if (!footerMode || row.hasAttribute("data-dn-apply")) return saveNow(row, id, value, el, retry);
    const ctl = el?.matches?.(FIELDS) ? el : el?.querySelector?.(FIELDS);
    if (ctl) lastKey = fieldKey(ctl);
    pending.set(`${row.dataset.entry ?? ""}|${id}`, { row, id, value, el });
    syncFooter();
    return Promise.resolve();
  };
  const queueAct = (t) => {
    const row = t.closest(".den-lrow") ?? t.closest("[data-dn-row]");
    const key = `act|${t.dataset.dnAction}`;
    if (pending.has(key)) {
      pending.delete(key);
      row.removeAttribute("data-dn-removing");
      t.setAttribute("aria-pressed", "false");
    } else {
      pending.set(key, { row, id: t.dataset.dnAction, value: null, el: t, act: true });
      row.setAttribute("data-dn-removing", "");
      t.setAttribute("aria-pressed", "true");
    }
    said = "";
    syncFooter();
  };
  let lastKey = "";
  const backToWork = (d) => {
    const at = document.activeElement;
    if (at?.matches?.(FIELDS)) return;
    const ctl = lastKey ? [...d.querySelectorAll(FIELDS)].find((c) => fieldKey(c) === lastKey && !c.disabled) : null;
    (ctl ?? footBtn("cancel"))?.focus();
  };
  const settleSaved = (row, sent) => {
    if (!editedSince(row, sent).length) settleFields(row, true);
  };
  async function commit() {
    if (committing) return false;
    const d = dlgEl();
    if (!d) return false;
    for (const e of d.querySelectorAll("[data-dn-refused]")) e.remove();
    for (const c of d.querySelectorAll('[aria-invalid="true"]')) c.removeAttribute("aria-invalid");
    said = "";
    const bad = invalid();
    if (bad.length) {
      refuse(bad);
      return false;
    }
    committing = true;
    const sent = fieldSnapshot(d);
    syncFooter();
    let ok = true;
    try {
      for (const [k, c] of [...pending]) {
        await saveNow(c.row, c.id, c.value, c.el, () => void commit());
        pending.delete(k);
        if (![...pending.values()].some((x) => x.row === c.row)) settleSaved(c.row, sent);
      }
      for (const f of formsChanged()) {
        await submitForm(f, null, f.closest(".dn-pane-body"));
        settleSaved(f, sent);
      }
    } catch {
      ok = false;
    } finally {
      committing = false;
    }
    if (ok) {
      const edited = editedSince(d, sent);
      window.dispatchEvent(new CustomEvent("den:settings-committed"));
      settleFields(d, true);
      await redrawPane(fieldSnapshot(d), edited);
      if (dlgEl()) backToWork(dlgEl());
      lastKey = "";
      window.dispatchEvent(new CustomEvent("den:setting-saved"));
      said = rowsChanged().length ? "" : "saved";
      if (said) setStatus(kitT(pageLang(), "kit.dn.savedNow"));
    } else {
      const left = rowsChanged();
      if (left.length) refuse(left);
    }
    syncFooter();
    return ok;
  }
  async function discard() {
    const queued = [...pending.values()].some((c) => c.act);
    pending.clear();
    window.dispatchEvent(new CustomEvent("den:settings-discarded"));
    const d = dlgEl();
    if (d) settleFields(d, false);
    if (queued || d?.querySelector("[data-dn-apply]")) await redrawPane();
    syncFooter();
  }
  const onFootClick = (e) => {
    const b = e.target.closest?.("[data-dn-foot]");
    if (!b || !b.closest(sel)) return;
    e.preventDefault();
    if (b.dataset.dnFoot === "save") void commit();
    else dlgEl()?.querySelector('[data-dk="close"]')?.click();
  };
  const onFootInput = (e) => {
    const t = e.target;
    if (!footerMode || !t.closest?.(sel)) return;
    const f = t.closest(".den-setfield");
    const row = f?.closest("[data-dn-row]");
    if (row && f.dataset.dnHydrated && t.matches("input, textarea")) save(row, row.dataset.entry, t.value, f);
    const mine = t.closest("[data-dn-row]");
    mine?.querySelector("[data-dn-refused]")?.remove();
    t.removeAttribute?.("aria-invalid");
    if (mine?.getAttribute("data-dn-changed") === "error") mine.setAttribute("data-dn-changed", "");
    said = "";
    syncFooter();
  };
  const liftToasts = (d) => {
    if (d._dnLift) return;
    d._dnLift = true;
    const root = document.documentElement.style;
    const footOf = () => d.querySelector(".dk-ft");
    const set = () => {
      const r = footOf()?.getBoundingClientRect();
      if (!r || !r.height || !d.open) root.removeProperty("--dn-foot-top");
      else root.setProperty("--dn-foot-top", `${Math.max(0, Math.round(innerHeight - r.top))}px`);
    };
    const ro = new ResizeObserver(set);
    ro.observe(d);
    const f = footOf();
    if (f) ro.observe(f);
    addEventListener("resize", set);
    d.addEventListener(
      "close",
      () => {
        ro.disconnect();
        removeEventListener("resize", set);
        root.removeProperty("--dn-foot-top");
        d._dnLift = false;
      },
      { once: true },
    );
    set();
  };
  const mountFooter = (d) => {
    if (!footerMode || !d?.matches?.(sel)) return;
    d.setAttribute("data-dn-footer", "");
    if (!d.querySelector("[data-dn-foot]")) {
      const foot = [...d.querySelectorAll(":scope > .dk-ft, :scope .dk-ft")].pop();
      if (foot) foot.insertAdjacentHTML("beforeend", footerHtml(d.getAttribute("lang") || pageLang()));
      else d.insertAdjacentHTML("beforeend", `<div class="dk-ft">${footerHtml(d.getAttribute("lang") || pageLang())}</div>`);
    }
    liftToasts(d);
    d._dnSummary = summary;
    d._dnChanged = () => (pending.size || changedField(d) ? footBtn("save") ?? d : null);
    d._dnSave = commit;
    d._dnQueue = save;
    d._dnDiscard = discard;
    syncFooter();
  };
  const lineOf = (row) => row.querySelector(":scope > .dn-k-state") ?? row.querySelector(":scope.den-setrow .den-setrow-state");
  const live = (row) => row.isConnected && row.closest("dialog")?.open !== false;
  const backOnline = (ms) =>
    new Promise((r) => {
      const done = () => {
        clearTimeout(t);
        window.removeEventListener("online", done);
        r();
      };
      const t = setTimeout(done, ms);
      window.addEventListener("online", done);
    });
  const turns = new WeakMap();
  const saveWith = async (row, run, again, el) => {
    const turn = (turns.get(row) ?? 0) + 1;
    turns.set(row, turn);
    const st = lineOf(row);
    const say = (k) => {
      if (st && !footerMode) st.textContent = settingStateText(k, st.dataset.lang || "en");
    };
    say("saving");
    row.setAttribute("aria-busy", "true");
    row.querySelector(":scope > .dn-k-err[data-dn-save]")?.remove();
    try {
      let res;
      for (let i = 0; ; i++) {
        try {
          res = await run();
          break;
        } catch (err) {
          if (!err?.lost || !live(row)) throw err;
          if (st) st.textContent = kitT(st.dataset.lang || "en", "kit.savestate.error");
          await backOnline(Math.min(1000 * 2 ** i, 15000));
          if (!live(row)) throw err;
        }
      }
      say("saved");
      if (st && typeof res?.said === "string" && res.said) st.textContent = res.said;
      return res;
    } catch (err) {
      if (turns.get(row) !== turn) throw err;
      say("");
      if (el?.type === "checkbox" && row.matches('.dn-k-instant, [data-dn-row="toggles"], .den-lrow')) el.checked = !el.checked;
      const lang = row.querySelector(".dn-k-state")?.dataset.lang || document.documentElement.lang || "en";
      const t = document.createElement("template");
      t.innerHTML = saveErrorHtml(lang, err?.message || kitT(lang, "kit.dn.failed"));
      const p = t.content.firstElementChild;
      const retry = p.querySelector(".dn-k-retry");
      const own = el?.type === "submit" ? el : row.matches("form") ? row.querySelector('button[type="submit"]') : null;
      if (own?.offsetParent) retry.remove();
      else
        retry.addEventListener("click", () => {
          p.remove();
          again();
        });
      row.append(p);
      throw err;
    } finally {
      if (turns.get(row) === turn) row.removeAttribute("aria-busy");
    }
  };
  const hydrateCode = (el) => {
    if (el.dataset.dnHydrated) return;
    el.dataset.dnHydrated = "1";
    wireCodeInput(el, { words: { progress: kitT(document.documentElement.lang || "en", "kit.code.progress") } });
  };
  const onCodeFocus = (e) => {
    const el = e.target.closest?.("[data-den-code]");
    if (el?.closest(sel)) hydrateCode(el);
  };
  document.addEventListener("focusin", onCodeFocus);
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
    for (const el of body.querySelectorAll("[data-den-code]")) hydrateCode(el);
    reqForms(body);
    segFit(body);
    segRo?.observe(body);
    liveRows(body);
    sayOnce(body);
    if (o.onPane) o.onPane(currentPane(), body);
  };
  const lives = new Map();
  const stopLive = (id) => {
    const l = lives.get(id);
    if (!l) return;
    clearInterval(l.timer);
    if (l.on) window.removeEventListener(l.on, l.tick);
    lives.delete(id);
  };
  const liveRow = (body, id) => {
    const row = body.querySelector(`[data-dn-row][data-entry="${CSS.escape(id)}"]`);
    return row && body.isConnected && !body.closest("[hidden]") && body.closest("dialog")?.open !== false ? row : null;
  };
  async function refreshLive(body, id) {
    const l = lives.get(id);
    if (!l || l.busy) return;
    if (!liveRow(body, id)) return stopLive(id);
    l.busy = true;
    try {
      const next = await o.refreshRow(id);
      const row = liveRow(body, id);
      if (!next || !row || lives.get(id) !== l) return;
      const focusables = [...row.querySelectorAll("input, select, textarea, button, a[href]")];
      const at = focusables.indexOf(document.activeElement);
      const t = document.createElement("template");
      t.innerHTML = rowHtml({ ...next, id }, document.documentElement.lang || "en");
      const fresh = t.content.firstElementChild;
      if (!fresh) return;
      row.replaceWith(fresh);
      reqForms(fresh);
      if (at >= 0) (fresh.querySelectorAll("input, select, textarea, button, a[href]")[at] ?? fresh.querySelector("button, a[href], input"))?.focus();
    } catch (err) {
      o.onFail?.(`refresh:${id}`, err instanceof Error ? err.message : String(err));
    } finally {
      l.busy = false;
    }
  }
  function liveRows(body) {
    for (const id of [...lives.keys()]) if (lives.get(id).body !== body || !liveRow(body, id)) stopLive(id);
    if (!o.refreshRow) return;
    for (const row of body.querySelectorAll("[data-dn-row][data-dn-every], [data-dn-row][data-dn-on]")) {
      const id = row.dataset.entry;
      if (lives.has(id)) continue;
      const l = { body, on: row.dataset.dnOn, busy: false };
      l.tick = () => refreshLive(body, id);
      if (row.dataset.dnEvery) l.timer = setInterval(l.tick, Number(row.dataset.dnEvery) * 1000);
      if (l.on) window.addEventListener(l.on, l.tick);
      lives.set(id, l);
    }
  }
  const onChangeEv = (e) => {
    const t = e.target;
    if (!o.onChange || !t.closest?.(sel) || t.form || !t.matches("input, select, textarea") || t.matches(".dn-k-seg-sel")) return;
    if (t.matches("[data-dn-rsw]")) {
      const lrow = t.closest(".den-lrow");
      if (!lrow.querySelector(":scope > .dn-k-state")) lrow.insertAdjacentHTML("beforeend", `<span class="dn-k-state" role="status" aria-live="polite" data-lang="${esc(t.closest("[data-dn-row]")?.querySelector(".dn-k-state")?.dataset.lang ?? (document.documentElement.lang || "en"))}"></span>`);
      void save(lrow, t.dataset.dnRsw, t.checked, t).catch(() => {});
      return;
    }
    const sw = t.closest('[data-dn-row="swatch"]');
    if (sw) {
      const was = sw.dataset.dnWas ?? [...sw.querySelectorAll("input[type=radio]")].find((i) => i.defaultChecked)?.value ?? "";
      const show = (v) => {
        const i = [...sw.querySelectorAll("input[type=radio]")].find((x) => x.value === v);
        if (!i) return;
        i.checked = true;
        const now = sw.querySelector(".dn-k-sw-now");
        now.innerHTML = i.nextElementSibling.outerHTML + `<span class="dn-k-sw-nl"></span>`;
        now.querySelector(".dn-k-sw-nl").textContent = i.parentElement.querySelector(".dn-k-sw-l").textContent;
      };
      const go = (v) => {
        show(v);
        return save(sw, sw.dataset.entry, v === "" ? null : v, t, () => void go(v))
          .then(() => (sw.dataset.dnWas = v))
          .catch(() => show(was));
      };
      void go(t.value);
      return;
    }
    const row = t.closest('[data-dn-row="picker"], [data-dn-row="pickers"], [data-dn-row="text"], [data-dn-row="toggles"], .dn-k-instant');
    if (row?.dataset.dnRow === "toggles") {
      const counts = () => {
        for (const d of row.querySelectorAll(".dn-k-tg-fold")) {
          const n = d.querySelector(".dn-k-tg-n");
          n.textContent = n.dataset.of.replace("{on}", String(d.querySelectorAll("input[data-den-switch]:checked").length));
        }
      };
      counts();
      const on = [...row.querySelectorAll("input[data-den-switch]:checked")].map((i) => i.value);
      void save(row, row.dataset.entry, on, t).catch(counts);
      return;
    }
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
  async function redrawPane(base, before = []) {
    const body = currentBody();
    const pane = currentPane();
    if (!body || !o.src) return;
    const q = new URLSearchParams(location.search);
    const ctx = Object.fromEntries((o.keys ?? ["project"]).filter((k) => q.has(k)).map((k) => [k, q.get(k)]));
    let html;
    if (typeof o.src === "function") html = settingsShellHtml({ ...(await o.src(pane, ctx)), kind, as: "dialog" });
    else {
      const u = new URL(o.src, location.href);
      u.searchParams.set(kind, pane);
      for (const [k, v] of Object.entries(ctx)) u.searchParams.set(k, v);
      const r = await fetch(u, { credentials: "same-origin", headers: { accept: "text/html", "x-dn-shell": "1" } }).catch(() => null);
      if (!r?.ok) return;
      html = await r.text();
    }
    const scroller = scrollerOf(body);
    const at = scroller ? scroller.scrollTop : 0;
    const late = base && dlgEl() ? editedSince(dlgEl(), base) : [];
    await swapInto(body, html, pane);
    restoreEdits(dlgEl(), [...before, ...late]);
    after(body);
    if (scroller && scroller.scrollTop !== at) scroller.scrollTop = at;
  }
  const sayOnce = (root) => {
    const lines = [...root.querySelectorAll(".dn-k-state[data-dn-said], .den-setrow-state[data-dn-said]")].map((st) => [st, st.dataset.dnSaid]);
    if (!lines.length) return;
    for (const [st] of lines) st.removeAttribute("data-dn-said");
    requestAnimationFrame(() => {
      for (const [st, said] of lines) st.textContent = said === "saved" ? settingStateText("saved", st.dataset.lang || "en") : said;
    });
  };
  const notSaved = (lang, why) => kitT(lang, "kit.form.notSaved") + (why ? ` ${why}` : "");
  async function postForm(f, sub, body) {
    const method = (f.getAttribute("method") || "get").toUpperCase();
    const data = new FormData(f, sub ?? undefined);
    const u = new URL(sub?.getAttribute("formaction") || f.getAttribute("action") || location.href, location.href);
    if (method === "GET") for (const [k, v] of data) u.searchParams.set(k, String(v));
    const r = await fetch(u, { method, body: method === "GET" ? undefined : data, credentials: "same-origin", headers }).catch(() => null);
    if (!r) throw Object.assign(new Error(notSaved(f.querySelector(":scope > .dn-k-state")?.dataset.lang || "en")), { lost: true });
    if (r.status >= 500) throw new Error(notSaved(f.querySelector(":scope > .dn-k-state")?.dataset.lang || "en"));
    await answer(r, body);
    return r.ok ? "saved" : null;
  }
  async function submitForm(f, sub, body) {
    const id = f.dataset.entry;
    const lang = f.querySelector(":scope > .dn-k-state")?.dataset.lang || document.documentElement.lang || "en";
    let said = null;
    const run = async () => {
      if (sub) sub.disabled = true;
      try {
        if (o.onSubmit) {
          let res;
          try {
            res = await o.onSubmit(id, f, sub);
          } catch (err) {
            throw new Error(notSaved(lang, err instanceof Error ? err.message : ""));
          }
          if (res !== false) {
            if (res?.redraw && f.isConnected) {
              said = typeof res.said === "string" && res.said ? res.said : "saved";
              await redrawPane();
            }
            return res;
          }
        }
        said = await postForm(f, sub, body);
        return undefined;
      } finally {
        if (sub) sub.disabled = false;
      }
    };
    await saveWith(f, run, () => void submitForm(f, sub, body).catch(() => {}), sub);
    const rowId = f.closest("[data-entry]")?.dataset.entry ?? "";
    const box = currentBody()?.querySelector(`[data-entry="${CSS.escape(rowId)}"]`);
    const now = box?.matches("form") ? box : box?.querySelector(":scope > form");
    if (said && now && now !== f) {
      const st = lineOf(now);
      if (st) st.dataset.dnSaid = said;
      sayOnce(now);
    }
  }
  const onSubmit = async (e) => {
    const f = e.target;
    if (!(f instanceof HTMLFormElement) || !f.closest(sel) || f.matches(".dk-x-f") || f.method === "dialog") return;
    const body = f.closest(".dn-pane-body");
    if (!body || (o.onForm && o.onForm(f) === false)) return;
    e.preventDefault();
    if (footerMode && f.closest('[data-dn-row="text"]')) {
      void commit();
      return;
    }
    if (f.getAttribute("aria-busy") === "true") return;
    await submitForm(f, e.submitter ?? null, body).catch(() => {});
  };
  const orderVals = (ol) => [...ol.children].map((li) => li.dataset.v);
  const orderEnds = (ol) => {
    const lis = [...ol.children];
    lis.forEach((li, i) => {
      li.querySelector('[data-dn-action="move-up"]').disabled = i === 0;
      li.querySelector('[data-dn-action="move-down"]').disabled = i === lis.length - 1;
    });
  };
  const orderSet = (ol, vals) => {
    for (const v of vals) {
      const li = [...ol.children].find((x) => x.dataset.v === v);
      if (li) ol.append(li);
    }
    orderEnds(ol);
  };
  async function orderMove(t) {
    const row = t.closest('[data-dn-row="order"]');
    const ol = row.querySelector(".dn-k-ord");
    const li = t.closest("li");
    const up = t.dataset.dnAction === "move-up";
    const sib = up ? li.previousElementSibling : li.nextElementSibling;
    if (!sib || !ol) return;
    const before = orderVals(ol);
    if (up) sib.before(li);
    else sib.after(li);
    orderEnds(ol);
    (t.disabled ? li.querySelector(`[data-dn-action="move-${up ? "down" : "up"}"]`) : t).focus();
    const lang = row.querySelector(".dn-k-state")?.dataset.lang || "en";
    const live = row.querySelector(".dn-k-ord-live");
    const n = [...ol.children].indexOf(li) + 1;
    if (live) live.textContent = kitT(lang, "kit.k.moved", { name: li.querySelector(".den-lrow-t")?.textContent ?? "", n, total: ol.children.length });
    const next = orderVals(ol);
    try {
      await save(row, row.dataset.entry, next, t, async () => {
        orderSet(ol, next);
        await save(row, row.dataset.entry, next, t).catch(() => orderSet(ol, before));
      });
    } catch {
      orderSet(ol, before);
    }
  }
  const copyText = async (t) => {
    const box = t.closest("[data-den-setfield]")?.querySelector("input, textarea");
    if (!box) return;
    const lang = t.dataset.lang || t.closest("[lang]")?.getAttribute("lang") || document.documentElement.lang || "en";
    let ok = false;
    try {
      await navigator.clipboard.writeText(box.value);
      ok = true;
    } catch {
      box.select();
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
    }
    t.textContent = kitT(lang, ok ? "kit.verb.copied" : "kit.verb.copyFailed");
    let said = t.parentElement.querySelector(":scope > .dn-k-copied");
    if (!said) {
      said = document.createElement("span");
      said.className = "dn-k-sr dn-k-copied";
      said.setAttribute("role", "status");
      said.setAttribute("aria-live", "polite");
      t.after(said);
    }
    said.textContent = "";
    requestAnimationFrame(() => (said.textContent = t.textContent));
    clearTimeout(t._dnCopied);
    t._dnCopied = setTimeout(() => {
      t.textContent = kitT(lang, "kit.verb.copy");
      said.textContent = "";
    }, 2000);
  };
  const rowOf = (b) => b.closest("[data-dn-ask]")?.dataset.dnAsk ?? b.closest("[data-dn-row]")?.dataset.entry;
  const askKey = (b) => JSON.stringify([rowOf(b), b.dataset.dnAction, b.dataset.dnItem, b.dataset.dnConfirm, b.getAttribute("formaction"), b.getAttribute("href")]);
  const standingIn = (key) => [...document.querySelectorAll(`${sel} [data-dn-confirm]`)].find((b) => askKey(b) === key);
  const onClick = async (e) => {
    let t = e.target.closest?.(`${sel} [data-dn-in-pane], ${sel} [data-dn-confirm], ${sel} button[data-dn-action], ${sel} button[data-den-copy]`);
    if (!t || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    if (t.matches("[data-den-copy]")) return void copyText(t);
    if (footerMode && t.matches("[data-dn-queue]")) {
      e.preventDefault();
      return void queueAct(t);
    }
    if (t.matches('[data-dn-row="order"] [data-dn-action^="move-"]')) return void orderMove(t);
    if (t.dataset.dnConfirm) {
      e.preventDefault();
      e.stopPropagation();
      const c = JSON.parse(t.dataset.dnConfirm);
      const key = askKey(t);
      for (const step of c.steps ?? [c]) if (!(await askConfirm({ danger: !!c.danger, ...step, message: step.message ?? step.body }))) return;
      t = t.isConnected ? t : standingIn(key);
      if (!t) return;
      delete t.dataset.dnConfirm;
      try {
        if (t.form && t.type === "submit") t.form.requestSubmit(t);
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
    if (t.matches("button[data-dn-action]") && (!t.form || t.type === "button"))
      t.dispatchEvent(new CustomEvent("dn:action", { bubbles: true, detail: { action: t.dataset.dnAction, row: rowOf(t), ...(t.dataset.dnItem != null ? { item: t.dataset.dnItem } : {}) } }));
  };
  const mpValue = (row) => [...row.querySelectorAll(".dn-k-chip")].map((c) => c.dataset.v);
  const mpOpen = (row, open) => {
    const pop = row.querySelector(".dn-k-mp-pop");
    const add = row.querySelector(".dn-k-mp-add");
    if (!pop || !add) return;
    pop.hidden = !open;
    add.setAttribute("aria-expanded", String(open));
    if (open) {
      const q = pop.querySelector(".dn-k-mp-q");
      q.value = "";
      mpFilter(row, "");
      q.focus();
    }
  };
  const mpFilter = (row, raw) => {
    const q = raw.trim().toLowerCase();
    let any = false;
    for (const g of row.querySelectorAll(".dn-k-mp-g")) {
      let n = 0;
      for (const o of g.querySelectorAll(".dn-k-mp-opt")) {
        const hit = !q || `${o.dataset.label} ${o.dataset.v} ${o.dataset.group}`.toLowerCase().includes(q);
        o.hidden = !hit;
        if (hit) n++;
      }
      g.hidden = !n;
      any ||= n > 0;
    }
    const none = row.querySelector(".dn-k-mp-none");
    const free = row.querySelector(".dn-k-mp-free");
    const typed = raw.trim();
    const err = row.querySelector(".dn-k-mp-err");
    if (err) {
      err.hidden = true;
      err.textContent = "";
      row.querySelector(".dn-k-mp-q").removeAttribute("aria-invalid");
      row.querySelector(".dn-k-mp-q").removeAttribute("aria-describedby");
    }
    if (free) {
      const lc = typed.toLowerCase();
      const exact = !!mpExact(row, lc) || mpValue(row).some((v) => v.toLowerCase() === lc);
      free.hidden = !typed || exact;
      free.dataset.v = typed;
      free.innerHTML = `<span class="dn-k-mp-plus" aria-hidden="true">+</span><span>${esc(free.dataset.word.replace("{q}", typed))}</span>`;
      free.classList.toggle("dn-k-mp-act", !free.hidden);
      const q = row.querySelector(".dn-k-mp-q");
      if (free.hidden) q.removeAttribute("aria-activedescendant");
      else q.setAttribute("aria-activedescendant", free.id);
    }
    none.hidden = any || (free && !free.hidden);
    none.textContent = none.hidden ? "" : none.dataset.none.replace("{q}", typed);
  };
  const mpExact = (row, lc) =>
    [...row.querySelectorAll(".dn-k-mp-opt:not(.dn-k-mp-free)")].find((o) => o.dataset.v.toLowerCase() === lc || o.dataset.label.toLowerCase() === lc);
  const mpFree = async (row, v) => {
    const q = row.querySelector(".dn-k-mp-q");
    const err = row.querySelector(".dn-k-mp-err");
    const why = o.validate ? await o.validate(row.dataset.entry, v) : null;
    if (why) {
      err.textContent = String(why);
      err.hidden = false;
      q.setAttribute("aria-invalid", "true");
      q.setAttribute("aria-describedby", err.id);
      row.querySelector(".dn-k-mp-free").hidden = true;
      q.removeAttribute("aria-activedescendant");
      q.focus();
      return;
    }
    const before = { list: mpValue(row), html: row.querySelector(".dn-k-chips").innerHTML };
    const lang = row.querySelector(".dn-k-state")?.dataset.lang || "en";
    row.querySelector(".dn-k-chips").insertAdjacentHTML("beforeend", chipHtml(v, { label: v, live: true }, lang));
    q.value = "";
    mpFilter(row, "");
    await mpSave(row, before, q);
  };
  const mpSave = async (row, before, focusTo) => {
    const vals = row.querySelector(":scope > .dn-k-mp-vals");
    if (vals) {
      vals.innerHTML = mpValsHtml(vals.dataset.name, mpValue(row));
      vals.dispatchEvent(new Event("input", { bubbles: true }));
      focusTo?.focus();
      return;
    }
    const tried = mpValue(row);
    const triedChips = row.querySelector(".dn-k-chips").innerHTML;
    const setChips = (html, list) => {
      row.querySelector(".dn-k-chips").innerHTML = html;
      for (const o of row.querySelectorAll(".dn-k-mp-opt")) o.toggleAttribute("aria-disabled", list.includes(o.dataset.v));
    };
    const retry = () => {
      setChips(triedChips, tried);
      return mpSave(row, before, null);
    };
    try {
      await save(row, row.dataset.entry, tried, row, retry);
    } catch {
      setChips(before.html, before.list);
    }
    focusTo?.focus();
  };
  async function spPick(row, v) {
    const lang = row.querySelector(".dn-k-state")?.dataset.lang || "en";
    const cur = row.querySelector(".dn-k-sp-cur");
    const before = cur.innerHTML;
    const was = row.querySelector('.dn-k-mp-opt[aria-current="true"]')?.dataset.v ?? null;
    if (v === was) {
      mpOpen(row, false);
      row.querySelector(".dn-k-mp-add")?.focus();
      return;
    }
    const opt = v == null ? null : [...row.querySelectorAll(".dn-k-mp-opt")].find((o) => o.dataset.v === v);
    const draw = (val, o) => {
      spMark(row, val);
      const label = row.querySelector(".dn-k-l")?.textContent ?? "";
      const now = document.createElement("span");
      now.className = "dn-k-sp-now" + (o ? "" : " dn-k-sp-empty");
      if (o) {
        const l = document.createElement("span");
        l.className = "dn-k-sp-l";
        l.textContent = o.dataset.label;
        now.append(l);
        const h = o.querySelector(".dn-k-mp-oh");
        if (h) now.append(h.cloneNode(true));
      } else now.textContent = cur.dataset.empty;
      const add = cur.querySelector(".dn-k-mp-add");
      add.textContent = kitT(lang, o ? "kit.sp.change" : "kit.sp.choose");
      add.setAttribute("aria-label", kitT(lang, o ? "kit.sp.changeOf" : "kit.sp.chooseOf", { label }));
      cur.querySelector(".dn-k-sp-now").replaceWith(now);
      let clr = cur.querySelector(".dn-k-sp-clear");
      if (o && !clr) {
        add.insertAdjacentHTML("afterend", `<button type="button" class="${buttonClass("ghost", "md")} dn-k-sp-clear"></button>`);
        clr = cur.querySelector(".dn-k-sp-clear");
        clr.textContent = cur.dataset.clear;
      } else if (!o && clr) clr.remove();
    };
    draw(v, opt);
    mpOpen(row, false);
    row.querySelector(".dn-k-mp-add")?.focus();
    try {
      await save(row, row.dataset.entry, v, row.querySelector(".dn-k-mp-add"), () => void spPick(row, v));
    } catch {
      cur.innerHTML = before;
      spMark(row, was);
    }
  }
  const onMpClick = (e) => {
    const t = e.target.closest?.(`${sel} [data-dn-row="multipicker"] button, ${sel} [data-dn-row="searchpicker"] button`);
    const row = t?.closest(MP_ROW);
    if (!row) {
      for (const p of document.querySelectorAll(`${sel} .dn-k-mp-pop:not([hidden])`))
        if (!p.closest(MP_ROW).contains(e.target)) mpOpen(p.closest(MP_ROW), false);
      return;
    }
    if (t.matches(".dn-k-mp-add")) mpOpen(row, row.querySelector(".dn-k-mp-pop").hidden);
    else if (row.dataset.dnRow === "searchpicker") {
      if (t.matches(".dn-k-mp-opt")) void spPick(row, t.dataset.v);
      else if (t.matches(".dn-k-sp-clear")) void spPick(row, null);
    }
    else if (t.matches(".dn-k-mp-free")) void mpFree(row, t.dataset.v);
    else if (t.matches(".dn-k-mp-opt")) {
      if (t.getAttribute("aria-disabled") === "true") return;
      const before = { list: mpValue(row), html: row.querySelector(".dn-k-chips").innerHTML };
      const lang = row.querySelector(".dn-k-state")?.dataset.lang || "en";
      row.querySelector(".dn-k-chips").insertAdjacentHTML("beforeend", chipHtml(t.dataset.v, { label: t.dataset.label, group: t.dataset.group, tag: t.dataset.tag, live: true }, lang));
      t.setAttribute("aria-disabled", "true");
      void mpSave(row, before, row.querySelector(".dn-k-mp-q"));
    } else if (t.matches(".dn-k-chip-x")) {
      const before = { list: mpValue(row), html: row.querySelector(".dn-k-chips").innerHTML };
      const chip = t.closest(".dn-k-chip");
      const next = chip.nextElementSibling?.querySelector(".dn-k-chip-x") ?? chip.previousElementSibling?.querySelector(".dn-k-chip-x") ?? row.querySelector(".dn-k-mp-add");
      for (const o of row.querySelectorAll(".dn-k-mp-opt")) if (o.dataset.v === chip.dataset.v) o.removeAttribute("aria-disabled");
      chip.remove();
      void mpSave(row, before, next);
    }
  };
  const onMpKey = (e) => {
    const row = e.target.closest?.(`${sel} [data-dn-row="multipicker"], ${sel} [data-dn-row="searchpicker"]`);
    const pop = row?.querySelector(".dn-k-mp-pop");
    if (!pop || pop.hidden || !pop.contains(e.target)) return;
    if (e.key === "Escape" && !e.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      mpOpen(row, false);
      row.querySelector(".dn-k-mp-add").focus();
      return;
    }
    if (e.key === "Enter" && !e.isComposing && e.target.matches(".dn-k-mp-q")) {
      e.preventDefault();
      const free = pop.querySelector(".dn-k-mp-free:not([hidden])");
      const same = free ? null : e.target.value.trim() && mpExact(row, e.target.value.trim().toLowerCase());
      if (free) void mpFree(row, free.dataset.v);
      else if (same && same.getAttribute("aria-disabled") !== "true") same.click();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const opts = [...pop.querySelectorAll(".dn-k-mp-opt")].filter((o) => !o.hidden && !o.closest(".dn-k-mp-g")?.hidden);
    if (!opts.length) return;
    e.preventDefault();
    const i = opts.indexOf(e.target);
    const n = e.key === "ArrowDown" ? (i < 0 ? 0 : Math.min(i + 1, opts.length - 1)) : i <= 0 ? -1 : i - 1;
    (n < 0 ? pop.querySelector(".dn-k-mp-q") : opts[n]).focus();
  };
  const segFold = (seg) => {
    const opts = [...seg.querySelectorAll(".dn-k-opt")];
    let sel2 = seg.nextElementSibling?.matches?.(".dn-k-seg-sel") ? seg.nextElementSibling : null;
    const box = seg.closest(".dn-k")?.clientWidth ?? 0;
    let fold = false;
    if (box && box < 480) {
      if (opts.length >= 5) fold = true;
      else {
        seg.classList.remove("dn-k-seg-folded");
        seg.classList.add("dn-k-seg-measure");
        fold = opts.some((o) => o.scrollWidth > 2 * o.clientWidth);
        seg.classList.remove("dn-k-seg-measure");
      }
    }
    if (fold && !sel2) {
      sel2 = document.createElement("select");
      sel2.className = "dn-k-seg-sel";
      const lab = seg.getAttribute("aria-labelledby");
      if (lab) sel2.setAttribute("aria-labelledby", lab);
      copyDescribed(seg, sel2);
      for (const o of opts) {
        const i = o.querySelector("input");
        const op = new Option(o.textContent.trim().replace(/\s+/g, " "), i.value, false, i.checked);
        op.disabled = i.disabled;
        sel2.append(op);
      }
      sel2.addEventListener("change", () => {
        const i = opts.map((o) => o.querySelector("input")).find((x) => x.value === sel2.value);
        if (!i) return;
        i.checked = true;
        i.dispatchEvent(new Event("change", { bubbles: true }));
      });
      seg.addEventListener("change", () => {
        const on = seg.querySelector("input:checked");
        if (on) sel2.value = on.value;
      });
      seg.after(sel2);
    }
    const active = document.activeElement;
    if (sel2) {
      const on = seg.querySelector("input:checked");
      if (on) sel2.value = on.value;
      sel2.hidden = !fold;
    }
    seg.classList.toggle("dn-k-seg-folded", fold);
    if (fold && sel2 && seg.contains(active)) sel2.focus();
    else if (!fold && sel2 && active === sel2) (seg.querySelector("input:checked") ?? seg.querySelector("input"))?.focus();
  };
  const segFit = (root) => {
    for (const seg of root?.querySelectorAll?.(".dn-k-seg") ?? []) segFold(seg);
  };
  let segRaf = 0;
  const onResize = () => {
    cancelAnimationFrame(segRaf);
    segRaf = requestAnimationFrame(() => segFit(document.querySelector(sel)));
  };
  window.addEventListener("resize", onResize);
  const segRo = typeof ResizeObserver === "function" ? new ResizeObserver(onResize) : null;
  const reqForms = (root) => {
    for (const f of root.querySelectorAll?.("form.dn-k-form") ?? []) {
      if (!f.querySelector("[required]")) continue;
      const ok = [...f.querySelectorAll("[required]")].every((i) => String(i.value).trim() !== "" && !i.validity?.patternMismatch);
      for (const b of f.querySelectorAll('button[type="submit"]:not([formnovalidate])')) {
        b.disabled = !ok;
        b.toggleAttribute("aria-disabled", !ok);
        if (!ok) b.setAttribute("aria-disabled", "true");
      }
    }
  };
  const onReqInput = (e) => {
    const t = e.target;
    const n = t.id && t.closest?.(sel) ? document.getElementById(`${t.id.replace(/-i$/, "")}-n`) : null;
    if (n?.dataset.dnMax) {
      const max = Number(n.dataset.dnMax);
      const len = [...t.value].length;
      const lang = n.dataset.lang || "en";
      const st = countState(len, max);
      n.querySelector(".dn-k-cn").textContent = countText(lang, len, max);
      n.classList.toggle("dn-k-near", st === "near");
      n.classList.toggle("dn-k-full", st === "full");
      const live = n.nextElementSibling?.matches("[data-dn-count-live]") ? n.nextElementSibling : null;
      const rank = { "": 0, near: 1, full: 2 };
      if (live && rank[st] > rank[n.dataset.st ?? ""]) live.textContent = kitT(lang, st === "full" ? "kit.form.countFull" : "kit.form.countNear", { n: len, max });
      else if (live && !st) live.textContent = "";
      n.dataset.st = st;
    }
    const f = e.target.form;
    if (f?.matches?.(`${sel} form.dn-k-form`)) reqForms(f.parentElement);
  };
  const onToggleEv = (e) => {
    const d = e.target;
    if (d?.matches?.(`${sel} .dn-k-tg-fold`)) d.querySelector(":scope > summary").setAttribute("aria-expanded", String(d.open));
  };
  document.addEventListener("input", onReqInput);
  document.addEventListener("change", onReqInput);
  document.addEventListener("toggle", onToggleEv, true);
  const onMpInput = (e) => {
    if (e.target.matches?.(`${sel} .dn-k-mp-q`)) mpFilter(e.target.closest(MP_ROW), e.target.value);
  };
  document.addEventListener("click", onMpClick);
  document.addEventListener("keydown", onMpKey, true);
  document.addEventListener("input", onMpInput);
  const onPaneShown = (e) => {
    if (e.target.closest?.(sel)) after(currentBody());
  };
  document.addEventListener("submit", onSubmit, true);
  document.addEventListener("click", onClick, true);
  document.addEventListener("dn:pane", onPaneShown);
  document.addEventListener("dn:open", onPaneShown);
  document.addEventListener("change", onChangeEv);
  document.addEventListener("click", onFootClick);
  document.addEventListener("input", onFootInput);
  return {
    ...nav,
    load,
    reqForms,
    destroy() {
      document.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("click", onMpClick);
      document.removeEventListener("keydown", onMpKey, true);
      document.removeEventListener("input", onMpInput);
      document.removeEventListener("input", onReqInput);
      window.removeEventListener("resize", onResize);
      segRo?.disconnect();
      document.removeEventListener("change", onReqInput);
      document.removeEventListener("toggle", onToggleEv, true);
      document.removeEventListener("dn:pane", onPaneShown);
      document.removeEventListener("dn:open", onPaneShown);
      document.removeEventListener("change", onChangeEv);
      document.removeEventListener("click", onFootClick);
      document.removeEventListener("input", onFootInput);
      document.removeEventListener("focusin", onCodeFocus);
      for (const id of [...lives.keys()]) stopLive(id);
      nav.destroy();
    },
  };
}

const spMark = (row, v) => {
  for (const x of row.querySelectorAll(".dn-k-mp-opt")) {
    if (x.dataset.v === v) x.setAttribute("aria-current", "true");
    else x.removeAttribute("aria-current");
  }
};

const MP_ROW = '[data-dn-row="multipicker"], [data-dn-row="searchpicker"]';

const KINDS = new Set(["toggle", "toggles", "multipicker", "text", "picker", "pickers", "form", "action", "list", "order", "swatch", "searchpicker", "note"]);

export function settingsShellProblems(shell, kinds) {
  const bad = [];
  const treeChecks = (tree) => {
    const hd = shell.querySelector(".dk-hd, .dn-hd");
    if (shell.querySelector(".dn-ctx")) bad.push("nav: a level switcher besides the side list");
    if (hd && hd.querySelector("select, input, [role=tablist], [role=combobox], .dn-seg, nav")) bad.push("nav: a control in the header");
    if (/·/.test(hd?.querySelector("h2")?.textContent ?? "")) bad.push("nav: the level is in the header title");
    const heads = [...tree.querySelectorAll(":scope > .dn-lv")].map((l) => l.dataset.lv);
    if (!heads.length) bad.push("nav: no levels in the side list");
    if (heads.includes("projects") && heads.at(-1) !== "projects") bad.push("nav: Projects is not last in the side list");
    const cur = [...tree.querySelectorAll('[aria-current="true"], [aria-current="page"]')];
    if (cur.length !== 1) bad.push(`nav: ${cur.length} sections marked current, not 1`);
    else if (cur[0].dataset.pane !== shell.dataset.dnCurrent) bad.push(`nav: the marked section "${cur[0].dataset.pane}" is not the pane shown "${shell.dataset.dnCurrent}"`);
    const pane = shell.querySelector(`.dn-pane[data-pane="${CSS.escape(shell.dataset.dnCurrent ?? "")}"]`);
    const crumb = pane?.querySelector(".dn-pane-head .dn-crumb");
    if (!crumb?.querySelector(".dn-crumb-s")?.textContent.trim() || !crumb.querySelector(".dn-pane-title")) bad.push("nav: the pane has no breadcrumb {level or project} › {section}");
    const pjs = tree.querySelector(".dn-pjs");
    const az = tree.querySelector('.dn-sort button[data-sort="az"]');
    if (pjs && (!az || az.getAttribute("aria-pressed") === "true")) {
      const names = [...pjs.querySelectorAll(":scope > .dn-pj")].map((p) => p.querySelector(".dn-tl").textContent);
      const coll = new Intl.Collator(document.documentElement.lang || "en", { sensitivity: "base", numeric: true });
      if (names.some((n, i) => i && coll.compare(names[i - 1], n) > 0)) bad.push("nav: projects are not A–Z");
    }
    const open = cur[0]?.closest(".dn-pj, .dn-lv");
    if (open && (open.matches(".dn-pj:not(.dn-open)") || open.closest(".dn-lv.dn-shut"))) bad.push("nav: the current section is inside a closed level or project");
  };
  if (!shell.matches("dialog.dn, .dn.dn-page")) bad.push("the shell root is not the kit's dialog-nav");
  if (shell.matches("dialog") && !shell.querySelector(".dk-x")) bad.push("no kit ✕ in the header");
  if (shell.querySelectorAll(".dn-side").length !== 1) bad.push("not exactly one kit side column");
  if (!shell.querySelector(".dn-side > .dn-search .dn-q")) bad.push("no kit search box");
  const tree = shell.querySelector(".dn-side > .dn-tree");
  if (!tree && !shell.querySelector(".dn-side > .dn-list")) bad.push("no kit pane list");
  if (tree) treeChecks(tree);
  for (const a of shell.querySelectorAll(".dn-list > :not(.dn-row):not(.dn-cap):not(.dn-empty)")) bad.push(`a product item in the pane list: <${a.tagName.toLowerCase()} class="${a.className}">`);
  for (const n of shell.querySelectorAll(".dn-side > *:not(.dn-search):not(.dn-ctx):not(.dn-list):not(.dn-tree):not(.dn-foot):not([data-dn-none])"))
    bad.push(`a product part in the side column: <${n.tagName.toLowerCase()} class="${n.className}">`);
  for (const n of shell.querySelectorAll("nav, header"))
    if (!n.closest(".dn-list, .dn-tree, .dn-ctx, [data-dn-body], .dk-hd") && !n.matches(".dn-list, .dn-tree, .dn-ctx-list, .dn-k-pager, .dk-hd"))
      bad.push(`a product <${n.tagName.toLowerCase()}> outside a body pane`);
  const bodyPanes = [];
  for (const b of shell.querySelectorAll(".dn-pane-body")) {
    if (b.hasAttribute("data-dn-load") || b.hasAttribute("data-dn-lazy")) continue;
    const rowsOf = (n) => (n.matches(".dn-k-morebox, [data-react-row]") ? [...n.children].flatMap(rowsOf) : [n]);
    for (const c of [...b.children].flatMap(rowsOf)) {
      if (c.matches(".dn-k-morebtn, .dn-k-gh")) continue;
      if (c.matches("[data-dn-body]")) {
        bodyPanes.push(c.getAttribute("data-dn-body"));
        continue;
      }
      if (c.matches(".dn-notice, [data-react-pane]")) continue;
      if (!c.matches("[data-dn-row]") || !kinds.includes(c.getAttribute("data-dn-row")))
        bad.push(`pane "${b.closest(".dn-pane")?.dataset.pane}": a row that is not a kit row kind: <${c.tagName.toLowerCase()} class="${c.className}">`);
    }
  }
  for (const f of shell.querySelectorAll('.dn-pane-body form[data-dn-row="form"], .dn-pane-body :is([data-dn-row="text"], [data-dn-row="picker"], [data-dn-row="toggle"]) > form'))
    if (!f.querySelector(':scope > .dn-k-state[role="status"][aria-live="polite"], :scope.den-setrow .den-setrow-state[role="status"]'))
      bad.push(`pane "${f.closest(".dn-pane")?.dataset.pane}": ${f.matches("[data-dn-row]") ? "form" : "posting"} row "${f.closest("[data-entry]")?.dataset.entry}" has no kit save line`);
  for (const row of shell.querySelectorAll('.dn-pane-body [data-dn-row="text"]'))
    if (row.querySelector("input[readonly], textarea[readonly]") && row.querySelector("button:not([data-den-copy])"))
      bad.push(`pane "${row.closest(".dn-pane")?.dataset.pane}": read-only row "${row.dataset.entry}" shows a Save`);
  const previews = [...shell.querySelectorAll("[data-dn-preview]")].map((n) => n.getAttribute("data-dn-preview"));
  return { bad, bodyPanes, previews };
}

export const SHELL_KINDS = [...KINDS];

export function assertSettingsShell(root) {
  const shell = root?.matches?.("[data-dn-shell]") ? root : root?.querySelector?.("[data-dn-shell]");
  if (!shell) throw new Error("assertSettingsShell: no kit shell ([data-dn-shell]) found");
  const { bad, bodyPanes, previews } = settingsShellProblems(shell, SHELL_KINDS);
  if (bad.length) throw new Error(`assertSettingsShell:\n- ${bad.join("\n- ")}`);
  return { bodyPanes, previews };
}
