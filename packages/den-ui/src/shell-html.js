import { esc, kitT, safeId } from "./strings.js";
import { icon } from "./icons.js";

export { icon } from "./icons.js";
export { esc } from "./strings.js";

function attrs(o) {
  let s = "";
  if (!o) return s;
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (v == null || v === false) continue;
    s += v === true ? ` ${k}` : ` ${k}="${esc(v)}"`;
  }
  return s;
}

export const NAV_KINDS = ["project", "den", "service", "hub"];

export function navKind(kind, lang) {
  if (kind == null) return null;
  if (typeof kind === "string") {
    const id = kind.trim().toLowerCase();
    return NAV_KINDS.includes(id)
      ? { id, word: kitT(lang, "kit.kind." + id) }
      : null;
  }
  if (typeof kind === "object" && kind.artifact != null) {
    const word = String(kind.artifact).trim();
    return word ? { id: "artifact", word } : null;
  }
  return null;
}

export const HOST_TEXT_ATTRS = [
  "title",
  "aria-label",
  "aria-labelledby",
  "aria-description",
];

export const BADGE_WHATS = ["open", "waiting", "down", "running"];

export const NAV_OFFS = [
  "connect",
  "reconnect",
  "forbidden",
  "unreachable",
  "config",
];

export function navOff(off) {
  const id = typeof off === "string" ? off.trim().toLowerCase() : "";
  return NAV_OFFS.includes(id) ? id : null;
}

function badgeWords(b, lang) {
  if (!b || b.n == null || b.n === "") return "";
  const n = typeof b.n === "number" ? b.n : String(b.n);
  if (BADGE_WHATS.includes(b.what))
    return kitT(lang, "kit.badge." + b.what, { n });
  if (typeof n !== "number") return n;
  try {
    return new Intl.NumberFormat(lang || undefined).format(n);
  } catch {
    return String(n);
  }
}

function leadIcon(ic) {
  if (ic && typeof ic === "object") {
    const ch = Array.from(String(ic.initial ?? "").trim())[0] || "";
    return (
      '<span class="den-ini" aria-hidden="true">' +
      esc(ch.toLocaleUpperCase()) +
      "</span>"
    );
  }
  return icon(ic);
}

export function navItemHtml(n, navRole, lang) {
  const role =
    typeof navRole === "string" ? ' data-nav-role="' + esc(navRole) + '"' : "";
  const b = n.badge || null;
  const kind = navKind(n.kind, lang);
  const off = navOff(n.off);
  const extra = b
    ? '<span class="den-bdg' +
      (b.bad ? " bad" : b.warn ? (b.soft ? " warn soft" : " warn") : "") +
      (b.ok && !b.bad && !b.warn ? " ok" : "") +
      '" data-badge="' +
      (b.bad ? "bad" : b.warn ? "warn" : "") +
      '" aria-hidden="true">' +
      esc(b.n) +
      "</span>"
    : "";
  const tag = kind
    ? '<span class="den-k den-ni-kind" data-nav-role="kind" aria-hidden="true">' +
      esc(kind.word) +
      "</span>"
    : "";
  const more = { ...(n.attrs || {}) };
  const hostText = HOST_TEXT_ATTRS.filter((k) => more[k] != null);
  if (b && b.label != null) hostText.push("badge.label");
  const same =
    kind &&
    String(n.label).trim().toLocaleLowerCase() ===
      kind.word.trim().toLocaleLowerCase();
  const named = kind && !same ? n.label + " · " + kind.word : n.label;
  const counted = badgeWords(b, lang);
  const why = off ? kitT(lang, "kit.off." + off) : "";
  const tip = why ? named + ", " + why : named;
  if (kind || off) {
    for (const k of HOST_TEXT_ATTRS) delete more[k];
    more["aria-label"] = [named, counted, why].filter(Boolean).join(", ");
    if (kind) more["data-nav-kind"] = kind.id;
    if (off) more["data-nav-off"] = off;
  } else if (more["aria-label"] == null && (counted || (b && b.label)))
    more["aria-label"] = named + ", " + (counted || b.label);
  if (n.pin != null) more["aria-keyshortcuts"] = "Delete";
  if (hostText.length) more["data-nav-host-text"] = hostText.join(",");
  const link =
    '<a class="den-ni' +
    (n.cls ? " " + esc(n.cls) : "") +
    (off ? " den-off" : "") +
    '" href="' +
    esc(n.href) +
    '" data-nav="' +
    esc(n.id) +
    '"' +
    (n.pin != null ? "" : role) +
    (n.current ? ' aria-current="page"' : "") +
    attrs(more) +
    ' title="' +
    esc(kind || off ? tip : n.tip || n.label) +
    '">' +
    (n.lead || leadIcon(n.icon)) +
    '<span class="den-lbl' +
    (n.mono ? " den-mono" : "") +
    '">' +
    esc(n.label) +
    "</span>" +
    extra +
    tag +
    "</a>";
  return n.pin != null
    ? '<div class="den-pin-row"' +
        role +
        ">" +
        link +
        (n.after || "") +
        "</div>"
    : link;
}

export function railGroupHtml(g, body, lang, folded) {
  const id = esc(g.id);
  const from = g.from;
  return (
    '<div class="den-rail-group" data-nav-role="rail-group" role="group" aria-labelledby="den-gh-' +
    id +
    '"' +
    (from ? ' aria-describedby="den-gd-' + id + '"' : "") +
    (folded ? " data-folded" : "") +
    '><div class="den-gh" data-nav-role="group"><span id="den-gh-' +
    id +
    '">' +
    esc(g.label) +
    "</span>" +
    (from
      ? '<span class="den-tagx" aria-hidden="true" title="' +
        esc(kitT(lang, "kit.from", { d: from })) +
        '">' +
        esc(from) +
        "</span>"
      : "") +
    "</div>" +
    (from
      ? '<span class="den-sr" id="den-gd-' +
        id +
        '">' +
        esc(kitT(lang, "kit.from", { d: from })) +
        "</span>"
      : "") +
    '<div class="den-gb" id="den-gb-' +
    id +
    '">' +
    body +
    "</div></div>"
  );
}

function collapseHtml(collapsed, lang) {
  const word = kitT(lang, collapsed ? "kit.expand" : "kit.collapse");
  return (
    '<button class="den-ni den-collapse-btn" type="button" data-act="collapse" aria-expanded="' +
    (collapsed ? "false" : "true") +
    '" title="' +
    esc(word) +
    '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="' +
    (collapsed ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6") +
    '"/></svg><span class="den-lbl">' +
    esc(word) +
    "</span></button>"
  );
}

export function railHtml({
  nav = [],
  groups = [],
  foot = [],
  settings,
  account,
  lang,
  collapsed,
  folded = [],
} = {}) {
  let html = "";
  const fold = new Set(Array.isArray(folded) ? folded : []);
  for (const g of groups) {
    const items = nav.filter((n) => n.group === g.id);
    if (!items.length) continue;
    html += railGroupHtml(
      g,
      items.map((n) => navItemHtml(n, "page", lang)).join(""),
      lang,
      fold.has(g.id) && !items.some((n) => n.current),
    );
  }
  html += '<div class="den-rail-grow"></div>';
  html += '<div class="den-rail-foot">';
  html += foot
    .map((n) => (typeof n === "string" ? n : navItemHtml(n, undefined, lang)))
    .join("");
  html += settingsHtml(settings, lang);
  html += accountHtml(account);
  html += collapseHtml(!!collapsed, lang);
  html += "</div>";
  return html;
}

export function versionChipHtml({ version, lang } = {}) {
  return (
    '<button class="den-ib v-pill" id="version-pill" title="' +
    esc(kitT(lang, "kit.version.title")) +
    '"><span class="v-txt"' +
    (version
      ? ' title="v' + esc(String(version).replace(/^v/, "")) + '"'
      : "") +
    ">" +
    esc(version ? "v" + String(version).replace(/^v/, "") : "v…") +
    '</span><span class="v-pip" id="v-pip"></span></button>'
  );
}

export function reportButtonHtml({ inFoot, inTop, lang, label, prefill } = {}) {
  return (
    '<button type="button" class="den-rb' +
    (inFoot ? " den-rb-in" : "") +
    (inTop ? " den-rb-top" : "") +
    '" data-den-report' +
    (prefill
      ? ' data-den-report-prefill="' + esc(JSON.stringify(prefill)) + '"'
      : "") +
    (label != null ? ' aria-label="' + esc(label) + '"' : "") +
    ' aria-keyshortcuts="Meta+Shift+F Control+Shift+F" title="' +
    esc(kitT(lang, "kit.report.tip")) +
    '">' +
    icon("report") +
    "<span>" +
    esc(label != null ? label : kitT(lang, "kit.report.word")) +
    '</span><kbd aria-hidden="true">⌘⇧F</kbd></button>'
  );
}

export function reportPrefillOf(el) {
  const raw =
    el && el.getAttribute && el.getAttribute("data-den-report-prefill");
  if (!raw) return undefined;
  try {
    const p = JSON.parse(raw);
    return p && typeof p === "object" ? p : undefined;
  } catch {
    return undefined;
  }
}

export function markHtml(mark) {
  if (mark && mark.src != null)
    return (
      '<span class="den-mark den-mark-svg" id="den-mark" aria-hidden="true" title="' +
      esc(mark.label ?? "") +
      '"><img src="' +
      esc(mark.src) +
      '" alt="" width="18" height="18"></span>'
    );
  if (!mark || (mark.text == null && mark.svg == null))
    return '<span class="den-mark" id="den-mark" aria-hidden="true"></span>';
  return (
    '<span class="den-mark" id="den-mark" role="img" aria-label="' +
    esc(mark.label ?? "") +
    '">' +
    (mark.svg != null ? String(mark.svg) : esc(mark.text)) +
    "</span>"
  );
}

const SEARCH_AT = '<button type="button" class="den-search"';

export function topBarHtml({
  product = {},
  lang,
  slots = {},
  report = true,
  rail = true,
} = {}) {
  const name = product.name ?? "";
  const start = slots.start || "";
  const at = start.indexOf(SEARCH_AT);
  const before = at < 0 ? start : start.slice(0, at);
  const search = at < 0 ? "" : start.slice(at);
  return (
    (rail === false
      ? '<header class="den-top" data-nav-shape="no-rail">'
      : '<header class="den-top">') +
    '<div class="den-left">' +
    (rail === false
      ? ""
      : '<button class="den-ib den-menu-btn" id="den-menu-btn" aria-label="' +
        esc(kitT(lang, "kit.menu")) +
        '" aria-expanded="false" aria-controls="den-rail">☰</button>') +
    '<a class="den-brand" href="' +
    esc(product.href || "/") +
    '" title="' +
    esc(product.title || name) +
    '">' +
    markHtml(product.mark) +
    '<span class="den-title" data-nav-role="brand-title">' +
    esc(name) +
    "</span></a>" +
    before +
    "</div>" +
    search +
    '<div class="den-chips">' +
    '<div class="den-end">' +
    (slots.end || "") +
    "</div>" +
    (report === false ? "" : reportButtonHtml({ inTop: true, lang })) +
    (slots.bell || "") +
    versionChipHtml({ version: product.version, lang }) +
    (slots.account || "") +
    "</div>" +
    "</header>"
  );
}

export function shellHtml(o = {}) {
  const lang = o.lang;
  return (
    '<a class="den-skip" href="#den-content">' +
    esc(kitT(lang, "kit.skip")) +
    "</a>" +
    topBarHtml(o) +
    (o.rail === false ? "" : railBoxHtml(o))
  );
}

function railBoxHtml(o) {
  const lang = o.lang;
  return (
    '<div class="den-rail-box" id="den-rail-box">' +
    '<nav class="den-rail" id="den-rail" aria-label="' +
    esc(kitT(lang, "kit.pages")) +
    '">' +
    railHtml(o) +
    "</nav></div>"
  );
}


const crumbId = (c) => c.id || "den-scope-" + (c.key || "x");

export function menuHasFilter(filter, n) {
  if (filter === false) return false;
  if (filter === true) return true;
  return n > (typeof filter === "number" ? filter : 6);
}

export function menuFilterParts(menuId, label, lang) {
  return [
    '<input type="search" class="den-mfilter" id="' +
      esc(menuId) +
      '-filter" aria-controls="' +
      esc(menuId) +
      '-list" aria-label="' +
      esc(kitT(lang, "kit.menu.filter", { label: label ?? "" })) +
      '" placeholder="' +
      esc(kitT(lang, "kit.menu.filter.ph")) +
      '" autocomplete="off" spellcheck="false">',
    '<p class="den-mnote den-mnone" role="status" hidden>' +
      esc(kitT(lang, "kit.menu.none")) +
      "</p>",
  ];
}

function crumbMenuHtml(c, lang) {
  const m = c.menu;
  if (!m || m === true) return "";
  const menuId = crumbId(c) + "-menu";
  const filter =
    Array.isArray(m) && menuHasFilter(c.filter, m.length)
      ? menuFilterParts(menuId, c.label, lang)
      : ["", ""];
  const body = Array.isArray(m)
    ? m
        .map(
          (l) =>
            '<a class="den-mi" role="menuitem" href="' +
            esc(l.href) +
            '"' +
            (l.current ? ' aria-current="true"' : "") +
            '><span class="den-mi-l">' +
            esc(l.label) +
            "</span></a>",
        )
        .join("")
    : String(m);
  if (filter[0])
    return (
      '<div class="den-pop den-scope-menu" id="' +
      esc(menuId) +
      '" hidden>' +
      filter[0] +
      '<div class="den-mlist" role="menu" id="' +
      esc(menuId) +
      '-list" aria-label="' +
      esc(c.label) +
      '">' +
      body +
      "</div>" +
      filter[1] +
      "</div>"
    );
  return (
    '<div class="den-pop den-scope-menu" id="' +
    esc(menuId) +
    '" role="menu" aria-label="' +
    esc(c.label) +
    '" hidden>' +
    body +
    "</div>"
  );
}

export function scopeCrumbHtml(c, lang) {
  if (!c) return "";
  const id = crumbId(c);
  const title = c.title != null ? ' title="' + esc(c.title) + '"' : "";
  const hidden = c.hidden ? " hidden" : "";
  const more = (c.cls ? " " + esc(c.cls) : "") + (c.optional ? " den-opt" : "");
  const key = '<span class="den-k">' + esc(c.label) + "</span> ";
  if (!c.menu)
    return (
      '<span id="' +
      esc(id) +
      '" class="den-ib' +
      more +
      '" data-nav-role="crumb"' +
      hidden +
      title +
      ">" +
      key +
      '<span class="' +
      esc(c.valueCls || "den-vn") +
      '">' +
      esc(c.value ?? "") +
      "</span></span>"
    );
  const own = c.menu !== true;
  return (
    '<button type="button" id="' +
    esc(id) +
    '" class="den-ib den-scope-btn' +
    more +
    '" data-scope="' +
    esc(c.key || "") +
    '" data-nav-role="crumb" aria-haspopup="menu" aria-expanded="false"' +
    (own ? ' aria-controls="' + esc(id) + '-menu"' : "") +
    hidden +
    title +
    ">" +
    key +
    '<span class="den-v"><span class="den-vn' +
    (c.valueCls ? " " + esc(c.valueCls) : "") +
    '">' +
    esc(c.value ?? "") +
    '</span> <span aria-hidden="true">▾</span></span></button>' +
    crumbMenuHtml(c, lang)
  );
}

export function scopeHtml({ crumbs, label, lang, after } = {}) {
  const list = (crumbs || []).filter(Boolean);
  if (!list.length) return "";
  let html =
    '<div class="den-scope" role="group" aria-label="' +
    esc(label ?? kitT(lang, "kit.scope")) +
    '"><span class="den-sep" aria-hidden="true">/</span>';
  list.forEach((c, i) => {
    const last = i === list.length - 1;
    html += scopeCrumbHtml(
      last ? { ...c, cls: (c.cls ? c.cls + " " : "") + "den-last" } : c,
      lang,
    );
    if (i < list.length - 1)
      html +=
        '<span class="den-sep den-' +
        esc(c.key || "x") +
        '-sep" data-nav-role="crumb-sep" aria-hidden="true"' +
        (c.hidden ? " hidden" : "") +
        ">/</span>";
  });
  return html + (after || "") + "</div>";
}

function hostPlaceholder(placeholder, lang) {
  let w = placeholder;
  if (w && typeof w === "object") {
    const l = String(lang || "en");
    w = w[l] ?? w[l.split("-")[0]];
  }
  return typeof w === "string" && w.trim() ? w : null;
}

export function searchHtml({ id, shortcut, lang, placeholder } = {}) {
  const keys = shortcut !== false;
  const host = hostPlaceholder(placeholder, lang);
  const name = host
    ? host.trim().replace(/\s*(…|\.\.\.)$/u, "") || host.trim()
    : kitT(lang, "kit.search.label");
  return (
    '<button type="button" class="den-search" id="' +
    esc(id || "den-search") +
    '" aria-haspopup="dialog" data-nav-kit="search"' +
    (keys ? ' aria-keyshortcuts="Meta+K Control+K"' : "") +
    ' aria-label="' +
    esc(name) +
    '"><span class="den-search-ph">' +
    esc(host ?? kitT(lang, "kit.search.ph")) +
    "</span>" +
    (keys ? '<kbd aria-hidden="true">⌘K</kbd>' : "") +
    '<span class="den-search-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg></span></button>'
  );
}

export function bellCount(n) {
  const c = Number(n) || 0;
  return c <= 0 ? "" : c > 99 ? "99+" : String(c);
}

export function bellButtonHtml({ count, label, id, lang } = {}) {
  const n = Number(count) || 0;
  const word = label ?? kitT(lang, "kit.bell");
  const name = n > 0 ? kitT(lang, "kit.bell.n", { n }) : word;
  return (
    '<button type="button" class="den-ib den-bell" id="' +
    esc(id || "den-bell") +
    '" aria-haspopup="dialog" aria-expanded="false" aria-label="' +
    esc(name) +
    '" title="' +
    esc(word) +
    '"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>' +
    '<span class="den-bell-n"' +
    (n > 0 ? "" : " hidden") +
    ">" +
    esc(bellCount(n)) +
    "</span></button>"
  );
}

function bellRowHtml(it) {
  const text = esc(it.text ?? "");
  return (
    '<div class="den-bell-row' +
    (it.read ? " read" : "") +
    '"' +
    (it.id != null ? ' data-id="' + esc(it.id) + '"' : "") +
    ">" +
    (it.href != null
      ? '<a href="' + esc(it.href) + '">' + text + "</a>"
      : '<span class="den-bell-t">' + text + "</span>") +
    (it.time
      ? "<time" +
        (it.datetime ? ' datetime="' + esc(it.datetime) + '"' : "") +
        ">" +
        esc(it.time) +
        "</time>"
      : "") +
    "</div>"
  );
}

export function bellPanelHtml({
  title,
  titleId,
  actions,
  lead,
  items,
  body,
  sections,
  empty,
  after,
  foot,
  lang,
} = {}) {
  const list = Array.isArray(items) ? items : [];
  const e = empty || {};
  const rows = sections
    ? bellSectionsHtml(sections, lang)
    : body != null && body !== ""
      ? body
      : list.length
        ? list.map(bellRowHtml).join("")
        : '<div class="den-bell-empty"><p>' +
          esc(e.text ?? kitT(lang, "kit.bell.empty")) +
          "</p>" +
          (e.more || "") +
          "</div>";
  return (
    '<div class="den-bell-hd"><h2 id="' +
    esc(titleId || "den-bell-h") +
    '">' +
    esc(title ?? kitT(lang, "kit.bell")) +
    "</h2>" +
    (actions || "") +
    "</div>" +
    (lead || "") +
    rows +
    (after || "") +
    (foot || "")
  );
}

function bellSectionHtml(id, word, rows) {
  return (
    '<section class="den-bell-sec" data-sec="' +
    id +
    '" aria-labelledby="den-bell-' +
    id +
    '"><h3 class="den-bell-sech" id="den-bell-' +
    id +
    '">' +
    esc(word) +
    "</h3>" +
    rows +
    "</section>"
  );
}

function bellSectionsHtml(s, lang) {
  const needs = s.needs || "";
  return (
    bellSectionHtml(
      "needs",
      kitT(lang, "kit.bell.needs"),
      needs ||
        '<p class="den-bell-none">' +
          esc(kitT(lang, "kit.bell.needsNone")) +
          "</p>",
    ) +
    (s.done
      ? bellSectionHtml("done", kitT(lang, "kit.bell.done"), s.done)
      : "") +
    (s.earlier
      ? bellSectionHtml("earlier", kitT(lang, "kit.bell.earlier"), s.earlier)
      : "")
  );
}

export function sameAsLogin(name, login) {
  const norm = (v) =>
    String(v ?? "")
      .trim()
      .replace(/^@/, "")
      .toLowerCase();
  return !!norm(login) && norm(name) === norm(login);
}

export function accountWho(a, { menu = false } = {}) {
  if (!a) return null;
  const legacy = a.label != null || a.detail != null;
  const name =
    a.name != null && !a.label && a.login && sameAsLogin(a.name, a.login)
      ? ""
      : (a.name ?? a.label ?? "");
  const login = a.login
    ? String(a.login).startsWith("@")
      ? String(a.login)
      : "@" + a.login
    : (a.detail ?? "");
  const role = menu ? a.role || "" : "";
  let first = name || login;
  const local = !first && !!a.local;
  if (local) first = kitT(a.lang, "kit.account.local");
  if (!first) return null;
  const second = name ? login : "";
  const shape = [
    name ? "name" : "",
    a.login || a.detail ? "login" : "",
    local ? "local" : "",
  ]
    .filter(Boolean)
    .join(",");
  const lines = [first, second].filter(Boolean);
  return {
    lines,
    role,
    shape,
    legacy,
    full: lines.join(" · "),
  };
}

function whoLinesHtml(who) {
  return (
    '<span class="den-acct-n">' +
    esc(who.lines[0]) +
    "</span>" +
    (who.lines[1]
      ? '<span class="den-acct-l">' + esc(who.lines[1]) + "</span>"
      : "") +
    (who.role ? '<span class="den-acct-r">' + esc(who.role) + "</span>" : "")
  );
}

export function accountHtml(a) {
  const who = accountWho(a);
  if (!who) return "";
  const full = who.full;
  const more = { ...(a.attrs || {}) };
  if (a.id) more.id = a.id;
  more["data-nav-shape"] = who.shape;
  if (who.legacy) more["data-nav-legacy"] = "account";
  const words =
    '<span class="den-lbl den-acct" data-nav-role="account-name">' +
    whoLinesHtml(who) +
    "</span>";
  if (a.href == null && a.menu && !a.id) more.id = "den-account";
  const open =
    a.href != null
      ? '<a class="den-ni" data-den-account href="' + esc(a.href) + '"'
      : a.menu
        ? '<button type="button" class="den-ni" data-den-account aria-haspopup="menu" aria-expanded="false"'
        : '<button type="button" class="den-ni" data-den-account data-act="account"';
  return (
    open +
    ' data-nav="' +
    esc(a.navId || "account") +
    '"' +
    (a.current ? ' aria-current="page"' : "") +
    attrs(more) +
    ' title="' +
    esc(full) +
    '">' +
    icon(a.icon || "person") +
    words +
    (a.href != null ? "</a>" : "</button>")
  );
}

export function settingsHtml(o, lang) {
  if (!o || !o.href) return "";
  return navItemHtml({
    id: o.id || "settings",
    href: o.href,
    label: o.label ?? kitT(lang, "kit.settings"),
    icon: "settings",
    current: !!o.current,
  });
}

export function appearanceButtonHtml({ id, label, title, lang } = {}) {
  return (
    '<button id="' +
    esc(id || "appearance-btn") +
    '" type="button" class="den-ib appearance-btn" title="' +
    esc(title ?? kitT(lang, "kit.appearance.title")) +
    '" aria-label="' +
    esc(label ?? kitT(lang, "kit.appearance")) +
    '" aria-haspopup="menu" aria-expanded="false"><span aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span></button>'
  );
}

export function menuRowHtml(r) {
  const radio = r.checked != null;
  const link = r.href != null && !r.disabled;
  const tag = link ? "a" : "button";
  return (
    "<" +
    tag +
    ' class="den-mi' +
    (r.cls ? " " + esc(r.cls) : "") +
    '" tabindex="-1" role="' +
    (radio ? "menuitemradio" : "menuitem") +
    '"' +
    (radio ? ' aria-checked="' + (r.checked ? "true" : "false") + '"' : "") +
    (link ? ' href="' + esc(r.href) + '"' : ' type="button"') +
    (r.kind ? ' data-kind="' + esc(r.kind) + '"' : "") +
    (r.value != null ? ' data-value="' + esc(r.value) + '"' : "") +
    (r.id ? ' id="' + esc(r.id) + '"' : "") +
    (r.disabled ? ' aria-disabled="true"' : "") +
    (r.describedBy ? ' aria-describedby="' + esc(r.describedBy) + '"' : "") +
    '><span class="den-mi-l">' +
    esc(r.label) +
    "</span></" +
    tag +
    ">"
  );
}

const words = (w, lang) =>
  w == null
    ? ""
    : typeof w === "object"
      ? w.key
        ? kitT(lang, w.key, w.vars)
        : ""
      : String(w);

export function pageMenuButtonHtml({ id, size, lang } = {}) {
  return (
    '<button type="button" class="den-btn' +
    (size === "sm" ? " sm" : "") +
    ' den-pmenu-btn" id="' +
    esc(safeId(id || "den-pmenu")) +
    '" aria-haspopup="menu" aria-expanded="false">' +
    esc(kitT(lang, "kit.pmenu.more")) +
    ' <span aria-hidden="true">▾</span></button>'
  );
}

export function pageMenuHtml({ id, items, lang } = {}) {
  const base = safeId(id || "den-pmenu");
  return (items || [])
    .map((it) => {
      if (!it) return "";
      if (it.hr) return '<div class="den-hr" role="separator"></div>';
      const label = words(it.label, lang);
      if (it.id == null || it.id === "" || !label) return "";
      const rowId = base + "-" + safeId(it.id);
      const note = it.disabled ? words(it.note, lang) : "";
      const noteId = rowId + "-note";
      return (
        menuRowHtml({
          label,
          href: it.href,
          kind: "page",
          value: it.id,
          id: rowId,
          cls: "den-pmi",
          disabled: !!it.disabled,
          describedBy: note ? noteId : null,
        }) +
        (!note
          ? ""
          : it.noteHref != null
            ? menuRowHtml({
                label: note,
                href: it.noteHref,
                kind: "note",
                value: it.id,
                id: noteId,
                cls: "den-mwhy",
              })
            : '<p class="den-mnote den-mwhy" id="' +
              esc(noteId) +
              '">' +
              esc(note) +
              "</p>")
      );
    })
    .join("");
}

export function appearanceMenuHtml({
  mode,
  modes,
  themes,
  notice,
  languages,
  items,
  lang,
} = {}) {
  const head = (w) =>
    '<div class="den-ml" aria-hidden="true">' + esc(w) + "</div>";
  const hr = '<div class="den-hr" role="separator"></div>';
  const ms = modes || [
    { value: "system", label: kitT(lang, "kit.mode.system") },
    { value: "dark", label: kitT(lang, "kit.mode.dark") },
    { value: "light", label: kitT(lang, "kit.mode.light") },
  ];
  const parts = [];
  parts.push(
    head(kitT(lang, "kit.appearance")) +
      ms
        .map((m) =>
          menuRowHtml({
            label: m.label,
            checked: m.value === mode,
            kind: "mode",
            value: m.value,
          }),
        )
        .join(""),
  );
  if ((themes && themes.length) || notice)
    parts.push(
      head(kitT(lang, "kit.theme")) +
        (themes || [])
          .map((t) =>
            menuRowHtml({
              label: t.label,
              checked: !!t.selected,
              kind: "theme",
              value: t.value ?? "",
            }),
          )
          .join("") +
        (notice
          ? '<p class="den-mnote" role="status">' + esc(notice) + "</p>"
          : ""),
    );
  if (languages && languages.length)
    parts.push(
      head(kitT(lang, "kit.language")) +
        languages
          .map((l) =>
            menuRowHtml({
              label: l.name,
              checked: !!l.current,
              kind: "language",
              value: l.id,
            }),
          )
          .join(""),
    );
  if (items && items.length)
    parts.push(
      items
        .map((it) =>
          menuRowHtml({
            label: it.label,
            href: it.href,
            kind: "item",
            value: it.id,
          }),
        )
        .join(""),
    );
  return parts.join(hr);
}

export function accountMenuHtml({ name, login, role, detail, items } = {}) {
  const parts = [];
  const w = accountWho(
    detail != null ? { label: name, detail } : { name, login, role },
    { menu: true },
  );
  if (w)
    parts.push(
      '<div class="den-ml den-acct" data-nav-shape="' +
        esc(w.shape) +
        '"' +
        (w.legacy ? ' data-nav-legacy="account"' : "") +
        ">" +
        whoLinesHtml(w) +
        "</div>",
    );
  const rows = (items || [])
    .map((it) => {
      if (!it || !it.label) return "";
      const a = it.action;
      if (a && a.url)
        return (
          '<form class="den-mform" method="' +
          esc(a.method || "post") +
          '" action="' +
          esc(a.url) +
          '">' +
          (a.csrf != null
            ? '<input type="hidden" name="' +
              esc(a.field || "csrf") +
              '" value="' +
              esc(a.csrf) +
              '">'
            : "") +
          '<button type="submit" class="den-mi" tabindex="-1" role="menuitem"><span class="den-mi-l">' +
          esc(it.label) +
          "</span></button></form>"
        );
      return menuRowHtml({
        label: it.label,
        href: it.href,
        kind: "item",
        value: it.id,
      });
    })
    .join("");
  if (rows) parts.push(rows);
  return parts.join('<div class="den-hr" role="separator"></div>');
}

export function waitingHtml({ label, action, title, name, id } = {}) {
  return (
    '<button id="' +
    esc(id || "stale-pill") +
    '" class="stale-pill"' +
    (title != null ? ' title="' + esc(title) + '"' : "") +
    (name != null ? ' aria-label="' + esc(name) + '"' : "") +
    '><span aria-hidden="true">⚠</span><span class="stale-lbl"> ' +
    esc(label ?? "") +
    (action != null ? " · <b>" + esc(action) + "</b>" : "") +
    "</span></button>"
  );
}
