import { railNeeds } from "/agent-bands.js";
import { toastAutoRelaunches } from "/agents-actions.js";
import { paintBar } from "/agents-bar.js";
import { REFRESH_MS, rowOf, st, t } from "/agents-core.js";
import { paintLayout, paintTabs } from "/agents-layout.js";
import { GROUPS_EVERY_MS, hideOtherProjects, loadGroups, paintList, paintSub, scopeLabelFor } from "/agents-list.js";
import { inStopped } from "/agents-rows.js";
import { connect } from "/agents-term.js";
import { urlWorkspace, viewWorkspaces, writeUrl } from "/agents-url.js";

function repaintNames() {
  st.scopeLabel = scopeLabelFor(viewWorkspaces());
  paintList();
  paintSub();
  for (const pane of st.panes.values()) paintBar(pane);
  const strip = st.root?.querySelector("#agr > .agtabs");
  if (strip) paintTabs(strip);
}

const THIS_DEN_EVERY_MS = 30_000;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function loadThisDen() {
  st.thisDenAt = Date.now();
  const api = window.denShell?.api;
  if (!api) return;
  const [status, worth] = await Promise.all([
    api("GET", "/api/server-agent").catch(() => null),
    api("GET", "/api/coach/worth").catch(() => null),
  ]);
  st.thisDen = status
    ? {
        state: status.state,
        name: status.name,
        neverStarted: status.neverStarted,
        kept: status.kept,
      }
    : null;
  st.coachWorth = worth?.on && worth?.ranAt ? (worth.worth?.length ?? 0) : 0;
  if (st.data) paintList();
}

async function refresh() {
  clearTimeout(st.timer);
  let listed = false;
  try {
    await refreshOnce();
    listed = true;
  } finally {
    nextRefresh(listed);
  }
}

const LIST_WAIT_S = 15;

async function refreshOnce() {
  try {
    const ws = urlWorkspace();
    const ac = new AbortController();
    const wait = setTimeout(
      () => ac.abort(),
      (st.listWaitS ?? LIST_WAIT_S) * 1000,
    );
    let r;
    try {
      r = await fetch(
        ws ? `/api/sessions?ws=${encodeURIComponent(ws)}` : "/api/sessions",
        { headers: { accept: "json" }, signal: ac.signal },
      );
    } catch (e) {
      st.hostDown = true;
      throw e;
    } finally {
      clearTimeout(wait);
    }
    if (!st.projectsAt || Date.now() - st.projectsAt > 30_000) {
      st.projectsAt = Date.now();
      const names = fetch("/api/workspaces", { headers: { accept: "json" } })
        .then((x) => (x.ok ? x.json() : null))
        .then((d) => {
          if (!d) return false;
          const key = (x) =>
            JSON.stringify([x?.workspaces ?? null, x?.projectColours ?? null]);
          const was = key(st.projects);
          st.projects = d;
          return key(d) !== was;
        })
        .catch(() => false);
      if (!st.projects)
        await Promise.race([
          names.then((changed) => {
            if (changed && st.data) repaintNames();
          }),
          new Promise((r) => setTimeout(r, 3000)),
        ]);
      else
        void names.then((changed) => {
          if (changed) repaintNames();
        });
    }
    if (!st.thisDenAt) await Promise.race([loadThisDen(), pause(1500)]);
    else if (Date.now() - st.thisDenAt > THIS_DEN_EVERY_MS)
      void loadThisDen();
    if (!st.groupsAt || Date.now() - st.groupsAt > GROUPS_EVERY_MS)
      void loadGroups();
    if (r.status === 401) {
      st.signedOut = true;
    } else if (r.ok) {
      st.data = await r.json();
      st.afterList?.();
      st.signedOut = false;
      st.hostDown = !!st.data?.hostError;
      if (typeof st.data?.refreshTimeoutSeconds === "number")
        st.listWaitS = st.data.refreshTimeoutSeconds;
      toastAutoRelaunches(st.data?.sessions ?? []);
    }
  } catch {
    /* empty */
  }
  st.loadFailed = !st.data && !st.signedOut;
  followAgents();
  window.denShell?.setState?.({
    helpersRunning: (st.data?.sessions ?? []).reduce(
      (n, r) => n + (r.helpers?.running ?? 0),
      0,
    ),
    agentsNeedYou: railNeeds(
      (st.data?.sessions ?? []).filter((r) => !inStopped(r)),
    ),
  });
  for (const [id, at] of st.seenNow) {
    const r = rowOf(id);
    if (!r || r.attn !== "done" || r.attnSince !== at) st.seenNow.delete(id);
  }
  st.scopeLabel = scopeLabelFor(viewWorkspaces());
  hideOtherProjects();
  paintList();
  paintSub();
  for (const p of st.panes.values()) {
    const seq = rowOf(p.id)?.softNewline;
    if (typeof seq === "string" && seq) p.softNewline = seq;
    paintBar(p);
  }
  const strip = st.root.querySelector("#agr > .agtabs");
  if (strip) paintTabs(strip);
}

function nextRefresh(listed) {
  if (!st.root?.isConnected) return;
  const soon =
    Date.now() < (st.followUntil ?? 0) || (listed && !!st.data?.helpersPending);
  st.timer = setTimeout(
    () => {
      if (!document.hidden) void refresh();
      else st.timer = setTimeout(refresh, REFRESH_MS);
    },
    soon ? FOLLOW_MS : REFRESH_MS,
  );
}

const FOLLOW_MS = 1_000;

const FOLLOW_FOR_MS = 15_000;

function followAgents() {
  for (const p of [...st.panes.values()]) {
    const r = knowAgent(p);
    const agent = p.agent ?? (r || p.wasShell ? undefined : p.label);
    const ws = p.agent ? p.agentWs : p.workspace;
    if (!agent || p.closed || (r?.kind === "agent" && r.state === "running"))
      continue;
    const next = st.data?.sessions?.find(
      (x) =>
        x.kind === "agent" &&
        x.agent === agent &&
        x.workspace === ws &&
        x.id !== p.id &&
        x.state === "running",
    );
    if (!next || st.panes.has(next.id)) continue;
    p.agent = agent;
    p.agentWs = ws;
    retarget(p, next);
  }
}

function knowAgent(p) {
  const r = rowOf(p.id);
  if (r?.kind === "session") p.wasShell = true;
  if (r?.kind === "agent" && r.agent) {
    p.agent = r.agent;
    p.agentWs = r.workspace;
  }
  return r;
}

function freshLine(p) {
  noteLine(p, `\x1b[2m${t("ag.freshLine")}\x1b[0m\r\n`);
}

function noteLine(p, line) {
  (p.notes ??= []).push(line);
  p.term?.write(line);
}

function forgetPty(p) {
  p.pty = null;
  delete p.el.dataset.ptyCols;
  delete p.el.dataset.ptyRows;
}

function retarget(p, row) {
  const old = p.id;
  p.conn?.stop();
  p.conn = null;
  p.sock = null;
  p.recon = null;
  forgetPty(p);
  st.panes.delete(old);
  p.id = row.id;
  st.panes.set(row.id, p);
  st.open = st.open.map((x) => (x === old ? row.id : x));
  if (st.side.delete(old)) st.side.add(row.id);
  if (st.cur === old) st.cur = row.id;
  p.el.dataset.id = row.id;
  p.el.setAttribute("aria-label", row.label ?? row.id);
  p.exited = false;
  p.lost = false;
  p.leftAgentAt = null;
  p.notes = [];
  noteLine(
    p,
    `\r\n\x1b[2m${t("ag.switched", { p: row.persona ?? row.agent })}\x1b[0m\r\n`,
  );
  if (st.fresh.delete(`${p.agentWs}\u0000${p.agent}`)) freshLine(p);
  paintBar(p);
  paintLayout();
  writeUrl();
  void connect(p);
}

export { FOLLOW_FOR_MS, FOLLOW_MS, LIST_WAIT_S, followAgents, forgetPty, freshLine, knowAgent, nextRefresh, refresh, refreshOnce, repaintNames, retarget };
