import { SERVER_WS, esc, rowOf, st, t } from "/agents-core.js";
import { paneName, pcAttr, projName, sessionExtra, stateTone, waitingText } from "/agents-rows.js";
import { refit } from "/agents-term.js";
import { PAGE, shownLayout, viewWorkspaces, visibleIds } from "/agents-url.js";

async function loadXterm() {
  if (st.xterm) return st.xterm;
  const again = (u) =>
    st.xtermFails
      ? `${u}${u.includes("?") ? "&" : "?"}try=${st.xtermFails}`
      : u;
  const loading = (st.xterm = Promise.all([
    import(again("/vendor/xterm.mjs")),
    import(again("/vendor/addon-fit.mjs")),
    import(again("/vendor/addon-web-links.mjs")),
  ]).then(([x, f, w]) => {
    const tE = (key, en) => {
      const v = t(key);
      return v && v !== key ? v : en;
    };
    x.Terminal.strings.promptLabel = tE("term.input", "Terminal input");
    x.Terminal.strings.tooMuchOutput = tE(
      "term.tooMuch",
      "Too much output to announce, navigate to rows manually to read",
    );
    return {
      Terminal: x.Terminal,
      FitAddon: f.FitAddon,
      WebLinksAddon: w.WebLinksAddon,
    };
  }));
  loading.catch(() => {
    if (st.xterm === loading) st.xterm = null;
    st.xtermFails += 1;
  });
  return loading;
}

async function csrf(fresh) {
  if (st.csrf && !fresh) return st.csrf;
  try {
    const r = await fetch("/api/session", { credentials: "same-origin" });
    const b = r.ok ? await r.json() : null;
    st.csrf = typeof b?.csrf === "string" ? b.csrf : null;
  } catch {
    st.csrf = null;
  }
  return st.csrf;
}

function cssVar(name) {
  const v = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return v || undefined;
}

function termTheme() {
  const bg = cssVar("--sunken");
  const fg = cssVar("--text");
  const theme = {
    background: bg,
    foreground: fg,
    cursor: cssVar("--accent") ?? fg,
    cursorAccent: bg,
    selectionBackground: cssVar("--border-strong"),
  };
  for (const k of Object.keys(theme))
    if (theme[k] === undefined) delete theme[k];
  return theme;
}

function tabWords(id) {
  const r = rowOf(id);
  const p = st.panes.get(id);
  const wsName = (ws) =>
    !ws ? "" : ws === SERVER_WS ? t("ag.server") : projName(ws);
  if (!r) return { name: p?.label || id, meta: wsName(p?.workspace) };
  if (r.kind !== "agent")
    return {
      name: r.label,
      meta: [t("ag.session"), wsName(r.workspace)].join(" · "),
    };
  return {
    name: paneName(r),
    meta: [r.persona, wsName(r.workspace), sessionExtra(r)]
      .filter(Boolean)
      .join(" · "),
  };
}

function paintTabs(strip) {
  if (strip.querySelector("input")) return;
  const have = [...strip.querySelectorAll(":scope > .agtab-w")].map(
    (w) => w.dataset.id,
  );
  if (have.join("\n") === st.open.join("\n")) {
    for (const w of strip.querySelectorAll(":scope > .agtab-w")) {
      const id = w.dataset.id;
      const r = rowOf(id);
      const words = tabWords(id);
      const on = id === st.cur;
      const tab = w.querySelector('[role="tab"]');
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      tab.querySelector(".den-dot").className =
        `den-dot ${r?.waiting ? "warn" : r ? stateTone(r) : "pending"}`;
      tab.querySelector(".tn").textContent = words.name;
      tab.querySelector(".tm").textContent = words.meta;
      const sr = tab.querySelector(".den-sr");
      if (sr) {
        sr.hidden = !r?.waiting;
        if (r?.waiting) sr.textContent = `${waitingText(r)}: `;
      }
      w.querySelector(".agtab-x").setAttribute(
        "aria-label",
        t("ag.detachName", { id: words.name }),
      );
    }
    return;
  }
  strip.innerHTML = st.open
    .map((id) => {
      const r = rowOf(id);
      const w = tabWords(id);
      const on = id === st.cur;
      const tone = r?.waiting ? "warn" : r ? stateTone(r) : "pending";
      const rename =
        r?.kind === "agent" ? ` title="${esc(t("ag.renameTip"))}"` : "";
      return (
        `<span class="agtab-w" data-id="${esc(id)}">` +
        `<button type="button" role="tab" class="agtab" data-id="${esc(id)}"${r ? pcAttr(r.workspace) : ""} aria-selected="${on}" tabindex="${on ? 0 : -1}" aria-keyshortcuts="Delete"${rename}>` +
        `<span class="den-dot ${tone}" aria-hidden="true"></span>` +
        `<span class="den-sr"${r?.waiting ? "" : " hidden"}>${esc(r?.waiting ? waitingText(r) : t("ag.waiting"))}: </span>` +
        `<span class="tn">${esc(w.name)}</span><span class="tm mono">${esc(w.meta)}</span></button>` +
        `<button type="button" class="agtab-x" data-act="close" data-id="${esc(id)}" tabindex="-1" aria-hidden="true" aria-label="${esc(t("ag.detachName", { id: w.name }))}" title="${esc(t("ag.detach"))}">×</button>` +
        `</span>`
      );
    })
    .join("");
}

function paintLayout() {
  const box = st.root.querySelector("#agr");
  const n = st.open.length;
  paintSwitch();
  if (n === 0) {
    box.className = "agempty";
    delete box.dataset.layout;
    delete box.dataset.ws;
    const view = st.data ? viewWorkspaces() : [];
    box.innerHTML = `<div>${esc(PAGE === "terminal" ? t("tm.empty") : view.length === 1 && view[0] !== SERVER_WS ? t("ag.pickIn", { ws: view[0] }) : t("ag.empty"))}</div>`;
    return;
  }
  const layout = shownLayout();
  const shown = visibleIds();
  box.className = `agp n${Math.max(1, shown.length)}${layout === "tabs" ? " tabs" : ""}`;
  box.dataset.layout = layout;
  const front = rowOf(st.cur)?.workspace;
  if (front) box.dataset.ws = front;
  else delete box.dataset.ws;
  const empty = box.querySelector(":scope > div:not(.pane):not(.agtabs)");
  if (empty) empty.remove();
  let strip = box.querySelector(":scope > .agtabs");
  if (layout === "tabs") {
    if (!strip) {
      strip = document.createElement("div");
      strip.className = "agtabs";
      strip.setAttribute("role", "tablist");
      strip.setAttribute("aria-label", t("ag.tabs"));
    }
    box.prepend(strip);
    paintTabs(strip);
    const on = strip.querySelector('[role="tab"][aria-selected="true"]');
    const w = on?.parentElement;
    if (w && strip.clientWidth > 0) {
      const left = w.offsetLeft - strip.offsetLeft;
      if (left < strip.scrollLeft) strip.scrollLeft = left;
      else if (left + w.offsetWidth > strip.scrollLeft + strip.clientWidth)
        strip.scrollLeft = left + w.offsetWidth - strip.clientWidth;
    }
  } else strip?.remove();
  for (const id of st.open) {
    const p = st.panes.get(id);
    if (!p) continue;
    p.el.hidden = !shown.includes(id);
    p.el.classList.toggle("in-tabs", layout === "tabs");
    const x = p.el.querySelector('.bar2 [data-act="close"]');
    if (x) x.hidden = layout === "tabs";
    box.appendChild(p.el);
  }
  requestAnimationFrame(() => {
    for (const id of shown) {
      const p = st.panes.get(id);
      if (p) refit(p);
    }
  });
}

function paintSwitch() {
  for (const b of st.root.querySelectorAll("[data-layouts] button"))
    b.setAttribute("aria-pressed", String(b.dataset.layout === st.layout));
}

function focusTerm(id, claim = true, { ifIdle = false } = {}) {
  const p = st.panes.get(id);
  if (!p || p.exited || p.closed) return;
  if (ifIdle && (!keyboardIdle() || (st.focusSoon && st.focusSoon !== id)))
    return;
  st.claimOnOpen = claim;
  st.focusIfIdle = ifIdle;
  if (p.term && p.sock?.readyState === WebSocket.OPEN && p.heardSession) {
    st.focusOnOpen = null;
    const idle = st.focusIfIdle;
    st.focusIfIdle = false;
    st.focusSoon = id;
    requestAnimationFrame(() => {
      if (st.focusSoon !== id) return;
      st.focusSoon = null;
      if (p.closed || p.exited || inField()) return;
      if (idle && !keyboardIdle()) return;
      p.term?.focus();
    });
  } else st.focusOnOpen = id;
}

function keyboardIdle() {
  const a = document.activeElement;
  return !a || a === document.body || a === document.documentElement;
}

function inField() {
  const a = document.activeElement;
  return !!a?.matches?.(
    'input, select, textarea:not(.xterm-helper-textarea), [contenteditable="true"]',
  );
}

export { csrf, cssVar, focusTerm, inField, keyboardIdle, loadXterm, paintLayout, paintSwitch, paintTabs, tabWords, termTheme };
