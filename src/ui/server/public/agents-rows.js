import { endedChip } from "/agent-loss.js";
import {
  bandGroup,
  chipHtml,
  markHtml,
  metaHtml,
  needsWhy,
  rowState,
  sinceShort,
  tagHtml,
} from "/agent-bands.js";
import {
  toolsRestartButton,
  toolsRestartHtml,
  staleKind,
  toolsStale,
} from "/agent-groups.js";
import {
  helperBadgeHtml,
  helperCountSaid,
  helperRowsHtml,
  helperToggleHtml,
} from "/agent-helpers.js";
import { listOrderable, orderGroup } from "/agent-order.js";
import {
  CLI,
  SERVER_WS,
  TITLE,
  agd,
  agentPath,
  api,
  esc,
  restartKey,
  rowOf,
  st,
  t,
} from "/agents-core.js";
import { viewWorkspaces, visibleIds } from "/agents-url.js";
import { formatTime, timeHtml } from "/kit/time.js";
import { modeLabel, overrideTips, ownModeLabel } from "/persona-ui.js";
import { heldLine, restartRowHtml } from "/updates/ui/restart-result.js";
import { projectColour, projectLabel } from "/workspace-picker.js";

function stateTone(r) {
  if (r.state === "running") return "";
  if (r.state === "stopping") return "pending";
  if (/^exited \((?!0\))/.test(r.state)) return "bad";
  return "off";
}

function stateText(state) {
  const m = /^exited(?: \((-?\d+)\))?$/.exec(state);
  if (m)
    return m[1] === undefined
      ? t("ag.state.exited")
      : t("ag.state.exitedCode", { code: m[1] });
  return ["running", "stopping", "stopped", "ended", "interrupted"].includes(
    state,
  )
    ? t(`ag.state.${state}`)
    : state;
}

function displayName(r) {
  if (r.kind !== "agent") return r.label;
  return r.displayName || (r.persona ?? r.label);
}

function nameHtml(r) {
  const extra = sessionExtra(r);
  if (r.displayName)
    return `${esc(r.displayName)} <span class="id">${esc([r.persona, r.label, extra].filter(Boolean).join(" · "))}</span>`;
  const id = [r.persona && r.persona !== r.label ? r.label : "", extra]
    .filter(Boolean)
    .join(" · ");
  return `${esc(displayName(r))}${id ? ` <span class="id">${esc(id)}</span>` : ""}`;
}

function sessionExtra(r) {
  const n = r?.kind === "agent" ? (r.sessionTitle ?? "").trim() : "";
  if (!n || n === r.persona || n === paneName(r) || n === displayName(r))
    return "";
  return n;
}

function paneName(r) {
  return r.kind === "agent" ? r.displayName || r.agent || r.label : r.label;
}

export function isStopped(r) {
  return r.kind === "agent" && r.state !== "running" && r.state !== "stopping";
}

export const exitedShell = (r) => r?.kind === "session" && r.exited === true;

export const inStopped = (r) => isStopped(r) || exitedShell(r);

function isToday(iso) {
  const day = formatTime(iso, { style: "date" });
  return !!day && day === formatTime(Date.now(), { style: "date" });
}

function when(iso) {
  return formatTime(iso, { style: isToday(iso) ? "time" : "datetime" });
}

export function stopReason(r) {
  if (r.trustDeclined) return t("ag.why.trustDeclined");
  if (r.restartFailed?.why)
    return t("ag.why.restartFailed", { why: r.restartFailed.why });
  if (r.state === "interrupted")
    return t("ag.why.interrupted", { name: TITLE });
  if (r.state === "stopped" && r.ended?.why === "pr_done")
    return t("ag.why.prDone", {
      prs: r.ended.prs.map((u) => `#${u.split("/").pop()}`).join(", "),
    });
  if (r.state === "stopped")
    return t("ag.why.stopped", { time: when(r.stoppedAt ?? "") }).trim();
  const m = /^exited(?: \((-?\d+)\))?$/.exec(r.state);
  if (m)
    return m[1] === undefined
      ? t("ag.why.exited")
      : t("ag.why.exitedCode", { code: m[1] });
  return stateText(r.state);
}

const REASON_CODE = {
  compactions: "compactions",
  context: "context_size",
  daily: "daily_hour",
  "pr-merged": "pr_merged",
};

function reasonCode(rot) {
  return REASON_CODE[rot?.due] ?? "";
}

function rotationWhy(rot) {
  if (rot.due === "pr-merged") return t("ag.rot.merged");
  if (rot.due === "context") return t("ag.rot.context");
  if (rot.due === "daily") return t("ag.rot.daily");
  return t(
    rot.compactions === 1 ? "ag.rot.compactions.one" : "ag.rot.compactions",
    {
      n: rot.compactions,
    },
  );
}

function wsHref(ws) {
  const nav = window.denShell?.nav?.() ?? [];
  const base = nav.find((n) => n.id === "local-dev")?.href ?? "/local-dev";
  return `${base}?project=${encodeURIComponent(ws)}`;
}

function projName(ws) {
  return projectLabel(st.projects, ws);
}

function pcAttr(ws) {
  const c = projectColour(st.projects, ws);
  return c ? ` data-pc="${esc(c)}"` : "";
}

function tileHtml(name) {
  const ch = [...String(name ?? "").trim()][0] ?? "";
  return ch
    ? `<span class="agtile" data-l="${esc(ch.toLocaleUpperCase())}" aria-hidden="true"></span>`
    : "";
}

function wsLinkHtml(ws) {
  if (ws === SERVER_WS)
    return `<span class="wslink" data-server>${esc(t("ag.server"))}</span>`;
  const name = projName(ws);
  return `<span class="den-pc"${pcAttr(ws)} aria-hidden="true"></span><a class="wslink" href="${esc(wsHref(ws))}" title="${esc(t("ag.goWs", { ws: name }))}">${esc(name)}</a>`;
}

function whereTag(r, button = false) {
  const s = r?.launchd;
  const logout = s === "Aqua" || s === "LoginWindow";
  if (!logout && s !== "Background" && s !== "System") return "";
  const key = logout ? "ag.where.logout" : "ag.where.bg";
  const tip = t(`${key}Tip`, { cli: CLI });
  const cls = `tagx${logout ? " warn" : ""}`;
  const where = logout ? "logout" : "bg";
  return button
    ? `<button type="button" class="${cls}" data-act="where" data-where="${where}" title="${esc(tip)}" aria-label="${esc(`${t(key)}: ${tip}`)}">${logout ? "⚠ " : ""}${esc(t(key))}</button>`
    : `<span class="${cls}" data-where="${where}" title="${esc(tip)}">${logout ? "⚠ " : ""}${esc(t(key))}</span>`;
}

function linkTag(r) {
  if (r?.kind !== "agent" || r.server) return "";
  const project = projName(r.project || r.workspace);
  const path = r.repo ? `${project} › ${r.repo}` : project;
  return (
    `<span class="aglink" data-link><span class="mono">${esc(path)}</span>` +
    (r.repoMissing
      ? `<span class="tagx warn" data-repo-missing>${esc(t("ag.link.missing"))}</span>`
      : "") +
    `<button type="button" class="den-lnk" data-act="link" aria-label="${esc(t("ag.link.changeName", { id: r.agent }))}">${esc(t(r.repoMissing ? "ag.link.relink" : "ag.link.change"))}</button></span>`
  );
}

function subagentTag(r) {
  if (r?.kind !== "agent" || !r.subagentModel) return "";
  const inherit = r.subagentModel === "inherit";
  const model = inherit ? t("ag.subagents.inherit") : r.subagentModel;
  const from = r.subagentModelFrom || "default";
  const tip = inherit
    ? t(`ag.subagents.inheritFrom.${from === "persona" ? "persona" : "org"}`)
    : t(`ag.subagents.from.${from}`, { model });
  return `<span class="tagx" data-subagents="${esc(r.subagentModel)}" title="${esc(tip)}">${esc(t("ag.subagents", { model }))}</span>`;
}

function signInTag(r) {
  if (r?.kind !== "agent" || !r.signIn) return "";
  return `<span class="tagx" data-signin title="${esc(t("ag.signIn.tip", { label: r.signIn }))}">${esc(t("ag.signIn", { label: r.signIn }))}</span>`;
}

function hubBoundTag(r) {
  if (r?.kind !== "agent" || typeof r.hubBound !== "boolean") return "";
  const [word, tip] = r.hubBound
    ? [t("ag.hub.bound"), t("ag.hub.bound.tip")]
    : [t("ag.hub.unbound"), t("ag.hub.unbound.tip")];
  return `<span class="tagx" data-hub-bound="${r.hubBound}" title="${esc(tip)}">${esc(word)}</span>`;
}

function rotationOf(r) {
  if (!r.rotation?.due || r.rotation.onDue === "off") return "";
  return r.rotation.ready ? "ready" : "due";
}

function settingsHref() {
  const nav = window.denShell?.nav?.() ?? [];
  const base = nav.find((n) => n.id === "settings")?.href ?? "/settings";
  return `${base}?q=rotation#agents`;
}

function rotMessage(r) {
  const rot = r.rotation;
  const why = rotationWhy(rot);
  const auto = rot.onDue === "auto" && !rot.fellBack;
  if (rot.waiting > 0)
    return t(rot.waiting === 1 ? "ag.rc.waiting.one" : "ag.rc.waiting", {
      why,
      n: rot.waiting,
    });
  if (rot.relaunchWanted && !rot.ready) return t("ag.rc.wanted", { why });
  if (auto && !isStopped(r))
    return t(rot.ready ? "ag.rc.autoReady" : "ag.rc.autoAsk", { why });
  if (rot.fellBack && !rot.ready)
    return t(
      rot.handoff === "invalid" ? "ag.rc.fellBackBad" : "ag.rc.fellBack",
      { why },
    );
  return t(
    rot.ready
      ? "ag.rc.ready"
      : rot.handoff === "invalid"
        ? "ag.rc.bad"
        : "ag.rc.missing",
    { why },
  );
}

function queuedStep(r) {
  const rot = r.rotation;
  if (r.handoffQueued) return "waiting";
  if (!rot?.relaunchWanted || rot.onDue === "off") return "";
  return rot.ready ? "relaunching" : "writing";
}

function queuedActionsHtml(r) {
  const id = r.agent;
  const relaunches = r.handoffQueued?.relaunch ?? true;
  const now = relaunches
    ? `<button type="button" class="lnk" data-act="relaunch" aria-label="${esc(t("ag.relaunchName", { id }))}">${esc(t("ag.hq.now"))}</button>`
    : "";
  const cancel = r.handoffQueued
    ? `<button type="button" class="lnk" data-act="hq-cancel" aria-label="${esc(t("ag.hq.cancelName", { id }))}">${esc(t("ag.hq.cancel"))}</button>`
    : "";
  return now + cancel;
}

function queuedHandoffHtml(r) {
  const step = queuedStep(r);
  if (!step) return "";
  const relaunches = r.handoffQueued?.relaunch ?? true;
  const steps = relaunches
    ? ["waiting", "writing", "relaunching", "back"]
    : ["waiting", "writing"];
  const list = steps
    .map(
      (s) =>
        `<li data-step="${s}"${s === step ? ' aria-current="step"' : ""}>${esc(t(`ag.hq.step.${s}`))}</li>`,
    )
    .join("");
  return (
    `<span class="agcant" data-handoff-queued data-hq-step="${step}">${esc(
      t(relaunches ? "ag.hq.line" : "ag.hq.lineWrite", {
        name: displayName(r),
      }),
    )}</span>` +
    `<ol class="aghq">${list}</ol>` +
    queuedActionsHtml(r)
  );
}

function rotActionsHtml(r) {
  const rot = r.rotation;
  if (queuedStep(r)) return queuedActionsHtml(r);
  if (!rot?.due || rot.onDue === "off") return "";
  const id = r.agent;
  const now =
    isStopped(r) && r.resumable
      ? ""
      : `<button type="button" class="den-btn sm primary" data-act="relaunch" aria-label="${esc(t("ag.relaunchName", { id }))}">${esc(t("ag.relaunch"))}</button>`;
  const write =
    !isStopped(r) && !rot.ready && !rot.relaunchWanted
      ? `<button type="button" class="den-btn sm" data-act="rot-write" aria-label="${esc(t("ag.rc.writeName", { id }))}">${esc(t("ag.rc.write"))}</button>`
      : "";
  const keep = `<button type="button" class="den-btn sm" data-act="rot-keep" aria-label="${esc(t("ag.rc.keepName", { id }))}">${esc(t("ag.rc.keep"))}</button>`;
  const never = `<label class="agnever"><input type="checkbox" data-rot-never> ${esc(t("ag.rc.never"))}</label>`;
  const settings = `<a class="lnk" data-rot-settings href="${esc(settingsHref())}">${esc(t("ag.rc.settings"))}</a>`;
  return now + write + keep + never + settings;
}

function rotLimitsHtml(rot) {
  const context = rot.afterContextTokens
    ? `<span class="agcant agfrom" data-rot-context="${rot.afterContextTokens}">${esc(t("ag.rc.atContext", { n: rot.afterContextTokens }))}</span>`
    : "";
  const daily =
    rot.dailyHour === undefined
      ? ""
      : `<span class="agcant agfrom" data-rot-daily="${rot.dailyHour}">${esc(t("ag.rc.atHour", { h: rot.dailyHour }))}</span>`;
  return context + daily;
}

function rotFromText(rot) {
  if (!rot?.from) return "";
  return t(
    rot.after === 0
      ? "ag.rc.fromNever"
      : rot.after === 1
        ? "ag.rc.from.one"
        : "ag.rc.from",
    {
      n: rot.after,
      src: rot.from.after_compactions,
      mode: t(`ag.rc.mode.${rot.onDue}`),
      src2: rot.from.on_due,
    },
  );
}

export async function cancelQueued(r, button, refresh) {
  await window.denShell.busyAction(
    "cancel-handoff",
    (headers) =>
      api("POST", agentPath(r, "handoff"), { cancel: true }, { headers }),
    { button, vars: { name: r.agent } },
  );
  await refresh();
}

function rotCalloutHtml(r) {
  if (queuedStep(r)) return "";
  const acts = rotActionsHtml(r);
  if (!acts) return "";
  const from = rotFromText(r.rotation);
  return (
    `<span class="agcant" data-rot-msg data-handoff="${esc(r.rotation.handoff)}">${esc(rotMessage(r))}</span>` +
    (from
      ? `<span class="agcant agfrom" data-rot-from data-compaction="${r.rotation.after === 0 ? "off" : "on"}">${esc(from)}</span>`
      : "") +
    rotLimitsHtml(r.rotation) +
    acts
  );
}

function whenShort(iso) {
  return timeHtml(iso, { style: isToday(iso) ? "time" : "date" });
}

function stoppedChip(r) {
  const ended = endedChip(r);
  if (ended) return t(ended);
  if (r.state === "interrupted") return t("ag.chip.interrupted");
  if (/^exited\b/.test(r.state)) return t("ag.chip.exited");
  return t("ag.chip.stopped");
}

function stoppedTip(r) {
  const who = [r.persona, r.agent].filter(Boolean).join(" · ");
  const meta = [r.runtime, cwdText(r)].filter(Boolean).join(" · ");
  const cant =
    !r.resumable && r.noResume
      ? r.noResume.startsWith(`${r.runtime} `)
        ? t("ag.noResume", { runtime: r.runtime })
        : r.noResume
      : "";
  return [who, meta, stopReason(r), cant].filter(Boolean).join("\n");
}

function stoppedBodyHtml(r, wsTag) {
  const open = st.open.includes(r.id);
  const name = displayName(r);
  const label = r.displayName || r.agent || name;
  const who = esc(r.agent);
  const rot = rotationOf(r);
  const callout = rotCalloutHtml(r);
  const at = whenShort(r.stoppedAt ?? r.endedAt ?? "");
  const chip =
    rot === "ready"
      ? t("ag.rot.ready", { why: rotationWhy(r.rotation) })
      : stoppedChip(r);
  const first = r.resumable
    ? `<button type="button" class="den-btn sm primary" data-act="resume" aria-label="${esc(t("ag.resumeName", { id: r.agent }))}">${esc(t("ag.resume"))}</button>` +
      (rotationOf(r) === "ready"
        ? `<button type="button" class="den-btn sm" data-act="relaunch" aria-label="${esc(t("ag.relaunchName", { id: r.agent }))}">${esc(t("ag.freshHandoff"))}</button>`
        : "")
    : `<button type="button" class="den-btn sm" data-act="fresh" aria-label="${esc(t("ag.freshName", { id: r.agent }))}">${esc(t("ag.fresh"))}</button>`;
  const more = `<button type="button" class="den-btn sm" data-act="row-more" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(t("ag.more", { id: r.agent }))}" title="${esc(t("ag.more", { id: r.agent }))}">⋯</button>`;
  return (
    `<div class="agst agst1" data-agent="${who}" data-state="${esc(r.state)}" data-ws="${esc(r.workspace)}"${rot ? ` data-rotation="${rot}"` : ""}${pcAttr(r.workspace)}>` +
    `<button type="button" class="agr" data-id="${esc(r.id)}" data-kind="agent" data-state="${esc(r.state)}"${pcAttr(r.workspace)} data-details=""` +
    ` aria-haspopup="dialog" aria-expanded="${agd.r?.id === r.id}"` +
    ` title="${esc(stoppedTip(r))}"` +
    ` aria-label="${esc(t("ag.det.label", { id: `${r.workspace} / ${name}` }))}">` +
    gripHtml(r) +
    `<span class="den-dot ${stateTone(r)} hollow" aria-hidden="true"></span>` +
    `<span class="nm" data-name>${tileHtml(label)}${esc(label)}${wsTag ? ` <span class="id">${esc(r.workspace)}</span>` : ""}</span>` +
    `</button>` +
    `<span class="agacts"><span class="stchip" data-chip title="${esc(chip)}">${esc(chip)}</span>${at ? `<span class="when" data-when>${at}</span>` : ""}${first}${more}</span>` +
    (callout ? `<div class="agcallout">${callout}</div>` : "") +
    (compactingHtml(r)
      ? `<div class="agcallout">${compactingHtml(r)}</div>`
      : "") +
    hubWorkHtml(r) +
    `</div>`
  );
}

function exitedShellHtml(r, wsTag = false) {
  const label = r.label || r.name;
  return (
    `<div class="agst agst1" data-shell="${esc(r.id)}" data-state="${esc(r.state)}" data-ws="${esc(r.workspace)}">` +
    `<button type="button" class="agr" data-id="${esc(r.id)}" data-kind="session" data-state="${esc(r.state)}"${pcAttr(r.workspace)}` +
    ` aria-label="${esc(t("ag.openName", { id: `${r.workspace} / ${label}` }))}">` +
    `<span class="den-dot ${stateTone(r)} hollow" aria-hidden="true"></span>` +
    `<span class="nm">${tileHtml(label)}${esc(label)}${wsTag ? ` <span class="id">${esc(r.workspace)}</span>` : ""}</span>` +
    `<span class="stchip">${esc(stoppedChip(r))}</span>` +
    `</button>` +
    `<span class="agacts"><button type="button" class="den-btn sm" data-act="remove-shell" aria-label="${esc(t("ag.removeShell", { id: label }))}">${esc(t("ag.remove"))}</button></span>` +
    `</div>`
  );
}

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

function sizeText(bytes) {
  return bytes < 1024 ? `${bytes} B` : `${Math.round(bytes / 1024)} KB`;
}

export function instructionsTag(r, tr = t) {
  const i = r?.kind === "agent" ? r.instructions : null;
  if (!i) return "";
  const tip = tr("ag.ins.tip", {
    size: sizeText(i.totalBytes),
    share: i.sharePercent,
    path: i.largest?.path ?? "",
    big: sizeText(i.largest?.bytes ?? 0),
  });
  return `<span class="tagx warn" data-instructions title="${esc(tip)}">${esc(tr("ag.ins.tag"))}</span>`;
}

export function compactingTag(r, tr = t) {
  const c = r?.kind === "agent" ? r.compacting : null;
  if (!c?.active) return "";
  return `<span class="tagx warn" data-compacting title="${esc(tr("ag.ctx.looping", { n: c.count }))}">${esc(tr("ag.ctx.tag"))}</span>`;
}

export function compactingHtml(r, tr = t, { withStop = true } = {}) {
  const c = r?.kind === "agent" ? r.compacting : null;
  if (!c || !(c.active || c.paused)) return "";
  const i = r.instructions;
  const cause = i
    ? tr("ag.ctx.causeFiles", {
        size: sizeText(i.totalBytes),
        share: i.sharePercent,
        path: i.largest?.path ?? "",
        big: sizeText(i.largest?.bytes ?? 0),
      })
    : tr("ag.ctx.causeOther");
  const said = [
    c.active ? tr("ag.ctx.looping", { n: c.count }) : "",
    c.active ? cause : "",
    c.paused ? tr("ag.ctx.held") : "",
  ]
    .filter(Boolean)
    .join(" ");
  const stop =
    withStop && c.active && (r.state === "running" || r.state === "stopping")
      ? `<button type="button" class="den-btn sm" data-act="stop" aria-label="${esc(tr("ag.stopName", { id: r.agent }))}">${esc(tr("ag.stop"))}</button>`
      : "";
  const clear = `<button type="button" class="den-btn sm" data-act="ctx-clear" aria-label="${esc(tr("ag.ctx.clearName", { id: r.agent }))}">${esc(tr(c.paused ? "ag.ctx.clearHeld" : "ag.ctx.clear"))}</button>`;
  return (
    `<span class="agcant" data-compacting-msg>${esc(said)}</span>` +
    stop +
    clear
  );
}

function waitingText(r) {
  const k = r.waitingWhy ? `ag.waiting.${r.waitingWhy}` : "";
  const s = k ? t(k) : "";
  return s && s !== k ? s : t("ag.waiting");
}

function seenMap() {
  const out = new Map(st.seenNow);
  if (typeof document !== "undefined" && document.visibilityState !== "hidden")
    for (const id of visibleIds()) {
      const r = rowOf(id);
      if (r?.attn === "done") out.set(id, r.attnSince);
    }
  return out;
}

function markOpened(id) {
  const r = rowOf(id);
  if (!r || r.kind !== "agent") return;
  if (r.attn === "done") st.seenNow.set(id, r.attnSince);
  sayLooking([r.agent]);
}

const LOOKING_MAX = 16;

function sayLooking(agents, opts) {
  // busy-ok: a background ping while the tab is looked at; no button
  for (let i = 0; i < agents.length; i += LOOKING_MAX)
    void api(
      "POST",
      "/api/notifications/looking",
      { agents: agents.slice(i, i + LOOKING_MAX) },
      opts,
    ).catch(() => {});
}

function allProjects() {
  return viewWorkspaces().length > 1;
}

function attnParts(r, attn) {
  const ago = (iso) =>
    iso && Number.isFinite(Date.parse(iso))
      ? formatTime(iso, { style: "relative" })
      : "";
  if (r.kind !== "agent") return { detail: cwdText(r) };
  if (attn === "needs") {
    const w = needsWhy(r);
    return {
      detail: w && !w.startsWith("ag.whyLong.") ? w : waitingText(r),
      time: r.attnSince ? sinceShort(r.attnSince) : "",
    };
  }
  if (attn === "done")
    return {
      detail: r.attnSince
        ? t("ag.meta.finished", { ago: ago(r.attnSince) })
        : "",
    };
  if (attn === "working")
    return { detail: r.attnSince ? sinceShort(r.attnSince) : "" };
  if (r.attn === "done") return { detail: t("ag.meta.seen") };
  return { detail: r.attnSince ? ago(r.attnSince) : cwdText(r) };
}

function keepsTag(r) {
  if (!r.keeps?.length) return "";
  const why = r.keeps.map((k) => t(`ag.keep.why.${k}`)).join(", ");
  return `<span class="tagx" data-keeps="${esc(r.keeps.join(" "))}">${esc(t("ag.keep.tag", { why }))}</span>`;
}

const sortRow = (r, html) =>
  listOrderable(r, SERVER_WS, st.by === "mine")
    ? `<div data-sort-row="${esc(r.agent)}" data-sort-ws="${esc(r.workspace)}">${html}</div>`
    : html;

const rowHtml = (r) =>
  isStopped(r) ? stoppedHtml(r) : sortRow(r, runningHtml(r));

const stoppedHtml = (r, wsTag = false) => sortRow(r, stoppedBodyHtml(r, wsTag));

function runningHtml(r) {
  const open = st.open.includes(r.id);
  const nm =
    r.kind === "agent"
      ? nameHtml(r)
      : `${esc(r.label)} <span class="sbdg">${esc(t("ag.session"))}</span>`;
  const seen = seenMap();
  const attn = rowState(r, seen);
  const right = chipHtml(r, seen);
  const meta = metaHtml(attnParts(r, attn));
  const ptag = tagHtml(r, {
    all: allProjects(),
    name: projName,
    pc: (ws) => projectColour(st.projects, ws),
  });
  const chip = r.kind === "agent" ? helperBadgeHtml(r) : "";
  const said = r.kind === "agent" ? helperCountSaid(r) : "";
  const rot = rotationOf(r);
  const rotTag = rot
    ? `<span class="tagx warn" data-rotation="${rot}" data-rot-reason="${reasonCode(r.rotation)}">${esc(
        t(rot === "ready" ? "ag.rot.ready" : "ag.rot.due", {
          why: rotationWhy(r.rotation),
        }),
      )}</span>`
    : "";
  const revokedTag = r.tokenRevoked
    ? `<span class="tagx warn" title="${esc(t("ag.revokedTip"))}">${esc(t("ag.revoked"))}</span>`
    : "";
  const mTag = mcpStaleTag(r, false);
  const gateText =
    r.kind === "agent" ? (st.gate?.tagFor(`agent:${r.agent}`) ?? "") : "";
  const gateTag = gateText
    ? `<span class="tagx" data-gate-tag>${esc(gateText)}</span>`
    : "";
  const ctxTags = compactingTag(r) + instructionsTag(r) + keepsTag(r);
  const tags =
    rotTag || revokedTag || mTag || gateTag || ctxTags
      ? `<span class="agtags">${ctxTags}${revokedTag}${mTag}${gateTag}${rotTag}</span>`
      : "";
  const tip = cardTip(r);
  const button =
    `<button type="button" class="agr" data-id="${esc(r.id)}" data-kind="${esc(r.kind)}" data-state="${esc(r.state)}" data-ws="${esc(r.workspace)}"${pcAttr(r.workspace)}` +
    ` aria-pressed="${open}"${open && r.id === st.cur ? ' aria-current="true"' : ""}${r.attachable ? "" : ' aria-disabled="true"'}` +
    ` data-attn="${attn}"${tip.attrs}${tip.title ? ` title="${esc(tip.title)}"` : ""}` +
    ` aria-label="${esc(t("ag.openName", { id: `${r.workspace} / ${displayName(r)}` }) + ` · ${t(`ag.chip.${attn}`)}` + (said ? ` · ${said}` : ""))}">` +
    gripHtml(r) +
    markHtml(attn) +
    `<span class="nm" data-name>${tileHtml(r.kind === "agent" ? displayName(r) : r.label)}${nm}</span>${right}` +
    (chip
      ? `<span class="agl2">${chip}${meta || ptag ? `<span class="meta" data-meta>${ptag}${meta}</span>` : ""}</span>`
      : meta || ptag
        ? `<span class="meta" data-meta>${ptag}${meta}</span>`
        : "") +
    tags +
    (attn ? `<span class="agchev" data-chev aria-hidden="true">›</span>` : "") +
    `</button>`;
  const callout =
    r.kind === "agent"
      ? rotCalloutHtml(r) +
        queuedHandoffHtml(r) +
        modeApplyHtml(r) +
        restartAnswerHtml(r) +
        compactingHtml(r)
      : "";
  const hOpen = r.kind === "agent" && st.helpersOpen.has(helperKey(r));
  const helpers =
    r.kind === "agent" ? helperRowsHtml(r, hOpen, st.helpersShown) : "";
  const toggle = r.kind === "agent" ? helperToggleHtml(r, hOpen) : "";
  const inner = toggle ? `<div class="agrw">${button}${toggle}</div>` : button;
  const row =
    r.kind === "agent"
      ? `<div class="agrm" data-agent="${esc(r.agent)}" data-ws="${esc(r.workspace)}">${inner}${rowMoreHtml(r)}</div>`
      : inner;
  const hub = hubWorkHtml(r);
  if (!callout) return row + hub + helpers;
  return (
    `<div class="agst" data-agent="${esc(r.agent)}" data-state="${esc(r.state)}" data-ws="${esc(r.workspace)}"${rot ? ` data-rotation="${rot}"` : ""}>` +
    row +
    `<div class="agacts">${callout}</div>` +
    hub +
    `</div>` +
    helpers
  );
}

function cardTip(r) {
  if (r.kind !== "agent") return { attrs: "", title: "" };
  const runtime = r.runtimeLabel || r.runtime || "";
  const lines = [];
  let attrs = "";
  if (runtime) {
    lines.push(runtime);
    attrs += ` data-tip-runtime="${esc(r.runtime || runtime)}"`;
  }
  if (r.mode) {
    lines.push(modeLabel(r));
    attrs += ` data-tip-mode="${esc(r.mode)}" data-tip-source="${esc(r.modeOwn ? "own" : (r.modeSource ?? ""))}"`;
    if (r.modeOwn && r.modeFollowed)
      attrs += ` data-tip-followed="${esc(r.modeFollowed)}"`;
  }
  const s = r.launchd;
  const logout = s === "Aqua" || s === "LoginWindow";
  if (logout || s === "Background" || s === "System") {
    lines.push(
      `${logout ? "⚠ " : ""}${t(logout ? "ag.where.logout" : "ag.where.bg")}`,
    );
    attrs += ` data-tip-where="${logout ? "logout" : "bg"}"`;
  }
  const tips = overrideTips(r);
  if (tips.length) {
    lines.push(...tips.map(([, label]) => label));
    attrs += ` data-tip-ov="${tips.map(([k]) => k).join(" ")}"`;
  }
  return { attrs, title: lines.join("\n") };
}

const rowMoreHtml = (r) =>
  `<button type="button" class="den-btn sm agmore" data-act="row-more" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(t("ag.more", { id: r.agent }))}" title="${esc(t("ag.more", { id: r.agent }))}">⋯</button>`;

const helperKey = (r) => `${r.workspace}\0${r.agent}`;

function mcpStaleTag(r, withButton) {
  const state = toolsStale(r);
  const why = state === "queued" ? staleKind(r) : state;
  if (!why) return "";
  if (why === "restarting")
    return `<span class="tagx warn" data-tools-restarting="1" title="${esc(t("ag.mcp.reloadingTip"))}">${esc(t("ag.mcp.reloading"))}</span>`;
  let tag;
  if (why === "failed") {
    const fx = r.mcpFailed[0];
    const tip = t("ag.mcp.failedTip", { error: String(fx?.error ?? "") });
    tag = `<span class="tagx warn" data-mcp-failed="${esc(String(fx?.server ?? ""))}" title="${esc(tip)}">${esc(t("ag.mcp.failed"))}</span>`;
  } else if (why === "den") {
    const v = {
      from: String(r.mcpStale.den.from),
      to: String(r.mcpStale.den.to),
    };
    tag = `<span class="tagx warn" data-mcp-stale="den" title="${esc(t("ag.mcp.denTip", v))}">${esc(t("ag.mcp.den", v))}</span>`;
  } else {
    tag = `<span class="tagx warn" data-mcp-stale="${why}" title="${esc(t(`ag.mcp.${why}Tip`))}">${esc(t(`ag.mcp.${why}`))}</span>`;
  }
  if (!withButton || state === "queued") return tag;
  return `<span class="agstale">${tag}${toolsRestartButton(r, t)}</span>`;
}

export function modeDriftOf(r) {
  if (r?.kind !== "agent" || isStopped(r) || !r.mode || !r.modeRunning)
    return null;
  return r.mode === r.modeRunning
    ? null
    : { want: r.mode, running: r.modeRunning };
}

const modeName = (m) => t(`pm.name.${m}`);

export function modeTagHtml(r, withButton) {
  if (r?.kind !== "agent" || isStopped(r) || !r.mode) return "";
  const d = modeDriftOf(r);
  const own = ownModeLabel(r);
  const src = r.modeSource ? ` data-mode-source="${esc(r.modeSource)}"` : "";
  if (!d)
    return `<span class="tagx${r.mode === "all" || own ? " warn" : ""}" data-mode="${esc(r.mode)}"${src}${own ? ' data-mode-own="1"' : ""}>${esc(modeLabel(r))}</span>`;
  const tag = `<span class="tagx warn" data-mode-drift="${esc(d.want)}">${esc(t("ag.mode.drift", { want: modeName(d.want), running: modeName(d.running) }))}</span>`;
  return withButton
    ? `<span class="agmode">${tag}${modeApplyHtml(r)}</span>`
    : tag;
}

function modeApplyHtml(r) {
  if (!modeDriftOf(r)) return "";
  return `<button type="button" class="den-btn sm primary" data-act="mode-apply" aria-label="${esc(t("ag.mode.applyName", { id: r.agent }))}">${esc(t("ag.mode.apply"))}</button>`;
}

function restartAnswerHtml(r) {
  const k = restartKey(r.workspace, r.agent);
  const a = st.restarts.get(k);
  const why = toolsStale(r);
  if (a && !r.restartQueued && (!why || why === "restarting") && a.state !== "failed")
    return st.restarts.delete(k) && toolsRestartHtml(r, t);
  const idle = rowState(r, seenMap()) === "idle" && r.activity !== "working";
  const line = heldLine(r, a, idle);
  return line ? restartRowHtml(line, t) : toolsRestartHtml(r, t);
}

const groupOf = (r) =>
  inStopped(r)
    ? orderGroup(st.data?.sessions ?? [], r, inStopped)
    : bandGroup(
        (st.data?.sessions ?? []).filter((s) => !inStopped(s)),
        r,
        { seenNow: seenMap() },
      );

const gripHtml = (r) =>
  st.by !== "group" &&
  listOrderable(r, SERVER_WS, st.by === "mine") &&
  (r.pinned || st.by === "mine" || inStopped(r) || groupOf(r).length > 0)
    ? `<span class="agrip" data-grip="" role="img" aria-label="${esc(t("ag.ord.gripOne", { id: displayName(r) }))}" title="${esc(t("ag.ord.grip"))}">⠿</span>`
    : "";

function cwdText(r) {
  return r.outside && r.cwd ? t("ag.outside", { folder: r.cwd }) : r.cwd;
}

export {
  allProjects,
  attnParts,
  cwdText,
  displayName,
  exitedShellHtml,
  gripHtml,
  groupOf,
  helperKey,
  hubBoundTag,
  isToday,
  linkTag,
  markOpened,
  mcpStaleTag,
  modeApplyHtml,
  modeName,
  nameHtml,
  paneName,
  pcAttr,
  projName,
  restartAnswerHtml,
  rotActionsHtml,
  rotCalloutHtml,
  rotFromText,
  rotMessage,
  reasonCode,
  rotationOf,
  rotationWhy,
  rowHtml,
  sayLooking,
  seenMap,
  sessionExtra,
  settingsHref,
  signInTag,
  sizeText,
  stateText,
  stateTone,
  stoppedChip,
  stoppedHtml,
  stoppedTip,
  subagentTag,
  tileHtml,
  waitingText,
  when,
  whenShort,
  whereTag,
  wsHref,
  wsLinkHtml,
};
