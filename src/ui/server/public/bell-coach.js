import { icon } from "/kit/icons.js";
import { formatTime, formatTitle } from "/kit/time.js";
import { safeLink } from "/bell-links.js";

const day = (at) => formatTime(at, { style: "date" });

function ranHtml(at, { tr, esc }) {
  const today = day(at) === day(new Date());
  const text = today
    ? tr("bell.coach.today", { time: formatTime(at, { style: "time" }) })
    : formatTime(at, { style: "datetime" });
  return `<time datetime="${esc(at)}" data-today="${today}" title="${esc(formatTitle(at))}">${esc(text)}</time>`;
}

function noteHtml(n, { tr, esc, noteText }) {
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
    `<span data-coach-icon aria-hidden="true">${icon("coach")}</span>` +
    `<a href="${esc(link)}" data-bell="open"><b>${esc(title)}</b>${line ? `<span class="den-bell-sub">${esc(line)}</span>` : ""}${ranHtml(v.ranAt ?? n.at, { tr, esc })}</a>` +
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
