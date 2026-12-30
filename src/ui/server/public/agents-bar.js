import { toolsStale } from "/agent-groups.js";
import { helperBarButtonHtml } from "/agent-helpers.js";
import { SERVER_WS, esc, restartKey, rowOf, st, t } from "/agents-core.js";
import { compactingHtml, compactingTag, cwdText, hubBoundTag, instructionsTag, isStopped, linkTag, mcpStaleTag, modeTagHtml, paneName, projName, reasonCode, rotActionsHtml, rotMessage, rotationOf, rotationWhy, sessionExtra, signInTag, stateText, stateTone, stopReason, stoppedTip, subagentTag, tileHtml, whereTag, wsLinkHtml } from "/agents-rows.js";
import { fullButtonHtml } from "/agents-full-window.js";
import { reconnectHtml } from "/agents-term.js";
import { shownLayout } from "/agents-url.js";
import { barText, jobCount, restartAllHtml } from "/updates/ui/restart-result.js";
import { projectColour } from "/workspace-picker.js";

function apiOnlyTag(r) {
  const names = Array.isArray(st.data?.apiOnly) ? st.data.apiOnly : [];
  if (!names.length || r?.kind !== "agent" || isStopped(r)) return "";
  const list = names.join(", ");
  return r.runtime === "den-claude"
    ? `<span class="tagx" data-api-only title="${esc(t("ag.apiOnlyTip", { names: list }))}">${esc(t("ag.apiOnly", { names: list }))}</span>`
    : `<span class="tagx warn" data-api-only="off" title="${esc(t("ag.apiOnlyOffTip", { names: list }))}">${esc(t("ag.apiOnlyOff"))}</span>`;
}

function toolsBarHtml(rows) {
  const stale = rows.filter((r) => {
    const why = toolsStale(r);
    return why && why !== "restarting" && why !== "queued";
  });
  const run = st.restartRun;
  const wait = st.restartWait?.why === "load" ? st.restartWait : null;
  if (wait)
    return `<div class="agnote" data-note="tools-stale" data-restart-wait="load" data-restart-left="${esc(String(wait.n))}" role="status">${esc(t("rs.load", { n: wait.n }))}</div>`;
  if (stale.length < 2)
    return run
      ? `<div class="agnote" data-note="tools-stale" data-restart-run role="status">${esc(barText(run, jobCount(st.restarts.values()), t))}</div>`
      : "";
  const asked = stale
    .map((r) => st.restarts.get(restartKey(r.workspace, r.agent)))
    .filter(Boolean);
  return (
    `<div class="agnote" data-note="tools-stale"${run ? " data-restart-run" : ""} role="status">${esc(t("rs.bar", { n: stale.length }))} ` +
    (run
      ? `<button type="button" class="den-btn sm" data-act="tools-restart-all" disabled aria-busy="true">${esc(barText(run, jobCount(st.restarts.values()), t))}</button>`
      : `<button type="button" class="den-btn sm" data-act="tools-restart-all">${esc(t("rs.barBtn", { n: stale.length }))}</button>`) +
    restartAllHtml(asked, t) +
    `</div>`
  );
}

function barKey(bar, el) {
  const c = el.closest("button, a, [tabindex]");
  if (!c || !bar.contains(c)) return null;
  if (c.dataset.act) return { act: c.dataset.act };
  const all = Array.from(bar.querySelectorAll("button, a, [tabindex]"));
  return { at: all.indexOf(c) };
}

function barFind(bar, k) {
  if (k.act) return bar.querySelector(`[data-act="${CSS.escape(k.act)}"]`);
  return bar.querySelectorAll("button, a, [tabindex]")[k.at] ?? null;
}

function draftWaitingTag(p) {
  const n = p.draftWaiting ?? 0;
  if (n <= 0) return "";
  return `<span class="tagx" role="status" data-draft-waiting="${n}" title="${esc(t("ag.draftWaitingTip"))}">${esc(t("ag.draftWaiting", { n }))}</span>`;
}

function phoneStatus(r, ws) {
  if (r?.kind !== "agent") return "";
  const attn = isStopped(r)
    ? "stopped"
    : r.waiting && r.waitingWhy !== "input"
      ? "needs"
      : (r.attn ?? "idle");
  return (
    `<span class="phs" data-ph-status data-state-line data-attn="${esc(attn)}" data-ws="${esc(ws)}">` +
    `<i class="phdot" aria-hidden="true"></i>` +
    `<span data-ph-word>${esc(t(`ag.read.status.${attn}`))}</span>` +
    `<span data-ph-lost>${esc(t("ag.read.notConnected"))}</span>` +
    `<span> · ${esc(ws)}</span></span>`
  );
}

function paintBar(p) {
  const r = rowOf(p.id);
  const bar = p.el.querySelector(".bar2");
  const name = r ? paneName(r) : p.label || p.id;
  const ws = r ? r.workspace : p.workspace || "";
  const rest = r
    ? (isStopped(r)
        ? [r.persona, r.agent, r.runtime, cwdText(r)]
        : [r.runtime, sessionExtra(r)]
      )
        .filter(Boolean)
        .join(" · ")
    : "";
  const where =
    (ws ? `<span class="wsn">${wsLinkHtml(ws)}</span>` : "") +
    (rest
      ? `<span class="rt">${ws ? " · " : ""}<span class="rtx">${esc(rest)}</span><span class="phst"> · ${esc(stateText(r.state))}</span></span>`
      : "") +
    phoneStatus(r, ws);
  const tone = r ? stateTone(r) : p.exited ? "off" : "pending";
  const stop =
    r?.kind === "agent" && (r.state === "running" || r.state === "stopping")
      ? `<button type="button" class="den-btn sm" data-act="stop" aria-label="${esc(t("ag.stopName", { id: r.agent }))}">${esc(t("ag.stop"))}</button>`
      : "";
  const closeShell =
    r?.kind === "session" && !r.exited
      ? `<button type="button" class="den-btn sm" data-act="close-shell" title="${esc(t("ag.closeShellTip"))}">${esc(t("ag.closeShell"))}</button>`
      : "";
  const newShell =
    r?.kind === "session"
      ? `<button type="button" class="den-btn sm" data-act="new-shell" title="${esc(t("ag.newShellTip"))}">${esc(t("ag.newShell"))}</button>`
      : "";
  const resume =
    r && isStopped(r) && r.resumable
      ? `<button type="button" class="den-btn sm primary" data-act="resume" aria-label="${esc(t("ag.resumeName", { id: r.agent }))}">${esc(t("ag.resume"))}</button>` +
        (rotationOf(r) === "ready"
          ? `<button type="button" class="den-btn sm" data-act="relaunch" aria-label="${esc(t("ag.relaunchName", { id: r.agent }))}">${esc(t("ag.freshHandoff"))}</button>`
          : "")
      : "";
  const reconnect = reconnectHtml(p);
  const attach =
    !p.lost && !p.exited && !(r && isStopped(r))
      ? `<button type="button" class="den-btn sm" data-act="attach" aria-label="${esc(t("ag.up.attachName", { id: name }))}" title="${esc(t("ag.up.attachTip"))}">${esc(t("ag.up.attach"))}</button>`
      : "";
  const more =
    r?.kind === "agent"
      ? `<button type="button" class="den-btn sm" data-act="more" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(t("ag.more", { id: r.agent }))}" title="${esc(t("ag.more", { id: r.agent }))}">⋯</button>`
      : "";
  const tags =
    (r?.tokenRevoked
      ? `<span class="tagx warn" title="${esc(t("ag.revokedTip"))}">${esc(t("ag.revoked"))}</span>`
      : "") +
    apiOnlyTag(r) +
    compactingTag(r) +
    instructionsTag(r) +
    mcpStaleTag(r, true) +
    modeTagHtml(r, true) +
    whereTag(r, true) +
    linkTag(r) +
    subagentTag(r) +
    signInTag(r) +
    hubBoundTag(r) +
    draftWaitingTag(p);
  const back =
    r?.kind === "agent"
      ? `<button type="button" class="den-btn agback" data-act="back" aria-label="${esc(t("ag.back"))}" title="${esc(t("ag.back"))}">‹</button>`
      : "";
  const html =
    back +
    `<span class="den-dot ${tone}" aria-hidden="true"></span>` +
    (r?.kind === "agent" ? tileHtml(name) : "") +
    `<b>${esc(name)}</b>${where ? '<span class="sep" aria-hidden="true">·</span>' : ""}<span class="where mono" data-pane-where>${where}</span>` +
    (r && isStopped(r)
      ? `<span class="why" data-why title="${esc(stoppedTip(r))}">${esc(stopReason(r))}</span>`
      : "") +
    (tags ? `<span class="agtags" data-tags>${tags}</span>` : "") +
    (r?.kind === "agent" && rotActionsHtml(r)
      ? `<span class="agrot" data-rot-bar title="${esc(rotMessage(r))}"><span class="tagx warn" data-rotation="${rotationOf(r)}" data-rot-reason="${reasonCode(r.rotation)}">${esc(t(rotationOf(r) === "ready" ? "ag.rot.ready" : "ag.rot.due", { why: rotationWhy(r.rotation) }))}</span>${rotActionsHtml(r)}</span>`
      : "") +
    (r?.kind === "agent" && compactingHtml(r, t, { withStop: false })
      ? `<span class="agctx" data-compacting-bar>${compactingHtml(r, t, { withStop: false })}</span>`
      : "") +
    `<span class="x">${r?.kind === "agent" ? helperBarButtonHtml(r) : ""}${reconnect}${attach}${stop}${newShell}${closeShell}${resume}${more}<span class="agfull-report">${window.denShell?.reportButton?.() ?? ""}</span>${fullButtonHtml()}<button type="button" class="den-btn sm" data-act="close" aria-label="${esc(t("ag.detachName", { id: name }))}" title="${esc(t("ag.detach"))}">×</button></span>`;
  if (p.barHtml !== html) {
    const had = bar.contains(document.activeElement)
      ? barKey(bar, document.activeElement)
      : null;
    bar.innerHTML = html;
    p.barHtml = html;
    if (had) barFind(bar, had)?.focus();
  } else {
    for (const b of bar.querySelectorAll("button:disabled")) b.disabled = false;
  }
  const to = p.el.querySelector(".agto");
  if (to) {
    const said = ws
      ? t("ag.to", {
          name,
          ws: ws === SERVER_WS ? t("ag.server") : projName(ws),
        })
      : t("ag.toName", { name });
    if (to.textContent !== said) to.textContent = said;
  }
  const pc = projectColour(st.projects, ws);
  if (pc) {
    if (p.el.dataset.pc !== pc) p.el.dataset.pc = pc;
  } else if (p.el.dataset.pc) delete p.el.dataset.pc;
  const x = bar.querySelector('[data-act="close"]');
  if (x) x.hidden = shownLayout() === "tabs";
}

export { apiOnlyTag, barFind, barKey, draftWaitingTag, paintBar, toolsBarHtml };
