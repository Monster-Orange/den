import { paintBar } from "/agents-bar.js";
import { CLI, agentPath, esc, rowOf, st, t } from "/agents-core.js";
import { paneName } from "/agents-rows.js";
import { FOLLOW_FOR_MS, forgetPty, refresh } from "/agents-data.js";
import { csrf, cssVar, focusTerm } from "/agents-layout.js";
import { brokenUrl, editorUrl, findPaths, isMac, isWebUrl, linkModifier, webLinkWait } from "/term-input.js";
import { termPane } from "/term-pane.js";
import { wheelFromFinger } from "/term-touch.js";

function send(p, obj) {
  if (p.sock?.readyState === WebSocket.OPEN) p.sock.send(JSON.stringify(obj));
}

const MIN_COLS = 2;

const MIN_ROWS = 2;

function paneShown(p) {
  return (
    !document.hidden &&
    p.el.isConnected &&
    p.el.offsetWidth > 0 &&
    p.el.offsetHeight > 0
  );
}

function refit(p) {
  const box = p.el.querySelector(".term");
  if (!p.fit || !p.el.isConnected || !box || box.clientWidth <= 0) return;
  if (p.following && p.pty) {
    followPty(p);
    return;
  }
  try {
    p.fit.fit();
  } catch {
    /* empty */
  }
  markSize(p);
}

function followPty(p) {
  const term = p.term;
  if (!term || !p.pty) return;
  if (term.cols !== p.pty.cols || term.rows !== p.pty.rows)
    term.resize(p.pty.cols, p.pty.rows);
  markSize(p);
  paintFollow(p);
}

function paintFollow(p) {
  const box = p.el.querySelector(".term");
  if (!box) return;
  p.el.classList.toggle("following", !!p.following);
  let chip = box.querySelector(".agfollow");
  if (!p.following) {
    chip?.remove();
    return;
  }
  if (!chip) {
    chip = document.createElement("div");
    chip.className = "agfollow";
    chip.setAttribute("role", "status");
    chip.innerHTML =
      `<span class="agfollow-t"></span>` +
      `<button type="button" class="den-btn sm" data-act="take-size"></button>`;
    chip.querySelector("button").addEventListener("click", (e) => {
      e.preventDefault();
      claimSize(p, true);
      p.term?.focus();
    });
    box.append(chip);
  }
  chip.querySelector(".agfollow-t").textContent = t("ag.size.follow", {
    cols: p.pty?.cols ?? "?",
    rows: p.pty?.rows ?? "?",
  });
  chip.querySelector("button").textContent = t("ag.size.take");
}

function markSize(p) {
  if (!p.term) return;
  p.el.dataset.cols = String(p.term.cols);
  p.el.dataset.rows = String(p.term.rows);
  let cell = null;
  try {
    cell = p.term._core?._renderService?.dimensions?.css?.cell ?? null;
  } catch {
    cell = null;
  }
  if (cell?.width > 0 && cell?.height > 0) {
    p.el.dataset.cellW = String(cell.width);
    p.el.dataset.cellH = String(cell.height);
  }
  if (p.pty) {
    p.el.dataset.ptyCols = String(p.pty.cols);
    p.el.dataset.ptyRows = String(p.pty.rows);
  }
}

function outOfStep(p) {
  if (!p.term) return false;
  if (!p.heardSize) return true;
  return !!p.pty && (p.pty.cols !== p.term.cols || p.pty.rows !== p.term.rows);
}

function sendSize(p, claim = false) {
  const term = p.term;
  if (!term || p.sock?.readyState !== WebSocket.OPEN || !paneShown(p))
    return false;
  if (term.cols < MIN_COLS || term.rows < MIN_ROWS) return false;
  if (p.following || !p.decided) return false;
  send(p, {
    type: "resize",
    cols: term.cols,
    rows: term.rows,
    ...(claim ? { claim: true } : {}),
  });
  const at = (z) => !!z && z.cols === term.cols && z.rows === term.rows;
  if (!(at(p.awaiting) && Date.now() < p.awaiting.until))
    p.awaiting = at(p.pty)
      ? null
      : { cols: term.cols, rows: term.rows, until: Date.now() + 3000 };
  if (claim) p.claimedAt = Date.now();
  p.pty = { cols: term.cols, rows: term.rows };
  markSize(p);
  return true;
}

const PERSON_INPUT_MS = 1000;

function personTyped(p) {
  return (
    !wheelFromFinger() &&
    p.inputAt !== undefined && performance.now() - p.inputAt < PERSON_INPUT_MS
  );
}

function claimSize(p, claim = false) {
  p.following = false;
  if (claim) p.otherHolds = false;
  if (claim && !p.decided) p.claimLater = true;
  paintFollow(p);
  refit(p);
  sendSize(p, claim);
}

function follow(p) {
  p.following = true;
  if (p.pty) followPty(p);
  else paintFollow(p);
}

const VIEWS_KEY = "den-views";

function keepInTab(k, v) {
  try {
    sessionStorage.setItem(k, v);
    return true;
  } catch {
    return false;
  }
}

function newViewId() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

function paneView(id) {
  st.views ??= {};
  if (!st.views[id]) {
    st.views[id] = newViewId();
    keepInTab(VIEWS_KEY, JSON.stringify(st.views));
  }
  return st.views[id];
}

function remeasure(p) {
  const term = p.term;
  if (!term) return;
  const family = cssVar("--mono") ?? "monospace";
  if (term.options["fontFamily"] === family)
    Object.assign(term.options, { fontFamily: `${family}, monospace` });
  Object.assign(term.options, { fontFamily: family });
  refit(p);
}

function termLoadHtml(p) {
  if (!p.termLoad) return "";
  const r = rowOf(p.id);
  const name = r ? paneName(r) : p.label || p.id;
  if (p.termLoad === "retrying")
    return `<span class="agload" data-term-load="${esc(p.termLoad)}"><span class="ag-recon" role="status">${esc(t("peek.connecting", { name }))}</span></span>`;
  return `<span class="agload" data-term-load="${esc(p.termLoad)}"><span class="ag-recon" role="status">${esc(t("peek.noConnect", { name }))}</span><button type="button" class="den-btn sm" data-act="retry-term">${esc(t("peek.retry"))}</button></span>`;
}

function reconnectHtml(p) {
  const s = p.recon;
  const btn = `<button type="button" class="den-btn sm" data-act="reconnect">${esc(t("ag.reconnect"))}</button>`;
  if (s?.kind === "retrying")
    return `<span class="ag-recon" role="status">${esc(t("ag.reconnecting"))}</span>`;
  if (s?.kind === "tripped")
    return `<span class="ag-recon" role="status">${esc(t("ag.reconnectGaveUp", { n: s.tries, min: Math.round(st.reconnect.windowMs / 60000) }))}${s.why ? ` (${esc(s.why)})` : ""}</span>${btn}`;
  return p.lost ? btn : "";
}

const PANE_WORDS = {
  signin: () => t("ag.signin", { cli: CLI }),
  refusedUnknown: () => t("ag.refusedUnknown"),
  refusedStatus: (status) => t("ag.refusedStatus", { status }),
  notAnswering: () => t("ag.notAnswering"),
};

const HOLD_DIAL_MS = 20_000;

function holdDial(p) {
  if (!p) return () => {};
  p.leaving = true;
  p.conn?.suspend();
  let limit = 0;
  const release = () => {
    clearTimeout(limit);
    if (p.closed || !p.leaving) return;
    p.leaving = false;
    p.conn?.resume();
    if (p.term) void connect(p);
  };
  limit = setTimeout(release, HOLD_DIAL_MS);
  return release;
}

function connect(p) {
  if (p.closed || p.leaving || !p.term) return;
  p.conn ??= termPane({
    id: p.id,
    view: () => paneView(p.id),
    term: () => p.term,
    csrf: (fresh) => csrf(fresh),
    settings: st.reconnect,
    words: PANE_WORDS,
    paint: (r) => {
      p.recon = r;
      p.lost = r.kind === "tripped" || r.kind === "refused";
      paintBar(p);
    },
    onOpen: (sock, again) => {
      p.sock = sock;
      if (again) for (const line of p.notes ?? []) p.term?.write(line);
      p.heardSession = false;
      forgetPty(p);
      p.heardSize = false;
      p.following = false;
      p.decided = false;
      p.claimLater = false;
      p.read?.back();
      refit(p);
    },
    onText: (msg) => paneText(p, msg),
    onClose: ({ opened, refused, why }) => {
      p.sock = null;
      if (!opened) void refresh();
      if (refused) p.term?.write(`\r\n${t("ag.lost", { why })}\r\n`);
    },
  });
  return (st.viewsReady ?? Promise.resolve()).then(() => p.conn?.connect());
}

export const keysReady = (p) =>
  (p.keysReady ||= !!(
    p.replayed &&
    p.typeIn &&
    p.sock?.readyState === WebSocket.OPEN
  ));

function paneText(p, msg) {
  if (msg?.type === "caught-up") {
    p.replayed = true;
    p.askedKeys?.();
    p.cardKeys?.();
  }
  if (msg?.type === "size") {
    if (Number.isInteger(msg.cols) && Number.isInteger(msg.rows)) {
      p.heardSize = true;
      const said = (z) => !!z && z.cols === msg.cols && z.rows === msg.rows;
      if (msg.lead === false) {
        if (p.claimedAt && Date.now() - p.claimedAt < 3000) return;
        p.awaiting = null;
      }
      const w = p.awaiting && Date.now() < p.awaiting.until ? p.awaiting : null;
      p.pty = { cols: msg.cols, rows: msg.rows };
      let mine = false;
      if (p.following) p.awaiting = null;
      else if (w) {
        mine = true;
        if (said(w)) p.awaiting = null;
        else p.pty = { cols: w.cols, rows: w.rows };
      } else {
        p.awaiting = null;
        mine = said(p.term);
      }
      if (!mine && ((p.viewers ?? 1) > 1 || msg.lead === false))
        p.following = true;
      if (p.following) followPty(p);
      else markSize(p);
    }
  } else if (msg?.type === "session") {
    p.label = msg.label;
    p.workspace = msg.workspace;
    p.exited = !!msg.exited;
    p.heardSession = true;
    paintBar(p);
    if (!p.decided) {
      p.decided = true;
      p.viewers = Number.isInteger(msg.viewers) ? msg.viewers : 1;
      const alone = p.viewers <= 1;
      const meant =
        (st.deliberate?.id === p.id || st.deliberate?.id === "*") &&
        Date.now() - st.deliberate.at < 10_000;
      if (meant) st.deliberate = null;
      p.otherHolds = msg.held === true && msg.lead === false;
      if (meant || p.claimLater) claimSize(p, true);
      else if (typeof msg.lead === "boolean") {
        if (msg.lead) claimSize(p);
        else follow(p);
      } else if (alone) claimSize(p);
      else follow(p);
    }
    if (st.focusOnOpen === p.id) {
      if (p.exited) st.focusOnOpen = null;
      else focusTerm(p.id, st.claimOnOpen, { ifIdle: st.focusIfIdle });
    }
  } else if (msg?.type === "waiting") {
    const n = Number.isInteger(msg.n) && msg.n > 0 ? msg.n : 0;
    if (n !== (p.draftWaiting ?? 0)) {
      p.draftWaiting = n;
      paintBar(p);
    }
  } else if (msg?.type === "viewers") {
    if (Number.isInteger(msg.n)) {
      p.viewers = msg.n;
      if (p.el) p.el.dataset.viewers = String(msg.n);
      if (msg.n <= 1 && p.following && !p.otherHolds) claimSize(p);
    }
  } else if (msg?.type === "lead") {
    p.otherHolds = !msg.yours && !!msg.held;
    if (msg.yours) {
      if (p.following) claimSize(p);
    } else if (!p.following && !(p.claimedAt > Date.now() - 3000)) follow(p);
  } else if (msg?.type === "exit") {
    p.exited = true;
    st.followUntil = Date.now() + FOLLOW_FOR_MS;
    const code = typeof msg.exitCode === "number" ? ` (${msg.exitCode})` : "";
    p.term?.write(`\r\n${t("ag.exitedLine", { code })}\r\n`);
    void refresh();
  }
}

const SOFT_NEWLINE_DEFAULT = "\u001b\r";

function softNewlineOf(id) {
  const seq = rowOf(id)?.softNewline;
  const p = st.panes.get(id);
  if (typeof seq === "string" && seq) {
    if (p) p.softNewline = seq;
    return seq;
  }
  return p?.softNewline || SOFT_NEWLINE_DEFAULT;
}

const webLink = webLinkWait();

function openWeb(e, uri) {
  if (!linkModifier(e) || !isWebUrl(uri)) return;
  e?.preventDefault?.();
  webLink.arm(uri);
}

function takePendingWeb() {
  webLink.click();
}

function dropPendingWeb() {
  webLink.drop();
}

function linkHint(p, on) {
  const el = p.el.querySelector(".term");
  if (!el) return;
  if (on) el.title = t("ag.linkHint", { key: isMac() ? "⌘" : "Ctrl" });
  else el.removeAttribute("title");
}

function provideBrokenUrls(p, y, done) {
  const buf = p.term?.buffer.active;
  const row = (i) => {
    const l = buf?.getLine(i);
    return l
      ? { text: l.translateToString(true), wrapped: l.isWrapped }
      : undefined;
  };
  const b = buf ? brokenUrl(row, y - 1, p.term.cols) : null;
  if (!b) return done(undefined);
  done([
    {
      text: b.url,
      range: {
        start: { x: b.from[1] + 1, y: b.from[0] + 1 },
        end: { x: b.to[1], y: b.to[0] + 1 },
      },
      decorations: { pointerCursor: true, underline: true },
      activate: (e) => void openWeb(e, b.url),
      hover: () => linkHint(p, true),
      leave: () => linkHint(p, false),
    },
  ]);
}

function loadWebLinks(p, term, lib) {
  term.registerLinkProvider({
    provideLinks: (y, done) => provideBrokenUrls(p, y, done),
  });
  term.loadAddon(
    new lib.WebLinksAddon((e, uri) => void openWeb(e, uri), {
      hover: () => linkHint(p, true),
      leave: () => linkHint(p, false),
    }),
  );
}

const MAX_ASK = 64;

async function pathLinks(p, r, paths) {
  p.paths ??= new Map();
  const ask = [...new Set(paths)].filter((x) => !p.paths.has(x));
  for (let i = 0; i < ask.length; i += MAX_ASK) {
    const batch = ask.slice(i, i + MAX_ASK);
    const q = batch.map((x) => `p=${encodeURIComponent(x)}`).join("&");
    const got = fetch(`${agentPath(r, "paths")}?${q}`, {
      headers: { accept: "json" },
    })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
    for (const x of batch)
      p.paths.set(
        x,
        got.then((b) => {
          const v = b?.paths?.[x];
          return typeof v === "string" ? v : null;
        }),
      );
  }
  const out = new Map();
  for (const x of paths) out.set(x, await p.paths.get(x));
  return out;
}

async function providePathLinks(p, y, done) {
  try {
    const r = rowOf(p.id);
    const line = p.term?.buffer.active.getLine(y - 1)?.translateToString(true);
    if (r?.kind !== "agent" || !r.agent || !line) return done(undefined);
    const found = findPaths(line);
    if (!found.length) return done(undefined);
    const abs = await pathLinks(
      p,
      r,
      found.map((m) => m.path),
    );
    const links = found
      .filter((m) => abs.get(m.path))
      .map((m) => ({
        text: m.text,
        range: { start: { x: m.start + 1, y }, end: { x: m.end, y } },
        decorations: { pointerCursor: true, underline: true },
        activate: (e) => void openPath(e, p, r, abs.get(m.path), m.line, m.col),
        hover: () => linkHint(p, true),
        leave: () => linkHint(p, false),
      }));
    done(links.length ? links : undefined);
  } catch {
    done(undefined);
  }
}

const EDITOR_NAMES = { vscode: "VS Code", cursor: "Cursor", zed: "Zed" };

function openPath(e, p, r, abs, line, col) {
  if (!linkModifier(e) || !abs || !r?.agent) return;
  e?.preventDefault?.();
  const url = editorUrl(st.editorOpen, abs, line, col);
  window.denShell?.openMenu?.(pathAnchor(p, e), {
    label: abs,
    items: [
      {
        label: t("ag.path.download"),
        onSelect: () => void downloadPath(r, abs),
      },
      ...(url
        ? [
            {
              label: t("ag.path.open", {
                ed: EDITOR_NAMES[st.editorOpen] ?? st.editorOpen,
              }),
              onSelect: () => window.open(url, "_self"),
            },
          ]
        : []),
      { label: t("ag.path.copy"), onSelect: () => void copyPath(abs) },
    ],
  });
}

async function copyPath(abs) {
  try {
    await navigator.clipboard.writeText(abs);
    window.denShell?.toast?.(t("ag.copied"));
  } catch (err) {
    window.denShell?.errorToast?.(err);
  }
}

async function downloadPath(r, abs) {
  const url = `/api/workspaces/${encodeURIComponent(r.workspace)}/agents/${encodeURIComponent(r.agent)}/file?p=${encodeURIComponent(abs)}`;
  const name = abs.split("/").pop() || abs;
  try {
    const h = await fetch(url, { method: "HEAD", credentials: "same-origin" });
    if (!h.ok) throw new Error(t("ag.path.noFile", { name }));
  } catch (err) {
    window.denShell?.errorToast?.(err);
    return;
  }
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  window.denShell?.toast?.(t("ag.path.downloading", { name }));
}

function pathAnchor(p, e) {
  let a = document.getElementById("ag-path-anchor");
  if (!a) {
    a = document.createElement("span");
    a.id = "ag-path-anchor";
    a.tabIndex = -1;
    a.setAttribute("aria-hidden", "true");
    a.style.cssText =
      "position:fixed;width:1px;height:1px;pointer-events:none;opacity:0";
    a.addEventListener("focus", () =>
      st.panes.get(a.dataset.pane)?.term?.focus(),
    );
    document.body.append(a);
  }
  a.dataset.pane = p.id;
  a.style.left = `${Math.round(e?.clientX ?? 0)}px`;
  a.style.top = `${Math.round(e?.clientY ?? 0)}px`;
  return a;
}

export { EDITOR_NAMES, MAX_ASK, MIN_COLS, MIN_ROWS, PANE_WORDS, PERSON_INPUT_MS, SOFT_NEWLINE_DEFAULT, VIEWS_KEY, claimSize, connect, copyPath, downloadPath, follow, followPty, holdDial, keepInTab, linkHint, markSize, newViewId, openPath, openWeb, outOfStep, paintFollow, paneShown, paneText, paneView, pathAnchor, pathLinks, personTyped, loadWebLinks, providePathLinks, reconnectHtml, refit, remeasure, termLoadHtml, send, sendSize, softNewlineOf, dropPendingWeb, takePendingWeb };
