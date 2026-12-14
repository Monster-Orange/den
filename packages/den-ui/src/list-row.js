import { esc, kitT } from "./strings.js";

export const BADGES_SHOWN = 3;

const plain = (html) =>
  String(html ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();

export function listRowHtml(o) {
  const lang = o.lang || "en";
  const badges = (o.badges ?? []).filter((b) => b != null && b !== "");
  const shown = o.badgesShown ?? BADGES_SHOWN;
  const more = badges.length - shown;
  const hidden = badges.slice(shown).map(plain).filter(Boolean).join(", ");
  const moreHtml =
    more > 0
      ? `<span class="den-lrow-more" title="${esc(hidden)}" aria-label="${esc(kitT(lang, "kit.lrow.more", { n: more }))}">+${more}</span>`
      : "";
  const badgeHtml = badges.slice(0, shown).join("") + moreHtml;
  const meta =
    (o.kind ?? "") +
    (o.ref ? `<span class="den-lrow-ref">${esc(o.ref)}</span>` : "") +
    (o.badgesInline ? "" : badgeHtml);
  const title = `<span class="den-lrow-t">${esc(o.title)}</span>`;
  const inner =
    (o.badgesInline && badgeHtml ? `<span class="den-lrow-h">${title}${badgeHtml}</span>` : title) +
    (meta ? `<span class="den-lrow-meta">${meta}</span>` : "") +
    (o.reason ? `<span class="den-lrow-why">${o.reason}</span>` : "") +
    (o.extra ?? "");
  const tag = o.as === "div" ? "div" : "li";
  const attrs = Object.entries(o.attrs ?? {})
    .filter(([k, v]) => /^(data|aria)-[a-z0-9-]+$/.test(k) && v != null && v !== false)
    .map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${esc(v)}"`))
    .join("");
  const body = o.href
    ? `<a class="den-lrow-a" href="${esc(o.href)}" title="${esc(o.title)}">${inner}</a>`
    : `<div class="den-lrow-a" title="${esc(o.title)}">${inner}</div>`;
  return `<${tag} class="den-lrow${o.end ? " den-lrow-has-end" : ""}${o.stack ? " den-lrow-stack" : ""}"${attrs}>${body}${o.end ? `<span class="den-lrow-end">${o.end}</span>` : ""}</${tag}>`;
}

export function listRowsHtml(rows, o = {}) {
  const label = o.label ? ` aria-label="${esc(o.label)}"` : o.labelledBy ? ` aria-labelledby="${esc(o.labelledBy)}"` : "";
  return `<ul class="den-lrows"${label}>${rows.map((r) => listRowHtml({ lang: o.lang, ...r, as: "li" })).join("")}</ul>`;
}
