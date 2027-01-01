import { paintBar } from "/agents-bar.js";
import { MAX_PANES, api, rowOf, st, t } from "/agents-core.js";
import { knowAgent, refresh } from "/agents-data.js";
import { csrf, cssVar, focusTerm, loadXterm, paintLayout, termTheme } from "/agents-layout.js";
import { paintList, switchToProjectOf, visibleRows } from "/agents-list.js";
import { isStopped, markOpened, paneName } from "/agents-rows.js";
import { claimSize, connect, holdDial, linkHint, openWeb, outOfStep, personTyped, loadWebLinks, providePathLinks, refit, remeasure, sendSize, softNewlineOf, dropPendingWeb, takePendingWeb } from "/agents-term.js";
import { markShellUsed, shellUsed, urlWorkspace, writeUrl } from "/agents-url.js";
import { terminalFailText } from "/pty-refusal.js";
import { latestShell } from "/shell-pick.js";
import { wireDrop } from "/term-drop.js";
import { imeOnce, softNewlineKey } from "/term-input.js";
import { touchScroll } from "/term-touch.js";
import { phoneTermInput } from "/agents-phone.js";
import { lastUsedProject } from "/terminals-list.js";

async function openPane(id, { front = true } = {}) {
  markOpened(id);
  if (st.panes.has(id)) {
    const open = st.panes.get(id);
    if (open.termLoad === "failed") await startTerm(open);
    else open.term?.focus();
    return;
  }
  if (front) st.cur = id;
  if (st.open.length >= MAX_PANES) {
    const oldest = st.open[0];
    window.denShell?.toast?.(
      t("ag.cap", { id: rowOf(oldest)?.label ?? oldest }),
    );
    closePane(oldest, { quiet: true });
  }
  const el = document.createElement("section");
  el.className = "pane";
  el.dataset.id = id;
  el.innerHTML = `<div class="bar2" data-pane-bar></div><div class="term" data-term><div class="tbox"></div></div><div class="agto" data-to data-toast-clear></div>`;
  const p = {
    id,
    el,
    term: null,
    termLoad: null,
    fit: null,
    sock: null,
    closed: false,
    pty: null,
  };
  knowAgent(p);
  st.panes.set(id, p);
  st.open.push(id);
  paintBar(p);
  paintLayout();
  writeUrl();
  paintList();
  el.setAttribute("aria-label", rowOf(id)?.label ?? id);
  await startTerm(p);
}

function setTermLoad(p, state) {
  if (p.closed || p.termLoad === state) return;
  p.termLoad = state;
  paintBar(p);
}

async function retryTerm(p, { focus = true } = {}) {
  if (p.termLoad !== "failed") return;
  await startTerm(p);
  if (focus) focusTerm(p.id);
}

async function startTerm(p) {
  const el = p.el;
  if (p.termLoad === "failed") setTermLoad(p, "retrying");
  let lib;
  try {
    lib = await loadXterm(() => setTermLoad(p, "retrying"));
  } catch {
    setTermLoad(p, "failed");
    return;
  }
  if (p.closed) return;
  setTermLoad(p, null);
  const term = new lib.Terminal({
    fontFamily: cssVar("--mono") ?? "monospace",
    fontSize: 12,
    lineHeight: 1.25,
    cursorBlink: false,
    scrollback: 5000,
    theme: termTheme(),
    allowProposedApi: false,
    linkHandler: {
      activate: (e, uri) => void openWeb(e, uri),
      hover: () => linkHint(p, true),
      leave: () => linkHint(p, false),
      allowNonHttpProtocols: false,
    },
  });
  const fit = new lib.FitAddon();
  term.loadAddon(fit);
  loadWebLinks(p, term, lib);
  for (const ev of ["mousedown", "click"]) el.querySelector(".term").addEventListener(ev, ev === "click" ? takePendingWeb : dropPendingWeb, true);
  term.open(el.querySelector(".term .tbox"));
  p.term = touchScroll(phoneTermInput(term));
  p.fit = fit;
  const enc = new TextEncoder();
  const typeIn = (d) => {
    if (p.conn?.keep(d)) return;
    if (p.sock?.readyState !== WebSocket.OPEN) return;
    if (personTyped(p) && (p.following || outOfStep(p))) claimSize(p, true);
    p.sock.send(enc.encode(d));
  };
  for (const ev of [
    "keydown",
    "paste",
    "beforeinput",
    "compositionend",
    "drop",
  ])
    el.addEventListener(
      ev,
      (e) => {
        if (!e.isTrusted) return;
        p.inputAt = performance.now();
        markShellUsed(p.id);
      },
      true,
    );
  imeOnce(el, typeIn);
  term.onData(typeIn);
  p.typeIn = typeIn;
  p.askedKeys?.();
  p.cardKeys?.();
  wireDrop(el, dropOpts(p));
  term.attachCustomKeyEventHandler((e) => {
    if (e.ctrlKey && e.shiftKey && /^Digit[123]$/.test(e.code ?? ""))
      return false;
    if (
      e.key === "Enter" &&
      e.shiftKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.metaKey
    ) {
      if (e.isComposing) return true;
      e.preventDefault();
      if (softNewlineKey(e)) typeIn(softNewlineOf(p.id));
      return false;
    }
    return true;
  });
  term.registerLinkProvider({
    provideLinks: (y, done) => void providePathLinks(p, y, done),
  });
  term.onResize(() => sendSize(p));
  el.addEventListener("focusin", () => {
    if (!p.following) claimSize(p);
    st.keyPane = p.id;
  });
  el.addEventListener(
    "pointerdown",
    (e) => {
      if (e.isTrusted) markShellUsed(p.id);
    },
    true,
  );
  p.ro = new ResizeObserver(() => refit(p));
  p.ro.observe(el.querySelector(".term"));
  refit(p);
  document.fonts?.ready?.then(() => {
    if (!p.closed) remeasure(p);
  });
  void connect(p);
}

function dropOpts(p) {
  return {
    get id() {
      return p.id;
    },
    t,
    csrf,
    name: () => {
      const r = rowOf(p.id);
      return r ? paneName(r) : p.label || p.id;
    },
    can: () => attachable(p),
    why: () => {
      const r = rowOf(p.id);
      const name = r ? paneName(r) : p.label || p.id;
      return p.exited || p.closed || (r && isStopped(r))
        ? t("ag.up.cant", { name })
        : t("ag.up.cantConn", { name });
    },
    say: (msg) => window.denShell?.toast?.(msg),
    typeIn: (text) => {
      p.typeIn?.(text);
      p.term?.focus();
    },
  };
}

function attachable(p) {
  const r = rowOf(p.id);
  return (
    !p.closed &&
    !p.lost &&
    !p.exited &&
    p.sock?.readyState === WebSocket.OPEN &&
    !(r && isStopped(r))
  );
}

function closePane(id, { quiet = false } = {}) {
  const p = st.panes.get(id);
  if (!p) return;
  p.closed = true;
  p.notes = null;
  p.conn?.stop();
  st.panes.delete(id);
  st.open = st.open.filter((x) => x !== id);
  st.side.delete(id);
  if (st.cur === id) st.cur = st.open.at(-1) ?? null;
  try {
    p.sock?.close(1000, "closed");
  } catch {
    /* empty */
  }
  p.ro?.disconnect();
  p.term?.dispose();
  p.el.remove();
  if (!quiet)
    window.denShell?.toast?.(
      t("ag.detached", { id: rowOf(id)?.label ?? p.label ?? id }),
    );
  paintLayout();
  writeUrl();
  paintList();
}

async function closeShell(p, button) {
  const r = rowOf(p.id);
  if (!r || r.kind !== "session") return;
  const release = window.denShell?.holdDots
    ? window.denShell.holdDots(button)
    : () => {};
  const dial = holdDial(p);
  try {
    await api("POST", `/api/sessions/${encodeURIComponent(r.id)}/close`);
    closePane(p.id, { quiet: true });
    window.denShell?.toast?.(t("ag.shellClosed", { id: r.label ?? r.name }));
  } catch (err) {
    window.denShell?.errorToast?.(err);
    dial();
  } finally {
    void release();
  }
  await refresh();
}

async function newShell(r, button) {
  await openTerminal(r.workspace, { fresh: true, button });
}

async function openTerminal(asked = "", { fresh = false, button = null } = {}) {
  if (!fresh) await refresh().catch(() => {});
  const all = st.data?.workspaces ?? [];
  const used = shellUsed();
  const ws =
    asked ||
    urlWorkspace() ||
    (st.scope && st.scope !== "all" && all.includes(st.scope)
      ? st.scope
      : (fresh ? null : latestShell(visibleRows(), null, used)?.workspace) ||
        lastUsedProject(st.data?.sessions ?? [], used, all));
  if (!ws) {
    window.denShell?.toast?.(t("ag.term.failed", { e: t("ag.term.noWs") }));
    return;
  }
  const running = fresh ? null : latestShell(st.data?.sessions ?? [], ws, used);
  if (running) {
    await switchToProjectOf(running);
    await bringShell(running.id);
    return;
  }
  const release = window.denShell?.holdDots
    ? window.denShell.holdDots(button)
    : () => {};
  try {
    const r = await api(
      "POST",
      `/api/workspaces/${encodeURIComponent(ws)}/sessions`,
    );
    window.denShell?.toast?.(t("ag.term.started", { w: ws }));
    await refresh();
    if (r?.session?.id) await switchToProjectOf(rowOf(r.session.id));
    if (r?.session?.id) await bringShell(r.session.id);
  } catch (err) {
    window.denShell?.toast?.(terminalFailText(err, t));
  } finally {
    void release();
  }
}

async function bringShell(id) {
  if (st.panes.has(id)) {
    st.cur = id;
    paintLayout();
    paintList();
    writeUrl();
    await retryTerm(st.panes.get(id));
  } else await openPane(id);
  focusTerm(id);
}

export { attachable, bringShell, closePane, closeShell, dropOpts, newShell, openPane, openTerminal, retryTerm };
