import { esc } from "./strings.js";
import { buttonClass } from "./button.js";

const NEW_TAB = ' target="_blank" rel="noopener noreferrer"';

function httpUrl(v) {
  if (typeof v !== "string") return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? v : null;
  } catch {
    return null;
  }
}

export function groupHeaderHtml({
  name,
  slug,
  href,
  openLabel,
  lead,
  count,
  action,
} = {}) {
  const open = httpUrl(href);
  const nm = open
    ? '<a class="den-grph-name" href="' +
      esc(open) +
      '"' +
      NEW_TAB +
      (openLabel ? ' title="' + esc(openLabel) + '"' : "") +
      ">" +
      esc(name) +
      "</a>"
    : '<span class="den-grph-name">' + esc(name) + "</span>";
  const ld = lead
    ? '<span class="den-grph-lead" data-lead><span class="den-grph-mark" aria-hidden="true">★</span>' +
      esc(lead) +
      "</span>"
    : "";
  const n =
    typeof count === "number"
      ? '<span class="den-grph-n">' + esc(count) + "</span>"
      : "";
  const go = action && httpUrl(action.href);
  const act = go
    ? '<a class="' +
      buttonClass("secondary", "sm") +
      ' den-grph-act" href="' +
      esc(go) +
      '"' +
      NEW_TAB +
      (action.name ? ' aria-label="' + esc(action.name) + '"' : "") +
      ">" +
      esc(action.label) +
      "</a>"
    : "";
  return (
    '<div class="den-grph"' +
    (slug ? ' data-group="' + esc(slug) + '"' : "") +
    ">" +
    '<span class="den-grph-t">' +
    nm +
    ld +
    "</span>" +
    '<span class="den-grph-r">' +
    act +
    n +
    "</span></div>"
  );
}
