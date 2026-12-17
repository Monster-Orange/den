import { esc, t } from "/agents-core.js";

const HELD_KEYS = {
  not_at_prompt: "ag.hub.notAtPrompt",
  permission: "ag.hub.permission",
};

function agentHref(r) {
  return `/agents?project=${encodeURIComponent(r.workspace)}&agent=${encodeURIComponent(r.agent)}`;
}

export function hubWorkHtml(r, tr = t) {
  const w = r?.kind === "agent" ? r.hubWork : null;
  if (!w || !(w.working > 0 || w.queued > 0)) return "";
  const n = w.working > 0 ? w.working : w.queued;
  const key = w.working > 0 ? "ag.hub.working" : "ag.hub.queued";
  const url =
    typeof w.url === "string" && /^https?:\/\//.test(w.url) ? w.url : "";
  const art = w.artifact
    ? url
      ? ` · <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(w.artifact)}</a>`
      : ` · ${esc(w.artifact)}`
    : "";
  const why =
    w.working > 0 || !HELD_KEYS[w.held]
      ? ""
      : w.held === "permission"
        ? ` · <span data-held="permission">${esc(tr(HELD_KEYS.permission))} <a href="${esc(agentHref(r))}">${esc(tr("ag.hub.allow"))}</a></span>`
        : ` · <span data-held="${w.held}">${esc(tr(HELD_KEYS[w.held]))}</span>`;
  return (
    `<div class="aghub" data-hubwork="${w.working > 0 ? "working" : "queued"}">` +
    `<span class="den-dot ${w.working > 0 ? "ok" : "warn"}" aria-hidden="true"></span> ` +
    `${esc(tr(key, { n }))}${art}${why}</div>`
  );
}
