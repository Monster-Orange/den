import { formatTitle } from "/kit/time.js";
import { safeLink } from "/bell-links.js";

function noteHtml(n, { tr, esc, noteText, bellAgo }) {
  const link = safeLink(n.link);
  const v = n.msg?.vars ?? {};
  const title = v.kind
    ? tr(v.count === 1 ? "bell.coach.title.one" : "bell.coach.title", v)
    : noteText(n);
  const which =
    v.kind === "denials" && v.n === undefined ? "denials.any" : v.kind;
  const line = v.kind
    ? tr("bell.coach.biggest", { what: tr(`co.pg.title.${which}`, v) })
    : "";
  return (
    `<div class="den-bell-row opens${n.read ? " read" : ""}" data-coach-note data-id="${esc(n.id)}" data-kind="${esc(n.kind)}" data-read="${n.read ? "true" : "false"}">` +
    `<span class="den-dot ${n.read ? "off" : "ok"}" aria-hidden="true"></span>` +
    `<a href="${esc(link)}" data-bell="open"><b>${esc(title)}</b>${line ? `<span class="den-bell-sub">${esc(line)}</span>` : ""}</a>` +
    `<time datetime="${esc(n.at)}" title="${esc(formatTitle(n.at))}">${esc(bellAgo(n.at))}</time>` +
    `<a class="den-btn sm" href="${esc(link)}" data-bell="open" data-coach-open>${esc(tr("bell.coach.open"))}</a>` +
    `</div>`
  );
}

export const coachNotesHtml = (b, words) =>
  (b?.coach ?? []).map((n) => noteHtml(n, words)).join("");

export function coachDot(b, counted) {
  const button = globalThis.document?.getElementById("den-bell");
  if (!button) return;
  let dot = button.querySelector("[data-coach-dot]");
  if (!(b?.coach ?? []).some((n) => !n.read) || counted > 0) {
    dot?.remove();
    return;
  }
  if (dot) return;
  dot = document.createElement("span");
  dot.setAttribute("data-coach-dot", "");
  dot.setAttribute("aria-hidden", "true");
  button.append(dot);
}
