import { esc, kitT } from "./strings.js";
import { reportButtonHtml } from "./shell-html.js";
import { dialogHtml, mountDialog, onShow, openerOf } from "./dialog.js";

const cfg = {
  lang: "en",
  changelog: null,
  reportButton: null,
  onClose: null,
};
let entries = [];
let settled = false;
let pending = null;
let showAll = false;
let frame = null;
let waiting = false;
let aside = false;

const lang = () => (typeof cfg.lang === "function" ? cfg.lang() : cfg.lang);
const t = (key, vars) => kitT(lang(), key, vars);
const escT = (key, vars) => esc(t(key, vars));

export function configureWhatsNew(o = {}) {
  Object.assign(cfg, o);
}

export function changelogView(list, all) {
  const l = Array.isArray(list) ? list : [];
  const earlier = l.length - 1;
  if (earlier < 1) return { shown: l.slice(0, 1), toggle: null };
  return {
    shown: all ? l : l.slice(0, 1),
    toggle: all
      ? { label: "Show latest only", expanded: true }
      : { label: `Show all versions (${earlier} earlier)`, expanded: false },
  };
}

export function setEntries(list) {
  const empty = !entries.length;
  entries = Array.isArray(list) ? list : [];
  settled = true;
  if (empty && frame?.dialog.open) renderBody();
}
export function getEntries() {
  return entries;
}

async function load() {
  try {
    setEntries(cfg.changelog ? await cfg.changelog() : []);
  } catch {
    setEntries([]);
  }
  return entries;
}

export function loadWhatsNew() {
  pending ??= load().finally(() => {
    pending = null;
  });
  return pending;
}

export function ensureWhatsNew() {}

function makeFrame() {
  const report = cfg.reportButton
    ? cfg.reportButton()
    : reportButtonHtml({ inFoot: false, lang: lang() });
  const close = t("kit.whatsnew.close");
  const html = dialogHtml({
    kind: "panel",
    id: "cl-overlay",
    className: "cl-dlg",
    ids: { h: "cl-title", body: "cl-body" },
    title: t("kit.whatsnew.title"),
    closeLabel: close,
    closeAttrs: { id: "cl-close-btn" },
    report: report || "",
    attrs: report ? null : { "data-dk-report": true },
    actions: [
      {
        label: "",
        type: "button",
        className: "cl-more-btn",
        attrs: {
          id: "cl-more",
          "aria-controls": "cl-body",
          "aria-expanded": "false",
          hidden: true,
        },
      },
      {
        label: t("kit.whatsnew.gotIt"),
        value: "ok",
        kind: "primary",
        className: "cl-got-it",
        attrs: { id: "cl-got-it-btn" },
      },
    ],
  });
  frame = mountDialog(html, { show: false, onClose: closed });
  const d = frame.dialog;
  d.querySelector("#cl-more")?.addEventListener("click", () => {
    showAll = !showAll;
    renderBody();
    const body = document.getElementById("cl-body");
    if (body) body.scrollTop = 0;
  });
  d.addEventListener("click", (e) => {
    if (e.target.closest("#cl-body a[href]") && plainClick(e)) closeWhatsNew();
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      closeWhatsNew();
  });
}

function closed() {
  frame?.dialog.classList.remove("open");
  frame = null;
  if (aside) {
    aside = false;
    return;
  }
  if (cfg.onClose) cfg.onClose(entries[0]?.version ?? null);
  const pip = document.getElementById("v-pip");
  if (pip) pip.style.display = "none";
}

const COPY_ICON =
  '<svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<rect x="4" y="0.5" width="8.5" height="8.5" rx="1.5"/>' +
  '<path d="M8.5 9v2.5a1 1 0 0 1-1 1H1a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h2.5"/>' +
  "</svg>";
const SLACK_ICON =
  '<svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M1 2a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7.5L5 12v-3H2a1 1 0 0 1-1-1V2z"/>' +
  "</svg>";
const CHECK_ICON =
  '<svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<polyline points="2,7 5,10 11,3"/>' +
  "</svg>";

const escHtml = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const INSIDE = /^\/(?![/\\])[^\\<>]*$/;
const code = (s) => s.replace(/`([^`]+)`/g, "<code>$1</code>");
const renderItem = (s, asText) =>
  escHtml(s)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(
      /`[^`]+`|\[([^\]]+)\]\(([^()\s]+)\)(?: \(`([^`]+)`\))?/g,
      (all, label, href, path) => {
        if (label === undefined || !INSIDE.test(href)) return code(all);
        const also = path && path !== href ? ` (<code>${path}</code>)` : "";
        if (asText) return `${code(label)} (<code>${href}</code>)${also}`;
        return `<a href="${href.replace(/"/g, "&quot;")}">${code(label)}</a>${also}`;
      },
    );

const plainClick = (e) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

export function renderBody() {
  const body = document.getElementById("cl-body");
  if (!body) return;
  if (!entries.length) {
    const loading = !settled && cfg.changelog;
    const key = loading ? "kit.dn.loading" : "kit.whatsnew.none";
    body.innerHTML = `<p class="cl-none" role="status">${escT(key)}</p>`;
    return;
  }
  const view = changelogView(entries, showAll);
  body.innerHTML = view.shown
    .map(
      (entry, i) =>
        (i > 0 ? '<hr class="cl-divider">' : "") +
        '<div class="cl-entry">' +
        '<div class="cl-ver-row">' +
        '<h4 class="cl-ver">v' +
        escHtml(entry.version) +
        "</h4>" +
        '<span class="cl-date">' +
        escHtml(entry.date) +
        "</span>" +
        '<div class="cl-copy-group">' +
        '<button class="cl-copy-btn" data-cl-version="' +
        escHtml(entry.version) +
        '" title="' +
        escT("kit.whatsnew.copyMd") +
        '" aria-label="' +
        escT("kit.whatsnew.copyMdX", { v: entry.version }) +
        '">' +
        COPY_ICON +
        "</button>" +
        '<button class="cl-slack-btn" data-cl-version="' +
        escHtml(entry.version) +
        '" title="' +
        escT("kit.whatsnew.copySlack") +
        '" aria-label="' +
        escT("kit.whatsnew.copySlackX", { v: entry.version }) +
        '">' +
        SLACK_ICON +
        "</button>" +
        "</div>" +
        "</div>" +
        (entry.note
          ? '<p class="cl-note">' + renderItem(entry.note) + "</p>"
          : "") +
        Object.entries(entry.sections ?? {})
          .map(
            ([sec, items]) =>
              '<div class="cl-sec">' +
              escHtml(sec) +
              "</div>" +
              '<ul class="cl-items">' +
              items
                .map(
                  (it) =>
                    "<li>" +
                    renderItem(it.text) +
                    (it.sub?.length
                      ? '<ul class="cl-subitems">' +
                        it.sub
                          .map((s) => "<li>" + renderItem(s) + "</li>")
                          .join("") +
                        "</ul>"
                      : "") +
                    "</li>",
                )
                .join("") +
              "</ul>",
          )
          .join("") +
        "</div>",
    )
    .join("");

  const more = document.getElementById("cl-more");
  if (more) {
    more.hidden = !view.toggle;
    if (view.toggle) {
      more.textContent = view.toggle.expanded
        ? t("kit.whatsnew.latest")
        : t("kit.whatsnew.all", { n: entries.length - 1 });
      more.setAttribute("aria-expanded", String(view.toggle.expanded));
    }
  }

  const copyBtn = (sel, icon, title, make, write) =>
    body.querySelectorAll(sel).forEach((btn) => {
      btn.addEventListener("click", async () => {
        const entry = entries.find((e) => e.version === btn.dataset.clVersion);
        if (!entry) return;
        try {
          await write(make(entry));
          btn.innerHTML = CHECK_ICON;
          btn.classList.add("copied");
          setTimeout(() => {
            btn.innerHTML = icon;
            btn.classList.remove("copied");
          }, 2000);
        } catch {
          btn.title = t("kit.whatsnew.copyFailed");
          setTimeout(() => (btn.title = t(title)), 2000);
        }
      });
    });
  copyBtn(
    ".cl-copy-btn",
    COPY_ICON,
    "kit.whatsnew.copyMd",
    (e) => e.raw || buildMarkdown(e),
    copyText,
  );
  copyBtn(
    ".cl-slack-btn",
    SLACK_ICON,
    "kit.whatsnew.copySlack",
    buildRichHtml,
    writeRich,
  );
}

export function copyText(text) {
  if (navigator.clipboard?.writeText)
    return navigator.clipboard.writeText(text);
  return new Promise((resolve, reject) => {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.className = "kit-offscreen";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try {
      document.execCommand("copy")
        ? resolve()
        : reject(new Error("execCommand failed"));
    } catch (e) {
      reject(e);
    } finally {
      document.body.removeChild(ta);
    }
  });
}

function writeRich(html) {
  return new Promise((resolve, reject) => {
    const el = document.createElement("div");
    el.contentEditable = "true";
    el.className = "kit-offscreen";
    el.innerHTML = html;
    document.body.appendChild(el);
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    try {
      document.execCommand("copy")
        ? resolve()
        : reject(new Error("execCommand failed"));
    } catch (e) {
      reject(e);
    } finally {
      sel.removeAllRanges();
      document.body.removeChild(el);
    }
  });
}

export function buildRichHtml(entry) {
  const sections = Object.entries(entry.sections ?? {})
    .map(([sec, items]) => {
      const li = items.flatMap((it) => [
        `<li>${renderItem(it.text, true)}</li>`,
        ...(it.sub ?? []).map((s) => `<li>${renderItem(s, true)}</li>`),
      ]);
      return `<p><strong>${escHtml(sec)}</strong></p><ul>${li.join("")}</ul>`;
    })
    .join("");
  return `<p><strong>v${escHtml(entry.version)} — ${escHtml(entry.date)}</strong></p>${sections}`;
}

export function buildMarkdown(entry) {
  const lines = [`## [${entry.version}] — ${entry.date}`];
  for (const [sec, items] of Object.entries(entry.sections ?? {})) {
    lines.push("", `### ${sec}`, "");
    for (const item of items) {
      lines.push(`- ${item.text}`);
      for (const s of item.sub ?? []) lines.push(`  - ${s}`);
    }
  }
  return lines.join("\n");
}

function otherModal() {
  return [...document.querySelectorAll("dialog[open]")].find(
    (d) => d.id !== "cl-overlay" && d.matches(":modal"),
  );
}

export function openWhatsNew() {
  const other = otherModal();
  if (other) {
    if (!waiting) {
      waiting = true;
      other.addEventListener(
        "close",
        () => {
          if (!waiting) return;
          waiting = false;
          setTimeout(openWhatsNew, 0);
        },
        { once: true },
      );
    }
    return;
  }
  showAll = false;
  if (!settled && cfg.changelog) void loadWhatsNew();
  if (!frame) makeFrame();
  renderBody();
  const d = frame.dialog;
  if (!d.open) {
    const at = openerOf();
    frame.show(
      at && !d.contains(at) ? at : document.getElementById("version-pill"),
    );
    if (!d.open) return;
  }
  d.classList.add("open");
  const body = document.getElementById("cl-body");
  if (body) body.scrollTop = 0;
  document.getElementById("cl-title")?.focus();
}

function stepAside(ask) {
  if (!frame?.dialog.open || ask === frame.dialog) return;
  aside = true;
  waiting = true;
  frame.close("cancel");
  ask.addEventListener(
    "close",
    () => {
      if (!waiting) return;
      waiting = false;
      setTimeout(openWhatsNew, 0);
    },
    { once: true },
  );
}
if (typeof document !== "undefined") onShow(stepAside);

export function closeWhatsNew() {
  waiting = false;
  if (frame?.dialog.open) frame.close("cancel");
  else closed();
}
