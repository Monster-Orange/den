import { attnSub, bandsOf, byNeed, needsCount } from "/agent-bands.js";
import {
  neverStarted,
  offersStart,
  splitThisDen,
  thisDenHtml,
} from "/agent-this-den.js";
import { setPhoneNeeds } from "/phone-bar.js";
import { groupsLineHtml, groupsOffered, groupsViewHtml, viewSwitchHtml } from "/agent-groups.js";
import { toolsBarHtml } from "/agents-bar.js";
import { CLI, SERVER_WS, TITLE, esc, rowOf, st, t } from "/agents-core.js";
import { FOLLOW_FOR_MS, refresh } from "/agents-data.js";
import { closePane } from "/agents-panes.js";
import { inMyOrder, splitPinned } from "/agents-pins.js";
import { removeAllButtonHtml } from "/agents-remove-all.js";
import { exitedShell, exitedShellHtml, inStopped, isStopped, pcAttr, projName, rowHtml, seenMap, stoppedHtml, wsLinkHtml } from "/agents-rows.js";
import { agoPlain } from "/agents-start-dialog.js";
import { PAGE, phone, pickedWorkspace, shellUsed, shownLayout, urlWorkspace, viewWorkspaces, writeUrl } from "/agents-url.js";
import { belongsOn, movedNoteHtml, terminalGroups, terminalRowHtml, terminalsCountText } from "/terminals-list.js";
import { focusBack, refindKey } from "/transcript-view.js";

function placeHelperToggles(root) {
  for (const w of root.querySelectorAll(".agrw")) {
    const ph = w.querySelector(".agr-hp-ph");
    const b = w.querySelector(":scope > .agr-hpb");
    if (!ph || !b) continue;
    const a = w.getBoundingClientRect();
    const r = ph.getBoundingClientRect();
    b.style.left = `${Math.round(r.left - a.left)}px`;
    b.style.top = `${Math.round(r.top - a.top)}px`;
  }
}

function listFocusKey(el) {
  const key = refindKey(el);
  if (key) return key;
  const q = (v) => CSS.escape(String(v ?? ""));
  if (el.matches("[data-by-switch] button[data-by]"))
    return `#agl [data-by-switch] button[data-by="${q(el.dataset.by)}"]`;
  if (el.matches(".agr-hpb[data-agent]"))
    return `#agl .agr-hpb[data-agent="${q(el.dataset.agent)}"][data-ws="${q(el.dataset.ws)}"]`;
  if (el.matches("button.agr[data-id]"))
    return `#agl button.agr[data-id="${q(el.dataset.id)}"]`;
  if (el.matches("[data-act]")) {
    const row = el.closest(".agst[data-agent], .agrm[data-agent]");
    const cls = row?.classList.contains("agrm") ? "agrm" : "agst";
    const act = `[data-act="${q(el.dataset.act)}"]`;
    return row
      ? `#agl .${cls}[data-agent="${q(row.dataset.agent)}"][data-ws="${q(row.dataset.ws)}"] ${act}`
      : `#agl ${act}`;
  }
  return "";
}

function setList(el, html) {
  if (st.drag) return;
  if (el.denHtml === html) return;
  el.denHtml = html;
  const had = el.contains(document.activeElement)
    ? document.activeElement
    : null;
  const key = had ? listFocusKey(had) : "";
  el.innerHTML = html;
  placeHelperToggles(el);
  if (had?.matches("[data-by-switch] button[data-by]"))
    el.querySelector(key)?.focus({ preventScroll: true });
  else if (had) focusBack(had, key);
}

function paintList() {
  const el = st.root.querySelector("#agl");
  el.removeAttribute("aria-busy");
  const notes = [];
  if (st.signedOut || st.data?.io?.allowed === false)
    notes.push(
      `<div class="signin" data-note="signin">${esc(t("ag.signin", { cli: CLI }))}</div>`,
    );
  else if (st.data && st.data.backend?.available === false)
    notes.push(
      `<div class="agnote" data-note="backend">${esc(t("ag.noBackend", { cli: CLI }))}</div>`,
    );
  if (st.hostDown)
    notes.push(
      `<div class="agnote" data-note="host" role="status">${esc(t("ag.hostDown"))}</div>`,
    );
  if (!st.data) {
    setList(
      el,
      notes.join("") +
        (st.loadFailed
          ? `<div class="agnote" data-note="load-failed" role="status">${esc(t("ag.list.failed"))} <button type="button" class="den-btn sm" data-act="retry-list">${esc(t("ag.list.retry"))}</button> ${esc(t("ag.list.keepRunning"))}</div>`
          : `<div class="agskel" role="status" aria-label="${esc(t("ag.list.loading"))}"><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>`),
    );
    return;
  }
  const orphans = st.data.sessions.filter(
    (s) => s.orphan && belongsOn(PAGE, s),
  );
  const shown = [
    ...new Set([
      ...(PAGE === "terminal" && visibleRows().some((r) => r.server)
        ? [SERVER_WS]
        : []),
      ...viewWorkspaces(),
      ...orphans.map((s) => s.workspace),
    ]),
  ];
  if (orphans.length)
    notes.push(
      `<div class="agnote" data-note="orphan" role="status">` +
        esc(
          t(orphans.length === 1 ? "ag.orphan.one" : "ag.orphan.many", {
            n: orphans.length,
            names: orphans.map((r) => r.displayName || r.agent).join(", "),
          }),
        ) +
        `</div>`,
    );
  const now = viewWorkspaces();
  if (st.switchedFrom && now.length === 1 && now[0] !== st.switchedFrom)
    notes.push(
      `<div class="agnote" data-note="switched" role="status">` +
        esc(t("ag.switchedTo", { ws: now[0] })) +
        ` · <button type="button" class="lnk" data-act="switch-back">${esc(t("ag.backTo", { ws: st.switchedFrom }))}</button></div>`,
    );
  if (st.hiddenOpen.length)
    notes.push(
      `<div class="agnote" data-note="other-tabs" role="status">` +
        esc(
          t("ag.otherTabs", {
            n: st.hiddenOpen.length,
          }),
        ) +
        ` · <button type="button" class="lnk" data-act="show-all">${esc(t("ag.showAllActive"))}</button></div>`,
    );
  const asked = st.data.requested;
  if (asked && !asked.active)
    notes.push(
      `<div class="agnote" data-note="inactive" role="status">` +
        esc(t("ag.inactive", { ws: asked.workspace })) +
        (asked.known
          ? ` · <button type="button" class="lnk" data-act="switch-ws">${esc(t("ag.switchWs", { ws: asked.workspace }))}</button>`
          : ` ${esc(t("ag.unknownWs"))}`) +
        `</div>`,
    );
  const hit = visibleRows().filter((r) => r.state === "interrupted");
  if (hit.length)
    notes.push(
      `<div class="agnote" data-note="interrupted" role="status">` +
        `${esc(t(hit.length === 1 ? "ag.interrupted.one" : "ag.interrupted", { n: hit.length, name: TITLE }))}` +
        (hit.some((r) => r.resumable)
          ? ` · <button type="button" class="lnk" data-act="resume-all">${esc(t("ag.resumeAll"))}</button>`
          : "") +
        ` · <button type="button" class="lnk" data-act="review">${esc(t("ag.review"))}</button></div>`,
    );
  if (PAGE !== "terminal") notes.push(movedNote());
  const inViewAll = shown.flatMap((ws) =>
    st.data.sessions.filter((s) => s.workspace === ws && belongsOn(PAGE, s)),
  );
  const den = PAGE === "terminal" ? null : splitThisDen(visibleRows()).den;
  const inView =
    PAGE === "terminal" ? inViewAll : splitThisDen(inViewAll).rest;
  const { pinned, unpinned } = viewSplit(inView);
  const stopped = unpinned.filter(inStopped);
  if (PAGE !== "terminal") {
    const bar = toolsBarHtml(inView);
    if (bar) notes.push(bar);
  }
  const gLine = PAGE === "terminal" ? "" : groupsLineHtml(st.groupsRead, t);
  if (gLine) notes.push(gLine);
  if (PAGE !== "terminal")
    notes.push(viewSwitchHtml(st.groupsRead, st.by, t));
  const running = unpinned.filter((s) => !inStopped(s));
  const need = (xs) => byNeed(xs, { seenNow: seenMap() });
  const byGroup =
    PAGE !== "terminal" && st.by === "group" && groupsOffered(st.groupsRead);
  const byMine = PAGE !== "terminal" && st.by === "mine";
  const byProject = PAGE !== "terminal" && st.by === "project";
  const none = emptyHtml(neverAlone(inViewAll));
  let body;
  if (PAGE === "terminal") body = terminalsBodyHtml();
  else if (byGroup)
    body = groupsViewHtml(inView, st.groupsRead.groups, {
      t,
      rowHtml,
      groupsUrl: st.groupsRead.groupsUrl,
      order: need,
      otherOpen: otherGroupsOpen(),
    });
  else if (byMine) body = myOrderHtml(unpinned, none);
  else if (byProject)
    body = projectViewHtml(shown, running, stopped, need, none, inView);
  else {
    const bands = bandsOf(running, { seenNow: seenMap() });
    body =
      bands.length || stopped.length
        ? bands
            .map(
              (b) =>
                `<div class="wsg agband" data-band="${b.state}" data-sort-list="band:${b.state}" role="group" aria-labelledby="agb-${b.state}"><div class="wsh"><span id="agb-${b.state}">${esc(t(`ag.band.${b.state}`))}</span><span class="n" data-count>${esc(b.rows.length)}</span>${markSeenHtml(b.state)}</div>` +
                b.rows.map((r) => rowHtml(r)).join("") +
                `</div>`,
            )
            .join("") + stoppedGroupHtml(stopped)
        : none;
  }
  if (pinned.length) body = pinnedBandHtml(pinned) + (body === none ? "" : body);
  if (PAGE !== "terminal")
    body =
      thisDenHtml({
        den,
        status: st.thisDen,
        worth: st.coachWorth,
        t,
        esc,
        rowHtml,
      }) + (body === none && den ? "" : body);
  setList(
    el,
    notes.join("") +
      body +
      `<div class="aghint" id="agl-hint">${esc(t(`ag.hint.${shownLayout()}`))} ${esc(t("ag.hint.keys"))} ${esc(t("ag.hint.pin"))}</div>`,
  );
  const start = st.root.querySelector("#ag-start");
  if (start) start.hidden = st.data.requested?.known === false;
  fitListFloor();
}

const LIST_FLOOR_ROWS = 3;

const LIST_FLOOR_MIN_PX = 96;

function fitListFloor() {
  const agx = st.root?.querySelector("#agx");
  const el = st.root?.querySelector("#agl");
  if (!agx || !el) return;
  if (!matchMedia("(max-width: 860px)").matches) {
    agx.style.removeProperty("--agl-floor");
    return;
  }
  const shownRows = Array.from(el.querySelectorAll(".agr")).filter(
    (r) => !r.closest("details:not([open])") && r.getClientRects().length > 0,
  );
  const den = el.querySelector('[data-band="this-den"]');
  const others = shownRows.filter((r) => !den?.contains(r));
  const rows = others.length ? others : shownRows;
  if (!rows.length) {
    agx.style.removeProperty("--agl-floor");
    return;
  }
  const right = agx.querySelector("#agr");
  const pane = right?.querySelector(".pane:not([hidden])");
  const top = el.getBoundingClientRect().top - el.scrollTop;
  const card = el.parentElement;
  const border = card.offsetHeight - card.clientHeight;
  const above =
    el.getBoundingClientRect().top - card.getBoundingClientRect().top;
  const upTo = (r) =>
    Math.ceil(
      r.getBoundingClientRect().bottom -
        top +
        above +
        border -
        (pane && den && !den.contains(r) ? den.offsetHeight : 0),
    );
  let px = upTo(rows[Math.min(LIST_FLOOR_ROWS, rows.length) - 1]);
  if (pane) {
    if (document.querySelector(".den-dock.open"))
      px = Math.max(LIST_FLOOR_MIN_PX, upTo(rows[0]));
    const gap = parseFloat(getComputedStyle(agx).rowGap) || 0;
    const beside =
      right.getBoundingClientRect().height -
      pane.getBoundingClientRect().height;
    const room =
      agx.clientHeight -
      gap -
      Math.max(0, beside) -
      (parseFloat(getComputedStyle(pane).minHeight) || 0);
    px = Math.max(LIST_FLOOR_MIN_PX, Math.min(px, Math.floor(room)));
  }
  agx.style.setProperty(
    "--agl-floor",
    `${Math.max(LIST_FLOOR_MIN_PX, Math.ceil(px))}px`,
  );
}

const markSeenHtml = (state) =>
  state === "done"
    ? `<button type="button" class="den-btn sm" data-act="mark-seen">${esc(t("ag.markSeen"))}</button>`
    : "";

function viewSplit(inView) {
  const grouped =
    PAGE !== "terminal" && st.by === "group" && groupsOffered(st.groupsRead);
  const { pinned } =
    PAGE === "terminal" || grouped
      ? { pinned: [] }
      : splitPinned(inView.filter((r) => r.kind === "agent"));
  const set = new Set(pinned);
  return { pinned, unpinned: inView.filter((r) => !set.has(r)) };
}

function projectViewHtml(shown, running, stopped, need, none, inView) {
  const groups = shown
    .map((ws) => ({
      ws,
      rows: need(running.filter((s) => s.workspace === ws)),
    }));
  return groups.length || stopped.length
    ? groups
        .map(
          (g, i) =>
            `<div class="wsg" data-ws="${esc(g.ws)}" data-sort-list="project:${esc(g.ws)}"${pcAttr(g.ws)} role="group" aria-labelledby="agp-${i}"><div class="wsh"><span id="agp-${i}">${wsLinkHtml(g.ws)}</span><span data-count>${esc(g.rows.length)}</span></div>` +
            (g.rows.length
              ? g.rows.map((r) => rowHtml(r)).join("")
              : inView.some((s) => s.workspace === g.ws)
                ? ""
                : `<div class="none" data-none>${esc(t("ag.none"))}</div>`) +
            `</div>`,
        )
        .join("") + stoppedGroupHtml(stopped)
    : none;
}

function myOrderHtml(unpinned, none) {
  const rows = inMyOrder(unpinned);
  if (!rows.length) return none;
  const wsTag = new Set(rows.map((r) => r.workspace)).size > 1;
  return (
    `<div class="wsg agband" data-band="mine" data-sort-list="mine" role="group" aria-labelledby="agb-mine"><div class="wsh"><span id="agb-mine">${esc(t("ag.band.mine"))}</span><span class="n" data-count>${esc(rows.length)}</span>${markSeenHtml(rows.some((r) => r.attn === "done") ? "done" : "")}</div>` +
    rows
      .map((r) =>
        exitedShell(r)
          ? exitedShellHtml(r, wsTag)
          : inStopped(r)
            ? stoppedHtml(r, wsTag)
            : rowHtml(r),
      )
      .join("") +
    `</div>`
  );
}

function pinnedBandHtml(rows) {
  if (!rows.length) return "";
  const wsTag = new Set(rows.map((r) => r.workspace)).size > 1;
  return (
    `<div class="wsg agband agpinned" data-band="pinned" data-sort-list="pinned" role="group" aria-labelledby="agb-pinned"><div class="wsh"><span id="agb-pinned">${esc(t("ag.band.pinned"))}</span><span class="n" data-count>${esc(rows.length)}</span></div>` +
    rows
      .map((r) => (inStopped(r) ? stoppedHtml(r, wsTag) : rowHtml(r)))
      .join("") +
    `</div>`
  );
}

function terminalsBodyHtml() {
  const used = shellUsed();
  const { running, exited } = terminalGroups(visibleRows(), used);
  if (!running.length && !exited.length)
    return (
      `<div class="none tmnone"><strong>${esc(t("tm.none"))}</strong>` +
      `<span>${esc(t("tm.noneP", { scope: st.scopeLabel }))}</span></div>`
    );
  const view = viewWorkspaces();
  const showProject = view.length !== 1;
  const row = (r) =>
    terminalRowHtml(r, {
      t,
      when: agoPlain,
      showProject,
      open: st.open.includes(r.id),
      current: r.id === st.cur,
      used,
    });
  const group = (key, list) =>
    list.length
      ? `<div class="wsg tmg" data-tm="${key}"><div class="wsh"><span>${esc(t(`tm.${key}`, { n: list.length }))}</span></div>` +
        list.map(row).join("") +
        `</div>`
      : "";
  return group("running", running) + group("exited", exited);
}

const MOVED_KEY = "den-terminals-moved-seen";

function movedSeen() {
  try {
    return localStorage.getItem(MOVED_KEY) === "1";
  } catch {
    return false;
  }
}

function movedNote() {
  if (movedSeen()) return "";
  const view = viewWorkspaces();
  const n = (st.data?.sessions ?? []).filter(
    (s) => s.kind === "session" && view.includes(s.workspace),
  ).length;
  return movedNoteHtml(n, t);
}

const GROUPS_EVERY_MS = 30_000;

async function loadGroups(fresh = false) {
  st.groupsAt = Date.now();
  try {
    const r = await fetch(`/api/hub/groups${fresh ? "?fresh=1" : ""}`, {
      headers: { accept: "json" },
    });
    const b = r.ok ? await r.json() : null;
    st.groupsRead = b?.state ? b : { state: "unreachable" };
  } catch {
    st.groupsRead = { state: "unreachable" };
  }
  if (st.data) paintList();
}

const STOPPED_OPEN_KEY = "den-agents-stopped-open";

function stoppedOpen(n) {
  try {
    const v = localStorage.getItem(STOPPED_OPEN_KEY);
    if (v === "1" || v === "0") return v === "1";
  } catch {
    /* empty */
  }
  return n <= 3;
}

const OTHER_GROUPS_OPEN_KEY = "den-agents-other-groups-open";

function otherGroupsOpen() {
  try {
    return localStorage.getItem(OTHER_GROUPS_OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

function stoppedGroupHtml(rows) {
  const agents = rows.filter(isStopped);
  const clearable = agents.filter((r) => !r.server && r.workspace !== SERVER_WS);
  st.stoppedInView = clearable.filter((r) => !r.removeBlockers);
  st.stoppedKept = clearable.filter((r) => r.removeBlockers);
  if (!rows.length) return "";
  const wsTag = new Set(rows.map((r) => r.workspace)).size > 1;
  return (
    `<div class="agstw">` +
    removeAllButtonHtml(st.stoppedInView.length, t) +
    `<details class="wsg agstg" data-stopped data-sort-list="stopped"${stoppedOpen(rows.length) ? " open" : ""}>` +
    `<summary class="wsh" title="${esc(t("ag.stoppedGroupTip"))}"><span>${esc(t("ag.stoppedGroup", { n: rows.length }))}</span></summary>` +
    rows
      .map((r) =>
        exitedShell(r)
          ? exitedShellHtml(r, wsTag)
          : stoppedHtml(r, wsTag),
      )
      .join("") +
    `</details></div>`
  );
}

function emptyHtml(never) {
  const any = st.data.sessions.some((s) => s.kind === "agent" && !s.server);
  const ws = pickedWorkspace() ? viewWorkspaces()[0] : st.data.workspaces?.[0];
  const off = !any && offersStart(st.thisDen) && !neverStarted(st.thisDen);
  const picked = off && pickedWorkspace() && ws;
  const line = picked
    ? t("ag.none.picked", { ws: typeof ws === "string" ? ws : ws.name })
    : never || off
    ? t("ag.none.projects")
    : any
    ? t("ag.none.scope", { scope: st.scopeLabel })
    : ws
      ? t("ag.none.den", { ws: typeof ws === "string" ? ws : ws.name })
      : t("ag.none.yet");
  return (
    `<div class="none" data-none data-empty="agents"><p>${esc(line)}</p>` +
    `<button type="button" class="den-btn${neverStarted(st.thisDen) ? "" : " primary"}" data-act="new-agent">${esc(t("ag.new"))}</button></div>`
  );
}

function inView(s) {
  if (!s) return false;
  if (!belongsOn(PAGE, s)) return false;
  if (s.server || s.workspace === SERVER_WS)
    return !pickedWorkspace() || PAGE !== "terminal";
  if (s.orphan) return true;
  return viewWorkspaces().includes(s.workspace);
}

function visibleRows() {
  return (st.data?.sessions ?? []).filter(inView);
}

function followingAgent(p, r) {
  if (!p?.agent || r.kind !== "session") return false;
  p.leftAgentAt ??= Date.now();
  if (Date.now() - p.leftAgentAt > FOLLOW_FOR_MS) return false;
  st.followUntil = Math.max(st.followUntil ?? 0, p.leftAgentAt + FOLLOW_FOR_MS);
  return true;
}

function hideOtherProjects() {
  if (!st.data) return;
  const out = st.open.filter((id) => {
    const r = rowOf(id);
    return r && !inView(r) && !followingAgent(st.panes.get(id), r);
  });
  if (!out.length) return;
  const other = out.filter((id) => belongsOn(PAGE, rowOf(id)));
  st.hiddenOpen = [...new Set([...st.hiddenOpen, ...other])];
  for (const id of out)
    if (st.panes.has(id)) closePane(id, { quiet: true });
    else st.open = st.open.filter((x) => x !== id);
  writeUrl();
}

async function switchToProjectOf(r) {
  if (!r || inView(r)) return;
  const was = viewWorkspaces();
  st.switchedFrom = was.length === 1 ? was[0] : null;
  await showProject(r.workspace);
}

async function showProject(ws) {
  const u = new URL(location.href);
  u.searchParams.delete("ws");
  u.searchParams.set("project", ws);
  history.replaceState(history.state, "", u.pathname + u.search);
  st.scope = ws;
  try {
    // busy-ok: the stored view follows the page, which shows it already
    await window.denShell?.api?.("POST", "/api/scope", { scope: ws });
  } catch {
    /* empty */
  }
  try {
    await (await import("/page-frame/ui/header.js")).refreshWorkspacePill?.();
  } catch {
    /* empty */
  }
  await refresh();
}

const neverAlone = (rows) =>
  st.scope === "all" && neverStarted(st.thisDen) && !rows.length;

function paintSub() {
  const rows = visibleRows();
  const count = st.root.querySelector("#ag-count");
  if (count)
    count.textContent =
      PAGE === "terminal"
        ? terminalsCountText(rows.length, st.scopeLabel, t)
        : neverAlone(rows)
          ? t("ag.sub.noneInProjects")
          : attnSub(
              rows.filter((r) => !inStopped(r)),
              st.scopeLabel,
              seenMap(),
              viewSplit(rows).unpinned.filter(inStopped).length,
            );
  const url = st.root.querySelector("#ag-url");
  if (url) url.textContent = location.pathname + location.search;
  setPhoneNeeds(
    PAGE === "terminal"
      ? 0
      : needsCount(
          rows.filter((r) => !inStopped(r)),
          seenMap(),
        ),
  );
}

function scopeLabelFor(shown) {
  const ws = urlWorkspace();
  if (ws && shown.length === 1 && shown[0] === ws) return projName(ws);
  return st.scope === "all" ? t("ag.all") : projName(st.scope);
}

export { GROUPS_EVERY_MS, LIST_FLOOR_MIN_PX, LIST_FLOOR_ROWS, MOVED_KEY, OTHER_GROUPS_OPEN_KEY, STOPPED_OPEN_KEY, fitListFloor, hideOtherProjects, inView, listFocusKey, loadGroups, movedNote, movedSeen, paintList, paintSub, placeHelperToggles, scopeLabelFor, setList, showProject, stoppedGroupHtml, stoppedOpen, switchToProjectOf, terminalsBodyHtml, visibleRows };
