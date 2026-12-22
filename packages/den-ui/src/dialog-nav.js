import { askChoice, askConfirm, dialogHtml, dialogWord, mountDialog } from "./dialog.js";
import { esc, kitT } from "./strings.js";
import { buttonHtml } from "./button.js";

const WORD_KEYS = ["search", "list", "back", "none", "discard", "discardYes", "discardNo", "saveAsk", "save"];

function wordsOf(lang, given) {
  const w = { close: dialogWord("close", lang) };
  for (const k of WORD_KEYS) w[k] = kitT(lang, `kit.dn.${k}`);
  for (const [k, v] of Object.entries(given || {})) if (v != null) w[k] = v;
  return w;
}

const attrs = (o) =>
  Object.entries(o)
    .map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${esc(v)}"`))
    .join("");

const hrefOf = (base, param, id) =>
  `${base}${base.includes("?") ? "&" : "?"}${param}=${encodeURIComponent(id)}`;

const MANY = 8;
const fold = (v) =>
  String(v ?? "")
    .toLocaleLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "");

export function contextsHtml(c, lang = "en") {
  const items = c?.items ?? [];
  if (!items.length) return "";
  const label = c.label ?? kitT(lang, "kit.dn.settingsFor");
  const row = (it, cls = "") =>
    `<a class="dn-ctx-row${cls}" href="${esc(it.href)}" data-context="${esc(it.id)}"${cls.includes("kid") ? ` data-q="${esc(fold(it.label))}"` : ""} title="${esc(it.label)}"${it.current ? ' aria-current="true"' : ""}><span class="dn-ctx-l">${esc(it.label)}</span></a>`;
  const opt = (it) =>
    `<option value="${esc(it.href)}" data-context="${esc(it.id)}"${it.current ? " selected" : ""}>${esc(it.label)}</option>`;
  let groups = 0;
  const links = items
    .map((it) => {
      if (!Array.isArray(it.children)) return row(it);
      groups++;
      const gid = `dn-ctx-${esc(c.key ?? "c")}-${esc(it.id)}`;
      const open = it.open === true;
      const fl = it.filterLabel ?? kitT(lang, "kit.dn.ctxFilter");
      return (
        `<div class="dn-ctx-grp${open ? " dn-ctx-open" : ""}" data-ctx-group="${esc(it.id)}">` +
        `<div class="dn-ctx-gh"><button type="button" class="dn-ctx-tog" aria-expanded="${open}" aria-controls="${gid}" aria-label="${esc(kitT(lang, "kit.dn.ctxToggle", { group: it.label }))}"><svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>${row(it, " dn-ctx-gr")}</div>` +
        `<div class="dn-ctx-kids" id="${gid}" role="group" aria-label="${esc(it.label)}">` +
        `<input class="dn-ctx-q" type="search" placeholder="${esc(fl)}" aria-label="${esc(fl)}" autocomplete="off" spellcheck="false">` +
        `<div class="dn-ctx-scroll">${it.children.map((k) => row(k, " dn-ctx-kid")).join("")}</div>` +
        `<p class="dn-ctx-none" data-none="${esc(kitT(lang, "kit.dn.ctxNone"))}" hidden></p>` +
        `</div></div>`
      );
    })
    .join("");
  const opts = items
    .map(
      (it) =>
        opt(it) +
        (Array.isArray(it.children) && it.children.length
          ? `<optgroup label="${esc(it.label)}">${it.children.map(opt).join("")}</optgroup>`
          : ""),
    )
    .join("");
  return (
    `<div class="dn-ctx${!groups && items.length > MANY ? " dn-ctx-many" : ""}"${c.key ? ` data-ctx-key="${esc(c.key)}"` : ""}>` +
    `<p class="dn-cap dn-ctx-cap" aria-hidden="true">${esc(label)}</p>` +
    `<nav class="dn-ctx-list" aria-label="${esc(label)}">${links}</nav>` +
    `<label class="dn-ctx-pick"><span class="sr">${esc(label)}</span><select data-context-pick>${opts}</select></label>` +
    (c.add?.href
      ? `<div class="dn-ctx-extra">${buttonHtml({ label: `+ ${c.add.label}`, href: c.add.href, variant: "ghost", size: "sm", attrs: { "data-context-add": true } })}</div>`
      : "") +
    (c.extra ? `<div class="dn-ctx-extra">${c.extra}</div>` : "") +
    `</div>`
  );
}

const CTX_STORE = "den-ui:dn-ctx-open:";

function wireCtx(el) {
  if (!el || el.dataset.dnCtxWired) return;
  el.dataset.dnCtxWired = "1";
  el.classList.add("dn-ctx-js");
  const storeKey = (g) => CTX_STORE + (el.dataset.ctxKey || "") + ":" + g.dataset.ctxGroup;
  const shown = (n) => n.getClientRects().length > 0;
  const filter = (g, text) => {
    const q = fold(text.trim());
    const input = g.querySelector(".dn-ctx-q");
    if (input && input.value !== text) input.value = text;
    let any = false;
    for (const k of g.querySelectorAll(".dn-ctx-kid")) {
      const at = q ? k.dataset.q.indexOf(q) : -1;
      k.hidden = !!q && at < 0;
      any ||= !k.hidden;
      const l = k.querySelector(".dn-ctx-l");
      const full = k.title;
      if (!l) continue;
      if (at < 0 || fold(full).length !== full.length) l.textContent = full;
      else l.innerHTML = `${esc(full.slice(0, at))}<b class="dn-ctx-hit">${esc(full.slice(at, at + q.length))}</b>${esc(full.slice(at + q.length))}`;
    }
    const none = g.querySelector(".dn-ctx-none");
    if (none) {
      none.hidden = !q || any;
      none.textContent = none.hidden ? "" : (none.dataset.none || "").replace("{q}", text.trim());
    }
    edges(g);
  };
  const edges = (g) => {
    const sc = g.querySelector(".dn-ctx-scroll");
    if (!sc) return;
    sc.classList.toggle("dn-ctx-up", sc.scrollTop > 1);
    sc.classList.toggle("dn-ctx-down", sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1);
  };
  const centre = (g) => {
    const sc = g.querySelector(".dn-ctx-scroll");
    const cur = sc?.querySelector(".dn-ctx-kid[aria-current]");
    if (sc && cur) sc.scrollTop = Math.max(0, cur.offsetTop - sc.offsetTop - (sc.clientHeight - cur.offsetHeight) / 2);
    edges(g);
  };
  const fit = () => {
    const side = el.closest(".dn-side");
    for (const sc of el.querySelectorAll(".dn-ctx-open .dn-ctx-scroll")) {
      sc.style.maxHeight = "";
      if (!side) continue;
      const extra = side.scrollHeight - side.clientHeight;
      if (extra > 0) sc.style.maxHeight = `${Math.max(136, sc.clientHeight - extra)}px`;
      edges(sc.closest(".dn-ctx-grp"));
    }
  };
  const setOpen = (g, open, save = true) => {
    g.classList.toggle("dn-ctx-open", open);
    g.querySelector(".dn-ctx-tog")?.setAttribute("aria-expanded", String(open));
    if (!open) filter(g, "");
    fit();
    if (open) centre(g);
    if (!save) return;
    try {
      localStorage.setItem(storeKey(g), open ? "1" : "0");
    } catch {}
    el.dispatchEvent(new CustomEvent("dn:context-group", { bubbles: true, detail: { group: g.dataset.ctxGroup, open } }));
  };
  for (const g of el.querySelectorAll(".dn-ctx-grp")) {
    let saved = null;
    try {
      saved = localStorage.getItem(storeKey(g));
    } catch {}
    if (saved != null) setOpen(g, saved === "1", false);
    else if (g.classList.contains("dn-ctx-open")) centre(g);
  }
  const fire = (id, href) =>
    el.dispatchEvent(new CustomEvent("dn:context", { bubbles: true, cancelable: true, detail: { id, href } }));
  el.addEventListener("click", (e) => {
    const tog = e.target.closest?.(".dn-ctx-tog");
    if (tog) {
      const g = tog.closest(".dn-ctx-grp");
      setOpen(g, !g.classList.contains("dn-ctx-open"));
      return;
    }
    const a = e.target.closest?.("a.dn-ctx-row");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    if (!fire(a.dataset.context, a.getAttribute("href"))) e.preventDefault();
  });
  if (typeof ResizeObserver === "function" && el.closest(".dn-side")) new ResizeObserver(() => fit()).observe(el.closest(".dn-side"));
  for (const sc of el.querySelectorAll(".dn-ctx-scroll"))
    sc.addEventListener("scroll", () => edges(sc.closest(".dn-ctx-grp")), { passive: true });
  el.addEventListener("input", (e) => {
    if (e.target.matches?.(".dn-ctx-q")) filter(e.target.closest(".dn-ctx-grp"), e.target.value);
  });
  el.addEventListener("keydown", (e) => {
    const t = e.target;
    const g = t.closest?.(".dn-ctx-grp");
    if (t.matches?.(".dn-ctx-q")) {
      const first = [...g.querySelectorAll(".dn-ctx-kid")].find((k) => !k.hidden);
      if (e.key === "ArrowDown" && first) {
        e.preventDefault();
        first.focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        g.querySelector(".dn-ctx-gr")?.focus();
      } else if (e.key === "Enter") {
        e.preventDefault();
        first?.click();
      } else if (e.key === "Escape" && t.value) {
        e.preventDefault();
        e.stopPropagation();
        filter(g, "");
      }
      return;
    }
    if (!t.matches?.(".dn-ctx-row, .dn-ctx-tog")) return;
    if (g && (e.key === "ArrowRight" || e.key === "ArrowLeft") && !t.matches(".dn-ctx-kid")) {
      e.preventDefault();
      setOpen(g, e.key === "ArrowRight");
      return;
    }
    if (g && e.key === "ArrowLeft") {
      e.preventDefault();
      g.querySelector(".dn-ctx-gr")?.focus();
      return;
    }
    if (g && e.key.length === 1 && e.key !== " " && e.key !== "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      if (!g.classList.contains("dn-ctx-open")) setOpen(g, true);
      const q = g.querySelector(".dn-ctx-q");
      filter(g, q.value + e.key);
      q.focus();
      return;
    }
    const rows = [...el.querySelectorAll(".dn-ctx-row, .dn-ctx-q")].filter((n) => !n.hidden && shown(n));
    const at = t.matches(".dn-ctx-tog") ? rows.indexOf(t.parentElement.querySelector(".dn-ctx-gr")) : rows.indexOf(t);
    const to =
      e.key === "ArrowDown" ? rows[at + 1]
      : e.key === "ArrowUp" ? rows[at - 1]
      : e.key === "Home" ? rows[0]
      : e.key === "End" ? rows[rows.length - 1]
      : null;
    if (!to) return;
    e.preventDefault();
    e.stopPropagation();
    to.focus();
  });
  el.addEventListener("change", (e) => {
    const pickEl = e.target.closest?.("select[data-context-pick]");
    if (!pickEl) return;
    e.stopPropagation();
    const opt = pickEl.selectedOptions[0];
    if (fire(opt?.dataset.context, pickEl.value) && pickEl.value) location.assign(pickEl.value);
  });
}

const COLOR = /^(#[0-9a-f]{3,8}|(?:rgb|hsl)a?\([\d\s.,%/-]+\)|var\(--[\w-]+\))$/i;
const dotHtml = (c) => (c && COLOR.test(String(c)) ? `<span class="dn-dot" style="background:${esc(c)}" aria-hidden="true"></span>` : "");
const CHEV = '<svg class="dn-chev" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const fillHref = (tpl, pane, project) =>
  String(tpl).replace(/\{pane\}/g, encodeURIComponent(pane)).replace(/\{project\}/g, encodeURIComponent(project ?? ""));

export function treeScope(t) {
  if (!t) return null;
  if (t.level === "project") {
    const p = t.projects?.items?.find((x) => x.id === t.project);
    return p ? { label: p.label, color: p.color } : null;
  }
  const l = (t.levels ?? []).find((x) => x.id === t.level);
  return l ? { label: l.label } : null;
}

function treeHtml(t, o, cur, lang) {
  const row = (p, href, here, to) =>
    here
      ? `<a class="dn-row" href="${esc(href)}" data-pane="${esc(p.id)}"${p.id === cur ? ' aria-current="true"' : ""}><span class="dn-row-t">${esc(p.title)}</span></a>`
      : `<a class="dn-trow" href="${esc(href)}" data-dn-to="${esc(to)}"${p.terms ? ` data-terms="${esc(lower(p.terms))}"` : ""}${p.entries?.length ? ` data-dn-entries="${esc(JSON.stringify(p.entries))}"` : ""}><span class="dn-row-t">${esc(p.title)}</span></a>`;
  const head = (cls, ctl, label, sub, open, extra = "") =>
    `<button type="button" class="${cls}" aria-expanded="${open}" aria-controls="${esc(ctl)}">${CHEV}${extra}<span class="dn-tl" title="${esc(label)}">${esc(label)}</span>${sub ? `<span class="dn-tk">${esc(sub)}</span>` : ""}</button>`;
  const levels = (t.levels ?? [])
    .map((l) => {
      const kid = `${o.id}-lv-${l.id}`;
      const here = t.level === l.id;
      return (
        `<div class="dn-lv" data-lv="${esc(l.id)}">${head("dn-lv-h", kid, l.label, l.sub, true)}` +
        `<div class="dn-lv-kids" id="${esc(kid)}">${(l.panes ?? []).map((p) => row(p, p.href, here, l.id)).join("")}</div></div>`
      );
    })
    .join("");
  const pj = t.projects;
  let projects = "";
  if (pj && (pj.items ?? []).length) {
    const coll = new Intl.Collator(lang, { sensitivity: "base", numeric: true });
    const items = [...pj.items].sort((a, b) => coll.compare(a.label, b.label));
    const panes = pj.panes ?? [];
    const recent = (pj.recent ?? []).filter((id) => items.some((x) => x.id === id));
    const kid = `${o.id}-lv-projects`;
    const list = items
      .map((x) => {
        const open = t.level === "project" && t.project === x.id;
        const pk = `${o.id}-pj-${x.id}`;
        return (
          `<div class="dn-pj${open ? " dn-open" : ""}" data-pj="${esc(x.id)}" data-q="${esc(fold(x.label))}">` +
          head("dn-pj-h", pk, x.label, x.note, open, dotHtml(x.color)) +
          `<div class="dn-pj-kids" id="${esc(pk)}">${panes.map((p) => row(p, fillHref(pj.href, p.id, x.id), open, x.id)).join("")}</div></div>`
        );
      })
      .join("");
    const sortBtn = (v, label) => `<button type="button" aria-pressed="${v === "az"}" data-sort="${v}">${esc(label)}</button>`;
    projects =
      `<div class="dn-lv dn-lv-pj" data-lv="projects">${head("dn-lv-h", kid, pj.label, String(items.length), true)}` +
      `<div class="dn-lv-kids" id="${esc(kid)}">` +
      (items.length > 1
        ? `<div class="dn-sort" role="group" aria-label="${esc(kitT(lang, "kit.dn.sortLabel"))}"><span class="dn-sort-l" aria-hidden="true">${esc(kitT(lang, "kit.dn.sort"))}</span><span class="dn-seg">${sortBtn("az", kitT(lang, "kit.dn.sortAz"))}${sortBtn("recent", kitT(lang, "kit.dn.sortRecent"))}</span></div>`
        : "") +
      `<div class="dn-pjs" data-dn-recent="${esc(recent.join(" "))}" data-dn-pjhref="${esc(pj.href)}" data-dn-pjpanes="${esc(panes.map((p) => p.id).join(" "))}">${list}</div>` +
      (items.length > 1 ? `<button type="button" class="dn-more" hidden>${esc(kitT(lang, "kit.dn.showAll", { n: items.length }))}</button>` : "") +
      `</div></div>`;
  }
  return `<nav class="dn-tree" aria-label="${esc(o.words?.list ?? kitT(lang, "kit.dn.list"))}" data-dn-level="${esc(t.level === "project" ? `project:${t.project}` : t.level)}">${levels}${projects}</nav>`;
}

export function dialogNavHtml(o) {
  const lang = o.lang || "en";
  const w = wordsOf(lang, o.words);
  const panes = o.panes || [];
  const cur = panes.some((p) => p.id === o.current) ? o.current : (panes[0]?.id ?? "");
  const titleId = `${o.id}-title`;
  let group;
  const rows = panes
    .map((p) => {
      const cap = p.group && p.group !== group ? `<p class="dn-cap" aria-hidden="true">${esc(p.group)}</p>` : "";
      group = p.group;
      const icon = p.icon ? `<svg class="dn-ic" viewBox="0 0 24 24" aria-hidden="true">${p.icon}</svg>` : "";
      return `${cap}<a class="dn-row" href="${esc(hrefOf(o.base, o.param, p.id))}" data-pane="${esc(p.id)}"${p.id === cur ? ' aria-current="true"' : ""}>${icon}<span class="dn-row-t">${esc(p.title)}</span></a>`;
    })
    .join("");
  const back = esc(String(w.back).replace("{title}", o.title));
  const scope = treeScope(o.tree);
  const sections = panes
    .map((p) => {
      const body = p.body ?? "";
      const load = p.lazy
        ? ` data-dn-lazy="${esc(p.lazy)}"`
        : body.trim() === ""
          ? " data-dn-load"
          : "";
      return (
        `<section class="dn-pane" id="${esc(`${o.id}-p-${p.id}`)}" data-pane="${esc(p.id)}" data-terms="${esc((p.terms ?? "").toLowerCase())}"${p.entries?.length ? ` data-dn-entries="${esc(JSON.stringify(p.entries))}"` : ""} aria-labelledby="${esc(`${o.id}-h-${p.id}`)}"${p.id === cur ? "" : " hidden"}>` +
        `<div class="dn-pane-head"><a class="dn-back" href="${esc(o.base)}" data-dn-back aria-label="${back}">←</a>` +
        (scope ? `<div class="dn-crumb">${dotHtml(scope.color)}<span class="dn-crumb-s" title="${esc(scope.label)}">${esc(scope.label)}</span><span class="dn-crumb-sep" aria-hidden="true">›</span>` : "") +
        `<h3 class="dn-pane-title" id="${esc(`${o.id}-h-${p.id}`)}">${esc(p.title)}</h3>${scope ? "</div>" : ""}</div>` +
        (p.desc ? `<p class="dn-desc">${p.desc}</p>` : "") +
        `<div class="dn-pane-body"${load}>${body}</div></section>`
      );
    })
    .join("");
  const grid =
    `<div class="dn-grid"><div class="dn-side">` +
    `<div class="dn-search" role="search"><label class="sr" for="${esc(o.id)}-q">${esc(w.search)}</label>` +
    `<input type="search" id="${esc(o.id)}-q" class="dn-q" placeholder="${esc(w.search)}" autocomplete="off" aria-keyshortcuts="/"></div>` +
    (o.tree ? treeHtml(o.tree, o, cur, lang) : contextsHtml(o.contexts, lang) + `<nav class="dn-list" aria-label="${esc(w.list)}">${rows}</nav>`) +
    (o.foot && o.as !== "dialog" ? `<div class="dn-foot">${o.foot}</div>` : "") +
    `</div><div class="dn-panes">` +
    (o.notice ? `<p class="notice dn-notice" role="status">${o.notice}</p>` : "") +
    sections +
    `<p class="dn-none muted" data-dn-none hidden>${esc(w.none)}</p>` +
    `</div></div>`;
  const cls = o.named ? " dn-at-pane" : "";
  const data = {
    "data-dn": true,
    "data-dn-param": o.param,
    "data-dn-current": cur,
    "data-dn-discard": w.discard,
    "data-dn-yes": w.discardYes,
    "data-dn-no": w.discardNo,
    "data-dn-save-ask": w.saveAsk,
    "data-dn-save": w.save,
    ...Object.fromEntries(Object.entries(o.attrs ?? {}).filter(([k]) => /^data-[a-z0-9-]+$/.test(k))),
  };
  if (o.as === "dialog")
    return dialogHtml({
      kind: "panel",
      id: o.id,
      className: `dn${cls}`,
      title: o.title,
      closeLabel: w.close,
      ids: { h: titleId },
      attrs: data,
      start: o.foot ? `<span class="dn-ft-links">${o.foot}</span>` : undefined,
      body: grid,
    });
  return (
    `<div class="dn dn-page${cls}" id="${esc(o.id)}" role="region" aria-labelledby="${esc(titleId)}"${attrs(data)}>` +
    `<div class="dk-hd dn-hd"><h2 class="dn-title" id="${esc(titleId)}" tabindex="-1">${esc(o.title)}</h2>` +
    `<span class="dk-acts dn-acts"><a class="den-btn dk-btn dk-x" href="${esc(o.closeHref)}" data-dn-close aria-label="${esc(w.close)}" title="${esc(w.close)}"><span class="dk-x-i" aria-hidden="true">✕</span></a></span></div>` +
    grid +
    `</div>`
  );
}

const lower = (s) => (s || "").toLocaleLowerCase();
const bold = (text, q) => {
  const i = lower(text).indexOf(q);
  return i < 0
    ? esc(text)
    : `${esc(text.slice(0, i))}<b>${esc(text.slice(i, i + q.length))}</b>${esc(text.slice(i + q.length))}`;
};
const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
const atWord = (text, q) => {
  const t = lower(text);
  for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + 1))
    if (!i || UNSPACED.test(q[0]) || !/[\p{L}\p{N}]/u.test(t[i - 1])) return true;
  return false;
};
const lead = (q, name, rest) => (!q ? 0 : atWord(name, q) ? 2 : atWord(rest, q) ? 1 : 0);
function byLead(list) {
  const rows = [...list.querySelectorAll(".dn-row, .dn-trow")];
  rows.forEach((r, i) => (r._dnAt ??= i));
  const runs = [];
  for (const r of rows) {
    const run = runs.at(-1);
    let next = run?.at(-1).nextElementSibling;
    while (next?.matches(".dn-hit")) next = next.nextElementSibling;
    if (next === r) run.push(r);
    else runs.push([r]);
  }
  for (const run of runs) {
    const mark = document.createComment("");
    run[0].before(mark);
    const sorted = [...run].sort((a, b) => b._dnLead - a._dnLead || a._dnAt - b._dnAt);
    const groups = sorted.map((r) => [r, ...(r._dnHits ?? [])]);
    mark.replaceWith(...groups.flat());
  }
}
const phone = () => window.matchMedia("(max-width: 600px)").matches;
const fire = (root, name, detail) =>
  root.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));
const paneEl = (root, pane) => root.querySelector(`.dn-pane[data-pane="${CSS.escape(pane)}"]`);

const entryLabel = (e) => e.querySelector("h2, h3, h4, legend, label, .dn-k-l, .dn-set-t")?.textContent?.trim() || "";
const entryHelp = (e) => [...e.querySelectorAll(".dn-k-h, .dn-set-h")].map((h) => h.textContent).join(" ");

function search(root, raw) {
  const q = lower(raw.trim());
  const list = root.querySelector(".dn-list, .dn-tree");
  const none = root.querySelector("[data-dn-none]");
  if (!list) return;
  root.classList.toggle("dn-q-on", Boolean(q));
  root.classList.remove("dn-picked");
  for (const h of list.querySelectorAll(".dn-hit, .dn-empty")) h.remove();
  let any = false;
  const inTree = list.matches(".dn-tree");
  for (const r of list.querySelectorAll(".dn-row, .dn-trow")) {
    const away = r.matches(".dn-trow");
    const pane = away ? null : paneEl(root, r.dataset.pane);
    const terms = away ? r.dataset.terms : pane?.dataset.terms;
    const label = r.querySelector(".dn-row-t") ?? r;
    const title = r.dataset.title ?? (r.dataset.title = label.textContent);
    r._dnLead = 0;
    r._dnHits = [];
    if (!q) {
      r.hidden = false;
      label.textContent = title;
      continue;
    }
    const listed = entriesOf(away ? r : pane);
    const seen = new Set(listed.map((e) => e.id));
    const hits = [
      ...listed.filter((e) => lower(`${e.label} ${e.terms}`).includes(q)),
      ...[...(pane?.querySelectorAll("[data-entry]") ?? [])]
        .filter((e) => !seen.has(e.dataset.entry))
        .map((e) => ({ e, id: e.dataset.entry, label: entryLabel(e) }))
        .filter(({ e, label }) => label && lower(`${label} ${entryHelp(e)}`).includes(q))
        .map(({ e, id, label }) => ({ id, label, terms: entryHelp(e), more: Boolean(e.closest(".dn-k-morebox")) })),
    ];
    for (const e of hits) e.lead = lead(q, e.label, e.terms);
    hits.sort((a, b) => b.lead - a.lead);
    r._dnLead = away && !listed.length ? 0 : Math.max(lead(q, title, terms), ...hits.map((e) => e.lead));
    const self = lower(title).includes(q) || (away ? lower(terms).includes(q) : atWord(terms, q));
    r.hidden = !self && !hits.length;
    label.innerHTML = bold(title, q);
    any ||= !r.hidden;
    let after = r;
    for (const e of hits) {
      const a = document.createElement("a");
      a.className = "dn-hit";
      a.href = r.getAttribute("href");
      if (away) a.dataset.dnTo = r.dataset.dnTo;
      else a.dataset.pane = r.dataset.pane;
      a.dataset.entry = e.id;
      a.innerHTML = inTree ? `<span class="dn-hit-t">${bold(e.label, q)}</span>` : bold(e.label, q);
      if (inTree) {
        const c = document.createElement("span");
        c.className = "dn-hit-in";
        c.textContent = kitT(document.documentElement.lang || "en", "kit.dn.hitIn", { section: title });
        a.append(c);
      }
      if (e.more) {
        const m = document.createElement("span");
        m.className = "dn-hit-more";
        m.dataset.dnUnder = "";
        m.textContent = kitT(document.documentElement.lang || "en", "kit.dn.underMore");
        a.append(m);
      }
      after.after(a);
      after = a;
      r._dnHits.push(a);
    }
  }
  byLead(list);
  for (const c of list.querySelectorAll(".dn-cap")) c.hidden = Boolean(q);
  if (list.matches(".dn-tree")) any = treeFilter(list, q) || any;
  if (none) {
    none.hidden = !q || any;
    none.textContent = (none.dataset.tpl ?? (none.dataset.tpl = none.textContent)).replace("{q}", raw.trim());
    if (q && !any) {
      const p = document.createElement("p");
      p.className = "dn-empty";
      p.textContent = none.textContent;
      list.append(p);
    }
  }
}

const seen = (el) => el.getClientRects().length > 0;

const typed = (root) => root.querySelector(".dn-q")?.value ?? "";

function keepSearch(root, value) {
  const q = root.querySelector(".dn-q");
  if (!q || !value) return;
  q.value = value;
  search(root, value);
}

function treeFilter(tree, q) {
  tree.classList.toggle("dn-searching", Boolean(q));
  for (const p of tree.querySelectorAll(".dn-pj")) {
    const label = p.querySelector(".dn-pj-h .dn-tl");
    const title = label.dataset.title ?? (label.dataset.title = label.textContent);
    const named = Boolean(q) && lower(title).includes(q);
    label.innerHTML = named ? bold(title, q) : esc(title);
    if (named) for (const r of p.querySelectorAll(".dn-row, .dn-trow")) r.hidden = false;
    const kids = p.classList.contains("dn-open") && [...p.querySelectorAll(".dn-row, .dn-trow")].some((r) => !r.hidden);
    p.hidden = Boolean(q) && !named && !kids;
  }
  let any = false;
  for (const l of tree.querySelectorAll(".dn-lv")) {
    const has = [...l.querySelectorAll(".dn-row, .dn-trow, .dn-pj")].some((r) => !r.hidden && !r.closest(".dn-pj:not(.dn-open) > .dn-pj-kids"));
    l.hidden = Boolean(q) && !has;
    l.querySelector(":scope > .dn-lv-h").setAttribute("aria-expanded", String(q ? has : !l.classList.contains("dn-shut")));
    any ||= Boolean(q) && has;
  }
  return any;
}

const TREE = new Map();
const SORT_KEY = "den-ui:dn-sort:";
const RECENT_KEY = "den-ui:dn-recent:";
const RECENT_MAX = 8;

function keptRecent(id, here, pjs) {
  let list = [];
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY + id) || "[]");
    if (Array.isArray(v)) list = v.filter((x) => typeof x === "string");
  } catch {}
  const known = new Set([...(pjs?.querySelectorAll(".dn-pj") ?? [])].map((p) => p.dataset.pj));
  if (here) list = [here, ...list.filter((x) => x !== here)].slice(0, RECENT_MAX);
  try {
    if (here) localStorage.setItem(RECENT_KEY + id, JSON.stringify(list));
  } catch {}
  return list.filter((x) => known.has(x));
}

function treeState(root) {
  let st = TREE.get(root.id);
  if (!st) TREE.set(root.id, (st = { shut: new Set(), pj: null, here: null, order: null }));
  return st;
}

function showCurrent(root, tree) {
  const cur = tree.querySelector('[aria-current="true"]');
  const side = tree.closest(".dn-side");
  if (!cur || !side || !seen(cur)) return;
  const box = side.getBoundingClientRect();
  const top = side.querySelector(":scope > .dn-search")?.getBoundingClientRect().bottom ?? box.top;
  const bottom = side.querySelector(":scope > .dn-foot")?.getBoundingClientRect().top ?? box.bottom;
  const at = cur.getBoundingClientRect();
  if (at.top >= top && at.bottom <= bottom) return;
  side.scrollTop += at.top - (top + bottom) / 2 + at.height / 2;
}

function wireTree(root, tree, h) {
  const st = treeState(root);
  const pjs = tree.querySelector(".dn-pjs");
  const level = tree.dataset.dnLevel ?? "";
  const here = level.startsWith("project:") ? level.slice(8) : null;
  if (here && st.here !== here) st.pj = here;
  st.here = here;
  const kept = keptRecent(root.id, here, pjs);
  if (pjs && !st.order) {
    const given = (pjs.dataset.dnRecent || "").split(" ").filter(Boolean);
    st.order = given.length ? given : kept;
  }
  if (pjs && here && st.order && !st.order.includes(here)) st.order.push(here);
  const setLv = (l, open) => {
    l.classList.toggle("dn-shut", !open);
    l.querySelector(":scope > .dn-lv-h").setAttribute("aria-expanded", String(open));
    if (open) st.shut.delete(l.dataset.lv);
    else st.shut.add(l.dataset.lv);
  };
  const drawPj = (p, open) => {
    p.classList.toggle("dn-open", open);
    p.querySelector(":scope > .dn-pj-h").setAttribute("aria-expanded", String(open));
  };
  const setPj = (p, open) => {
    st.pj = open ? p.dataset.pj : st.pj === p.dataset.pj ? null : st.pj;
    for (const o of tree.querySelectorAll(".dn-pj")) drawPj(o, o.dataset.pj === st.pj);
  };
  for (const l of tree.querySelectorAll(".dn-lv")) setLv(l, !st.shut.has(l.dataset.lv));
  for (const p of tree.querySelectorAll(".dn-pj")) drawPj(p, p.dataset.pj === st.pj);
  let sort = "az";
  try {
    sort = localStorage.getItem(SORT_KEY + root.id) === "recent" ? "recent" : "az";
  } catch {}
  const applySort = () => {
    const recent = sort === "recent" && st.order?.length;
    for (const b of tree.querySelectorAll(".dn-sort button")) b.setAttribute("aria-pressed", String(b.dataset.sort === (recent ? "recent" : "az")));
    for (const p of pjs?.querySelectorAll(".dn-pj") ?? []) {
      const i = recent ? st.order.indexOf(p.dataset.pj) : -1;
      p.style.order = recent && i >= 0 ? String(i) : "";
      p.toggleAttribute("data-off", Boolean(recent) && i < 0);
    }
    const more = tree.querySelector(".dn-more");
    if (more) more.hidden = !recent || !pjs?.querySelector(".dn-pj[data-off]");
  };
  if (pjs?.closest(".dn-lv")?.querySelector(".dn-sort")) applySort();
  requestAnimationFrame(() => showCurrent(root, tree));
  const fire = (to, href, entry) => root.dispatchEvent(new CustomEvent("dn:context", { bubbles: true, cancelable: true, detail: { id: to, href, entry } }));
  const go = (to, href) => {
    if (fire(to, href)) location.assign(href);
  };
  tree.addEventListener("click", (e) => {
    const t = e.target.closest?.("button, a");
    if (!t || !tree.contains(t)) return;
    if (t.matches(".dn-lv-h")) setLv(t.parentElement, t.parentElement.classList.contains("dn-shut"));
    else if (t.matches(".dn-pj-h")) {
      const p = t.parentElement;
      if (p.classList.contains("dn-open")) return setPj(p, false);
      setPj(p, true);
      if (p.dataset.pj === here) return;
      const panes = (pjs.dataset.dnPjpanes || "").split(" ").filter(Boolean);
      const cur = root.dataset.dnCurrent;
      const pane = here && panes.includes(cur) ? cur : panes[0];
      if (pane) go(p.dataset.pj, fillHref(pjs.dataset.dnPjhref, pane, p.dataset.pj));
    } else if (t.matches(".dn-sort button")) {
      sort = t.dataset.sort === "recent" ? "recent" : "az";
      try {
        localStorage.setItem(SORT_KEY + root.id, sort);
      } catch {}
      applySort();
    } else if (t.matches(".dn-more")) {
      sort = "az";
      try {
        localStorage.setItem(SORT_KEY + root.id, sort);
      } catch {}
      applySort();
      tree.querySelector('.dn-sort button[data-sort="az"]')?.focus();
    } else if (t.matches("a.dn-trow, a.dn-hit[data-dn-to]")) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      if (!fire(t.dataset.dnTo, t.getAttribute("href"), t.dataset.entry)) e.preventDefault();
    }
  });
  tree.addEventListener("keydown", (e) => {
    const t = e.target;
    const items = [...tree.querySelectorAll(".dn-lv-h, .dn-pj-h, .dn-row, .dn-trow, .dn-more")].filter((x) => !x.hidden && seen(x));
    const i = items.indexOf(t);
    if (i < 0) return;
    let to = null;
    if (e.key === "ArrowDown") to = items[i + 1];
    else if (e.key === "ArrowUp") to = items[i - 1] ?? root.querySelector(".dn-q");
    else if (e.key === "Home") to = items[0];
    else if (e.key === "End") to = items[items.length - 1];
    else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && t.matches(".dn-lv-h, .dn-pj-h")) {
      const box = t.parentElement;
      const open = box.matches(".dn-lv") ? !box.classList.contains("dn-shut") : box.classList.contains("dn-open");
      if (e.key === "ArrowRight" && !open) box.matches(".dn-lv") ? setLv(box, true) : setPj(box, true);
      else if (e.key === "ArrowLeft" && open) box.matches(".dn-lv") ? setLv(box, false) : setPj(box, false);
      else if (e.key === "ArrowLeft") to = box.parentElement.closest(".dn-pj, .dn-lv")?.querySelector(":scope > button");
      else to = items[i + 1];
    } else if (e.key === "ArrowLeft" && t.matches(".dn-row, .dn-trow")) to = t.closest(".dn-pj, .dn-lv")?.querySelector(":scope > button");
    else return;
    e.preventDefault();
    to?.focus();
    if (to?.matches(".dn-row") && !phone() && !root.querySelector(".dn-q")?.value) h?.pick(to.dataset.pane);
  });
}

function entriesOf(pane) {
  try {
    const v = JSON.parse(pane?.dataset.dnEntries || "[]");
    return Array.isArray(v) ? v.filter((e) => e && typeof e.id === "string" && e.label).map((e) => ({ id: e.id, label: String(e.label), terms: String(e.terms ?? ""), more: e.more === true })) : [];
  } catch {
    return [];
  }
}

function inPane(el) {
  if (!el.closest("dialog")) return el.scrollIntoView({ block: "center" });
  let box = el.parentElement;
  while (box && box.localName !== "dialog" && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  if (!box || box.localName === "dialog") return;
  const r = el.getBoundingClientRect();
  box.scrollTop += r.top - box.getBoundingClientRect().top - (box.clientHeight - r.height) / 2;
}

function flash(root, pane, entry, tries = 0) {
  const e = CSS.escape(entry);
  const at = paneEl(root, pane)?.querySelector(`[data-entry="${e}"], [data-entry^="${e}|"], [data-entry^="${e}."]`);
  if (!at && tries < 40) return void setTimeout(() => flash(root, pane, entry, tries + 1), 50);
  const el = at;
  if (!el) return;
  const box = el.closest(".dn-k-morebox[hidden]");
  if (box) openMore(box, true);
  inPane(el);
  el.classList.remove("dn-flash");
  void el.offsetWidth;
  el.classList.add("dn-flash");
  const done = () => el.classList.remove("dn-flash");
  clearTimeout(el._dnFlash);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) el._dnFlash = setTimeout(done, 1800);
  else el.addEventListener("animationend", done, { once: true });
  el.querySelector("input, select, textarea, button")?.focus({ preventScroll: true });
}

function openMore(box, open) {
  box.hidden = !open;
  box.previousElementSibling?.setAttribute("aria-expanded", String(open));
}

function toList(root) {
  root.classList.remove("dn-at-pane");
  root.querySelector(`.dn-row[data-pane="${CSS.escape(root.dataset.dnCurrent)}"]`)?.focus();
}

function wireInner(root, h) {
  const q = root.querySelector(".dn-q");
  q?.addEventListener("input", () => search(root, q.value));
  q?.addEventListener("keydown", (e) => {
    const first = () =>
      root.querySelector(".dn-tree")
        ? [...root.querySelectorAll(".dn-tree .dn-hit, .dn-tree .dn-row, .dn-tree .dn-trow, .dn-tree .dn-pj-h")].find((x) => !x.hidden && seen(x))
        : root.querySelector(".dn-hit:not([hidden]), .dn-row:not([hidden])");
    if (e.key === "Enter") {
      e.preventDefault();
      const f = first();
      if (f?.matches(".dn-hit, .dn-row")) h.pick(f.dataset.pane, f.dataset.entry);
      else f?.click();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      first()?.focus();
    }
  });
  root.querySelector(".dn-list")?.addEventListener("keydown", (e) => {
    const rows = [...root.querySelectorAll(".dn-row:not([hidden])")];
    const i = rows.indexOf(document.activeElement);
    if (i < 0) return;
    const to =
      e.key === "ArrowDown" ? rows[i + 1]
      : e.key === "ArrowUp" ? rows[i - 1]
      : e.key === "Home" ? rows[0]
      : e.key === "End" ? rows[rows.length - 1]
      : null;
    if (!to) return;
    e.preventDefault();
    to.focus();
    if (!phone()) h.pick(to.dataset.pane);
  });
  for (const c of root.querySelectorAll(".dn-ctx")) wireCtx(c);
  const tree = root.querySelector(".dn-tree");
  if (tree) wireTree(root, tree, h);
}

function wireCommon(root, h) {
  root._dnWire = h;
  root.addEventListener("keydown", (e) => {
    const q = root.querySelector(".dn-q");
    if (!q || e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    e.preventDefault();
    q.focus();
  });
  root.addEventListener("click", (e) => {
    const more = e.target.closest?.(".dn-k-morebtn");
    if (more) return openMore(more.nextElementSibling, more.nextElementSibling.hidden);
    const a = e.target.closest?.("a");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    if (a.matches(".dn-ctx-row")) return;
    if (a.matches(".dn-row, .dn-hit:not([data-dn-to])")) {
      e.preventDefault();
      root.classList.add("dn-picked");
      h.pick(a.dataset.pane, a.dataset.entry);
    } else if (a.hasAttribute("data-dn-back")) {
      e.preventDefault();
      h.back();
    } else if (a.hasAttribute("data-dn-close") && h.close) {
      e.preventDefault();
      h.close();
    }
  });
  root.addEventListener("change", (e) => {
    const el = e.target;
    const form = el.form;
    if (!form?.matches("form[data-dn-auto]") || !el.matches("select, input[type=radio], input[type=checkbox]")) return;
    form.requestSubmit();
  });
  root.classList.add("dn-js");
  wireInner(root, h);
}

function showPane(root, pane, named) {
  const panes = root.querySelectorAll(".dn-pane");
  if (![...panes].some((p) => p.dataset.pane === pane)) pane = panes[0]?.dataset.pane;
  for (const p of panes) p.hidden = p.dataset.pane !== pane;
  for (const r of root.querySelectorAll(".dn-row")) {
    if (r.dataset.pane === pane) r.setAttribute("aria-current", "true");
    else r.removeAttribute("aria-current");
  }
  const was = root.dataset.dnCurrent;
  if (pane !== was) root.removeAttribute("data-dn-still");
  root.dataset.dnCurrent = pane ?? "";
  root.classList.toggle("dn-at-pane", Boolean(named));
  if (pane && pane !== was) fire(root, "dn:pane", { pane });
  return pane;
}

export function hydrateDialogNav(root, o = {}) {
  if (!root || root.dataset.dnWired) return;
  root.dataset.dnWired = "1";
  const h = {
    pick(pane, entry) {
      const at = showPane(root, pane, true);
      if (at) void fillPane(root, at, o);
      if (entry) requestAnimationFrame(() => flash(root, at, entry));
    },
    back: () => toList(root),
  };
  wireCommon(root, h);
  const at = root.dataset.dnCurrent;
  if (at) void fillPane(root, at, o);
}

const SCROLLERS = [":scope", ":scope > .dk-body", ".dn-grid", ".dn-side", ".dn-panes", ".dn-pane:not([hidden])"];
const boxOf = (dlg, sel) => (sel === ":scope" ? dlg : dlg.querySelector(sel));
function placeOf(dlg) {
  const el = document.activeElement;
  const tops = SCROLLERS.map((sel) => [sel, boxOf(dlg, sel)?.scrollTop ?? 0]);
  const open = [...dlg.querySelectorAll(".dn-k-morebox:not([hidden])")].map((b) => b.id);
  if (!el || el === dlg || !dlg.contains(el)) return { tops, open };
  const own = ["data-dn-action", "data-dn-item", "name", "value", "data-pane", "data-entry", "href"]
    .filter((a) => el.hasAttribute(a))
    .map((a) => `[${a}="${CSS.escape(el.getAttribute(a))}"]`)
    .join("");
  return { tops, open, focus: el.id ? `#${CSS.escape(el.id)}` : el.tagName.toLowerCase() + own, row: el.closest("[data-entry]")?.dataset.entry };
}
function goBack(dlg, place) {
  for (const id of place.open ?? []) {
    const box = dlg.querySelector(`#${CSS.escape(id)}`);
    if (box) openMore(box, true);
  }
  if (place.focus) {
    const row = place.row && dlg.querySelector(`.dn-pane:not([hidden]) [data-entry="${CSS.escape(place.row)}"]`);
    const to = row?.querySelector(place.focus) ?? dlg.querySelector(place.focus) ?? row?.querySelector("button, a[href], input, select, textarea");
    to?.focus({ preventScroll: true });
  }
  for (const [sel, top] of place.tops) {
    const box = boxOf(dlg, sel);
    if (box) box.scrollTop = top;
  }
}
async function fillPane(root, pane, o, again = false) {
  const sec = paneEl(root, pane);
  if (!sec) return;
  const fail = o.onFail ?? ((url, why) => console.warn(`dialog-nav: ${url} ${why}`));
  for (const box of sec.querySelectorAll("[data-dn-lazy]:not([data-dn-loading])")) {
    box.setAttribute("data-dn-loading", "");
    box.setAttribute("aria-busy", "true");
    const r = await fetch(box.dataset.dnLazy, { credentials: "same-origin", headers: { accept: "text/html", "x-dn-pane": "1" } }).catch(() => null);
    box.removeAttribute("data-dn-loading");
    box.removeAttribute("aria-busy");
    if (!r?.ok) {
      fail(box.dataset.dnLazy, r ? `answered ${r.status}` : "had no answer");
      continue;
    }
    box.innerHTML = await r.text();
    box.removeAttribute("data-dn-lazy");
    o.onMount?.(root);
  }
  if (typeof o.load !== "function") return;
  const body = sec.querySelector(".dn-pane-body");
  if (!body || body.hasAttribute("data-dn-loading")) return;
  if (!again && !body.hasAttribute("data-dn-load")) return;
  body.setAttribute("data-dn-loading", "");
  body.setAttribute("aria-busy", "true");
  try {
    await o.load(pane, body);
    body.removeAttribute("data-dn-load");
  } catch (err) {
    fail(pane, `load failed: ${err?.message ?? err}`);
  } finally {
    body.removeAttribute("data-dn-loading");
    body.removeAttribute("aria-busy");
  }
}

function unsaved(dlg) {
  const held = dlg._dnChanged?.();
  if (held) return held;
  if (dlg._dnChanged) return null;
  for (const el of dlg.querySelectorAll(
    ".dn-pane input:not([type]), .dn-pane input[type=text], .dn-pane input[type=email], .dn-pane input[type=url], .dn-pane input[type=number], .dn-pane textarea",
  )) {
    if (el.value !== el.defaultValue) return el;
  }
  return null;
}

const live = new Set();

function opensFor(a, param) {
  const v = a.getAttribute("data-dn-open");
  if (v == null) return true;
  if (v === param) return true;
  try {
    const u = new URL(v, location.href);
    return u.searchParams.has(param) || u.pathname.endsWith(`/${param}`);
  } catch {
    return false;
  }
}

export function mountDialogNav(o) {
  const param = o.param;
  const keys = (o.keys ?? []).filter((k) => k && k !== param);
  const openers =
    o.openers ??
    `a[data-dn-open], a[data-nav="${param}"]` +
      (param === "account" ? ", a#den-ident, #den-ident a, a[data-den-account]" : "");
  const lang = () => document.documentElement.lang || "en";
  let state = null;
  let clearOnPop = false;
  let gone = false;
  let kept = "";
  let ctxParams = [];
  const ctxKey = () => JSON.stringify(ctxParams);
  const takeKeys = (href) => {
    try {
      const u = new URL(href, location.href);
      ctxParams = keys.filter((k) => u.searchParams.has(k)).map((k) => [k, u.searchParams.get(k)]);
      return u.searchParams.get(param);
    } catch {
      return null;
    }
  };
  if (o.fromUrl !== false) takeKeys(location.href);
  const me = {
    param,
    keys,
    isOpen: () => Boolean(state),
    handOver() {
      if (!state) return null;
      const { pushed, depth, opener } = state;
      close({ quiet: true });
      kept = "";
      return { pushed, depth, opener };
    },
  };
  live.add(me);

  function urlWith(pane) {
    const u = new URL(location.href);
    for (const x of live) for (const k of [x.param, ...x.keys]) u.searchParams.delete(k);
    for (const k of keys) u.searchParams.delete(k);
    u.searchParams.delete(param);
    u.searchParams.delete("at");
    if (pane != null) for (const [k, v] of ctxParams) u.searchParams.set(k, v);
    if (pane != null) u.searchParams.set(param, pane);
    return u.pathname + u.search + u.hash;
  }

  async function build(pane) {
    let got;
    const ctx = Object.fromEntries(ctxParams);
    if (typeof o.src === "function") got = await o.src(pane ?? null, ctx);
    else {
      const u = new URL(o.src, location.href);
      if (pane) u.searchParams.set(param, pane);
      for (const [k, v] of ctxParams) u.searchParams.set(k, v);
      const r = await fetch(u, { credentials: "same-origin", headers: { accept: "text/html", "x-dn-shell": "1" } }).catch(() => null);
      if (!r?.ok) {
        (o.onFail ?? ((url, why) => console.warn(`dialog-nav: ${url} ${why}`)))(String(o.src), r ? `answered ${r.status}` : "had no answer");
        return null;
      }
      got = await r.text();
    }
    if (typeof got === "string") {
      const tpl = document.createElement("template");
      tpl.innerHTML = got.trim();
      got = tpl.content.querySelector("dialog.dn");
    }
    return got instanceof HTMLDialogElement ? got : null;
  }

  function skeleton() {
    const w = o.words || {};
    const rows = '<span class="dn-skel-row"></span>'.repeat(6);
    const body = `<div class="dn-grid"><div class="dn-side">${rows}</div><div class="dn-panes"><p class="dn-skel-say">${esc(w.loading ?? kitT(lang(), "kit.dn.loading"))}</p></div></div>`;
    return dialogHtml({ kind: "panel", id: "dn-skel", className: "dn dn-skel", title: w.title ?? "", closeLabel: w.close ?? undefined, attrs: { "aria-busy": "true" }, body });
  }

  function pick(pane, entry) {
    if (!state) return;
    const { dlg } = state;
    const at = showPane(dlg, pane, true);
    if (phone() && !state.paned) {
      history.pushState({ dn: param, pane: at }, "", urlWith(at));
      state.depth++;
      state.paned = true;
    } else history.replaceState(history.state, "", urlWith(at));
    if (at && !dlg.hasAttribute("aria-busy")) void fillPane(dlg, at, o);
    if (entry) requestAnimationFrame(() => flash(dlg, at, entry));
  }

  function wire(dlg) {
    if (dlg.dataset.dnWired) return;
    dlg.dataset.dnWired = "1";
    const out = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      const q = dlg.querySelector(".dn-q");
      if (q?.value) {
        q.value = "";
        search(dlg, "");
        q.focus();
        return;
      }
      close();
    };
    dlg.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !e.isComposing && !(e.target.matches?.(".dn-ctx-q") && e.target.value)) out(e);
    }, true);
    dlg.addEventListener("cancel", out);
    dlg.addEventListener("submit", (e) => {
      if (e.target.matches?.(".dk-x-f")) out(e);
    }, true);
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) close();
    });
    dlg.addEventListener("dn:context", (e) => {
      if (state?.dlg !== dlg || !e.detail?.href || o.contextInPlace === false) return;
      e.preventDefault();
      void switchContext(e.detail.href, e.detail.entry);
    });
    wireCommon(dlg, {
      pick: (pane, entry) => {
        const el = state?.dlg === dlg && dlg._dnSave ? unsaved(dlg) : null;
        if (el) return ask(dlg, el, () => pick(pane, entry));
        return pick(pane, entry);
      },
      back() {
        if (state?.dlg === dlg && state.paned) return history.back();
        toList(dlg);
        if (state?.dlg === dlg) history.replaceState(history.state, "", urlWith(""));
      },
      close: () => close(),
    });
  }

  let cached = null;
  let cachedKey = "";
  let inflight = null;
  let inflightKey = "";
  function open(pane, oo = {}) {
    const k = `${pane ?? ""}|${oo.href ?? ""}|${JSON.stringify(oo.ctx ?? null)}`;
    if (inflight && inflightKey === k) return inflight;
    const run = inflight ? inflight.catch(() => {}).then(() => openNow(pane, { ...oo, push: false })) : openNow(pane, oo);
    const p = run.finally(() => {
      if (inflight === p) inflight = null;
    });
    inflight = p;
    inflightKey = k;
    return p;
  }

  async function openNow(pane, oo = {}) {
    if (gone) return;
    let push = oo.push ?? true;
    let opener = oo.opener ?? null;
    let depth0 = null;
    if (oo.href != null || oo.ctx != null) {
      if (oo.href != null) {
        const p = takeKeys(oo.href);
        if (pane == null && p) pane = p;
      } else ctxParams = keys.filter((k) => oo.ctx[k] != null && oo.ctx[k] !== "").map((k) => [k, String(oo.ctx[k])]);
    }
    if (state) return openInPlace(pane, oo);
    for (const x of live) {
      if (x === me || !x.isOpen()) continue;
      const h = x.handOver();
      if (h) {
        push = false;
        depth0 = h;
        opener ??= h.opener;
      }
    }
    let dlg = cached;
    if (!dlg) {
      const building = build(pane);
      let skel = null;
      let dropped = false;
      const slow = setTimeout(() => {
        skel = mountDialog(skeleton(), { opener, report: "frame" });
        void skel.closed.then(() => {
          if (skel) dropped = true;
          skel = null;
        });
      }, 150);
      opener?.setAttribute("aria-busy", "true");
      dlg = await building;
      clearTimeout(slow);
      opener?.removeAttribute("aria-busy");
      if (skel) {
        const sk = skel;
        skel = null;
        sk.close();
        await sk.closed;
      }
      if (!dlg || dropped) {
        kept = "";
        return;
      }
      cached = dlg;
      cachedKey = ctxKey();
    }
    const stale = cachedKey !== ctxKey();
    document.body.append(dlg);
    wire(dlg);
    const mounted = dlg._dnMounted ?? (dlg._dnMounted = mountDialog(dlg, { show: false, focus: ".dn-q", remove: false, report: "frame" }));
    o.onMount?.(dlg);
    const want = pane || dlg.dataset.dnCurrent;
    const at = showPane(dlg, want, Boolean(pane) && !!want);
    keepSearch(dlg, kept);
    kept = "";
    state = depth0
      ? { dlg, pushed: depth0.pushed, opener, depth: depth0.depth, paned: false }
      : { dlg, pushed: push, opener, depth: push ? 1 : 0, paned: false };
    document.documentElement.classList.add("dn-lock");
    mounted.show(opener);
    if (push) history.pushState({ dn: param, ctx: ctxKey() }, "", urlWith(phone() && !pane ? "" : at));
    else history.replaceState(history.state, "", urlWith(phone() && !pane ? "" : at));
    if (at && !stale) void fillPane(dlg, at, o);
    fire(dlg, "dn:open", { pane: at });
    if (stale) void refreshContext(pane || null, oo.entry);
    else if (oo.entry && at) requestAnimationFrame(() => flash(dlg, at, oo.entry));
  }

  async function openInPlace(pane, oo) {
    const { dlg } = state;
    const kept = cached === dlg && cachedKey === ctxKey();
    const want = pane || dlg.dataset.dnCurrent;
    const at = kept ? showPane(dlg, want, Boolean(pane)) : want;
    const url = urlWith(phone() && !pane ? "" : at);
    if (oo.push ?? true) {
      history.pushState({ dn: param, ctx: ctxKey() }, "", url);
      state.depth++;
    } else history.replaceState(history.state, "", url);
    if (!kept) return refreshContext(want, oo.entry, true);
    if (at) void fillPane(dlg, at, o);
    if (oo.entry && at) requestAnimationFrame(() => flash(dlg, at, oo.entry));
  }

  async function switchContext(href, entry) {
    if (!state) return;
    const el = unsaved(state.dlg);
    if (el) return ask(state.dlg, el);
    await refreshContext(takeKeys(href), entry);
  }

  let asked = 0;
  const hold = (dlg, on, inert = on) => {
    if (on) dlg.setAttribute("aria-busy", "true");
    else dlg.removeAttribute("aria-busy");
    dlg.querySelector(".dn-panes")?.toggleAttribute("inert", inert);
  };

  async function refreshContext(pane, entry, redraw = false) {
    const { dlg } = state;
    const mine = ++asked;
    hold(dlg, true, !redraw);
    const key = ctxKey();
    const was = dlg.dataset.dnCurrent;
    const next = await build(pane || null).catch((err) => {
      (o.onFail ?? ((url, why) => console.warn(`dialog-nav: ${url} ${why}`)))(String(pane ?? ""), `build failed: ${err?.message ?? err}`);
      return null;
    });
    if (mine !== asked) return;
    hold(dlg, false);
    if (state?.dlg !== dlg) return;
    if (dlg.dataset.dnCurrent !== was) pane = dlg.dataset.dnCurrent;
    if (!next) {
      ctxParams = JSON.parse(cachedKey);
      history.replaceState(history.state, "", urlWith(phone() && !pane ? "" : dlg.dataset.dnCurrent));
      void fillPane(dlg, dlg.dataset.dnCurrent, o);
      return;
    }
    cached = dlg;
    cachedKey = key;
    const place = redraw ? placeOf(dlg) : null;
    const keep = new Set(["open", "data-dn-wired", "style"]);
    for (const a of [...dlg.attributes]) if (!keep.has(a.name) && !next.hasAttribute(a.name)) dlg.removeAttribute(a.name);
    for (const a of [...next.attributes]) if (!keep.has(a.name)) dlg.setAttribute(a.name, a.value);
    dlg.classList.add("dn-js");
    const query = typed(dlg);
    if (redraw) dlg.setAttribute("data-dn-still", "");
    else dlg.removeAttribute("data-dn-still");
    dlg.replaceChildren(...next.childNodes);
    wireInner(dlg, dlg._dnWire);
    dlg._dnMounted?.show(state.opener);
    o.onMount?.(dlg);
    const at = showPane(dlg, pane || dlg.dataset.dnCurrent, Boolean(pane));
    keepSearch(dlg, query);
    history.replaceState(history.state, "", urlWith(phone() && !pane ? "" : at));
    const filled = at ? fillPane(dlg, at, o) : null;
    fire(dlg, "dn:open", { pane: at });
    if (entry && at) requestAnimationFrame(() => flash(dlg, at, entry));
    if (place) {
      goBack(dlg, place);
      await filled;
      if (mine === asked && state?.dlg === dlg) goBack(dlg, document.activeElement && dlg.contains(document.activeElement) ? { tops: place.tops, open: place.open } : place);
      return;
    }
    (dlg.querySelector('.dn-pj-h[aria-current], .dn-pj.dn-open > .dn-pj-h, .dn-ctx-row[aria-current], select[data-context-pick]') ?? dlg.querySelector(".dn-q"))?.focus?.();
  }

  function ask(dlg, el, then) {
    if (dlg._dnSave) {
      void askChoice({
        title: dlg.dataset.dnSaveAsk,
        message: dlg._dnSummary?.() ?? "",
        report: false,
        saveLabel: dlg.dataset.dnSave,
        discardLabel: dlg.dataset.dnYes,
        keepLabel: dlg.dataset.dnNo,
        opener: el,
      }).then(async (c) => {
        if (c === "discard") {
          await dlg._dnDiscard?.();
          if (then) then();
          else close({ force: true });
        } else if (c === "save" && (await dlg._dnSave())) {
          if (then) then();
          else close({ force: true });
        } else el.focus();
      });
      return;
    }
    const field = (el.labels?.[0]?.textContent || el.getAttribute("aria-label") || el.name || "").trim();
    void askConfirm({
      message: (dlg.dataset.dnDiscard || "").replace("{field}", field),
      okLabel: dlg.dataset.dnYes,
      cancelLabel: dlg.dataset.dnNo,
      danger: true,
      opener: el,
    }).then((yes) => {
      if (yes) close({ force: true });
      else el.focus();
    });
  }

  function close(c = {}) {
    if (!state) return;
    if (!c.force && !c.quiet && !c.popped) {
      const el = unsaved(state.dlg);
      if (el) return ask(state.dlg, el);
    }
    const { dlg, pushed, depth } = state;
    state = null;
    asked++;
    hold(dlg, false);
    kept = c.quiet ? typed(dlg) : "";
    if (!c.quiet) TREE.delete(dlg.id);
    for (const el of dlg.querySelectorAll(".dn-pane input, .dn-pane textarea")) {
      if ("defaultValue" in el) el.value = el.defaultValue;
    }
    fire(dlg, "dn:close", { param });
    dlg._dnMounted?.close("close");
    dlg._dnMounted?.destroy();
    dlg._dnMounted = null;
    dlg.remove();
    document.documentElement.classList.remove("dn-lock");
    if (c.quiet || c.popped) return;
    if (!pushed && depth) clearOnPop = true;
    if (depth) history.go(-depth);
    else history.replaceState(history.state, "", urlWith(null));
  }

  function onClick(e) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
    const a = e.target.closest?.(openers);
    if (!a || (a.closest(".dn") && !a.hasAttribute("data-dn-open"))) return;
    if (!opensFor(a, param)) return;
    if (document.querySelector(".dn-page")) return;
    e.preventDefault();
    e.stopPropagation();
    const href = a.getAttribute("data-dn-open") || a.getAttribute("href") || "";
    const pane = takeKeys(href);
    void open(pane, { opener: a, push: true });
  }

  function onPop() {
    if (clearOnPop) {
      clearOnPop = false;
      history.replaceState(history.state, "", urlWith(null));
      return;
    }
    if (!state) return;
    const u = new URL(location.href);
    if (!u.searchParams.has(param)) return close({ popped: true });
    const pane = u.searchParams.get(param);
    const before = ctxKey();
    takeKeys(location.href);
    if (ctxKey() !== before || (pane && pane !== state.dlg.dataset.dnCurrent && !phone())) {
      const { pushed, depth, opener } = state;
      close({ quiet: true });
      void open(pane || null, { push: false, opener }).then(() => {
        if (state) Object.assign(state, { pushed, depth: Math.max(0, depth - 1) });
      });
      return;
    }
    if (state.paned && !pane) {
      state.paned = false;
      state.depth--;
      toList(state.dlg);
    } else if (!state.paned && pane && phone() && history.state?.pane) {
      state.paned = true;
      state.depth++;
      showPane(state.dlg, pane, true);
    }
  }

  document.addEventListener("click", onClick, true);
  window.addEventListener("popstate", onPop);

  if (o.fromUrl !== false) {
    const u = new URL(location.href);
    if (u.searchParams.has(param) && !document.querySelector(".dn-page")) {
      const pane = u.searchParams.get(param) || null;
      void open(pane, { push: false });
    }
  }


  return {
    open,
    close,
    reset() {
      cached = null;
    },
    show(pane, entry) {
      if (state) pick(pane, entry);
    },
    async refresh(pane) {
      if (!state) return;
      await fillPane(state.dlg, pane ?? state.dlg.dataset.dnCurrent, o, true);
    },
    entries(pane, list) {
      const sec = (state?.dlg ?? cached) && paneEl(state?.dlg ?? cached, pane);
      if (sec) sec.dataset.dnEntries = JSON.stringify(list ?? []);
    },
    dialog: () => state?.dlg ?? null,
    isOpen: () => Boolean(state),
    current: () => state?.dlg.dataset.dnCurrent ?? null,
    destroy() {
      if (state) close({ force: true, quiet: true });
      gone = true;
      live.delete(me);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPop);
    },
  };
}

export function hydrateContexts(root) {
  if (!root) return;
  if (root.matches?.(".dn-ctx")) wireCtx(root);
  for (const c of root.querySelectorAll?.(".dn-ctx") ?? []) wireCtx(c);
}
