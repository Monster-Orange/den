// The suggestions menu: a person types "/" as the first character of a text
// box and picks from a short list without leaving the box. The host owns the
// box, the rows and the words; the kit owns the keys, the focus and the place.
export const LIMIT = 50;
const GAP = 4;
const EDGE = 8;
const WAIT = 300;
const SAY = 250;
let seq = 0;

/** Rows for what has been typed after the "/", best first. */
export function match(items, q) {
  const s = q.toLowerCase();
  if (!s) return items;
  const rank = (i) => {
    const n = i.label.toLowerCase();
    const own = n.slice(n.indexOf(":") + 1);
    if (n.startsWith(s)) return 0;
    if (own.startsWith(s)) return 1;
    if (n.includes(s)) return 2;
    return (i.sub || "").toLowerCase().includes(s) ? 3 : 9;
  };
  return items
    .map((i, k) => [rank(i), k, i])
    .filter((r) => r[0] < 9)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map((r) => r[2]);
}

// The word being typed: from a "/" (or a full-width one) that is the text's
// first character, up to the caret. Null when there is none.
function query(ta) {
  if (ta.selectionStart !== ta.selectionEnd) return null;
  const m = /^[/／]([^\s/／]*)$/.exec(ta.value.slice(0, ta.selectionStart));
  return m ? m[1].normalize("NFKC") : null;
}

const startsWithSlash = (ta) => /^[/／]/.test(ta.value);

function make(label) {
  const el = document.createElement("div");
  el.className = "den-sugg";
  const list = document.createElement("div");
  list.className = "den-sugg-l";
  list.id = `den-sugg-${++seq}`;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", label);
  const note = document.createElement("p");
  note.className = "den-sugg-n";
  el.append(list, note);
  return { el, list, note };
}

// Draw the rows and the message line. Every name is set as text, never HTML.
function paint(p, { state, items, q, on, words }) {
  const all = state === "ok" ? match(items, q) : [];
  const hits = all.slice(0, LIMIT);
  p.list.hidden = !hits.length;
  p.list.replaceChildren(
    ...hits.map((i, k) => {
      const o = document.createElement("div");
      o.className = "den-sugg-i";
      o.id = `${p.list.id}-${k}`;
      o.dataset.id = String(i.id);
      o.setAttribute("role", "option");
      o.setAttribute("aria-selected", String(k === on));
      for (const [c, t] of [
        ["t", i.label],
        ["d", i.sub],
        ["w", i.end],
      ]) {
        if (!t) continue;
        const s = document.createElement("span");
        s.className = `den-sugg-${c}`;
        s.textContent = t;
        o.append(s);
      }
      return o;
    }),
  );
  let shown = "ok";
  let text = "";
  if (state === "loading") [shown, text] = ["loading", words.loading];
  else if (state === "error") [shown, text] = ["error", words.error];
  else if (!items.length) [shown, text] = ["empty", words.empty];
  else if (!hits.length) [shown, text] = ["none", words.none];
  else if (all.length > LIMIT) [shown, text] = ["more", words.more];
  p.el.dataset.state = shown;
  p.note.textContent = text;
  p.note.hidden = !text;
  p.note.className = `den-sugg-n${state === "error" ? " bad" : hits.length ? " more" : ""}`;
  return { hits, total: all.length, text };
}

/**
 * Add the "/" menu to a text box. Returns { close, refresh, destroy }.
 */
export function wireSuggestions(ta, { label, load, insert, words, onPick }) {
  const p = make(label);
  const sr = document.createElement("div");
  sr.className = "den-sugg-sr";
  sr.setAttribute("role", "status");
  ta.after(sr);
  p.el.popover = "manual";
  (ta.closest("dialog") ?? document.body).append(p.el);
  ta.setAttribute("aria-autocomplete", "list");
  ta.setAttribute("aria-haspopup", "listbox");

  let open = false;
  let shut = false; // closed for this "/" by Esc or a choice
  let on = 0;
  let hits = [];
  let state = "idle"; // idle | loading | ok | error
  let items = [];
  let side = "above";
  let wait = 0;
  let tell = 0;
  let ask = 0;
  let gone = false;
  const cleanups = [];
  const listen = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    cleanups.push(() => target.removeEventListener(type, fn, opts));
  };

  const say = (t) => {
    clearTimeout(tell);
    tell = setTimeout(() => (sr.textContent = t), SAY);
  };

  function place() {
    if (!open) return;
    const r = ta.getBoundingClientRect();
    const v = window.visualViewport;
    const top = v?.offsetTop ?? 0;
    const tall = v?.height ?? innerHeight;
    if (r.bottom < top || r.top > top + tall) return close();
    const up = r.top - top - GAP - EDGE;
    const down = top + tall - r.bottom - GAP - EDGE;
    const narrow = innerWidth <= 600 || matchMedia("(pointer: coarse)").matches;
    const max = narrow ? 290 : 262;
    if (p.el.dataset.side === undefined) {
      side = up >= max || up >= down ? "above" : "below";
      p.el.dataset.side = side;
    }
    const rtl = getComputedStyle(ta).direction === "rtl";
    p.el.dir = rtl ? "rtl" : "ltr";
    p.el.classList.toggle("narrow", narrow);
    const w = Math.min(Math.max(r.width, 240), 720, innerWidth - 2 * EDGE);
    p.el.style.width = `${w}px`;
    p.el.style.maxHeight = `${Math.max(96, Math.min(max, side === "above" ? up : down))}px`;
    p.el.style.left = `${Math.max(EDGE, Math.min(rtl ? r.right - w : r.left, innerWidth - EDGE - w))}px`;
    p.el.style.top = `${side === "above" ? r.top - GAP - p.el.offsetHeight : r.bottom + GAP}px`;
  }

  function mark() {
    [...p.list.children].forEach((o, k) =>
      o.setAttribute("aria-selected", String(k === on)),
    );
    const o = p.list.children[on];
    if (o) {
      ta.setAttribute("aria-activedescendant", o.id);
      o.scrollIntoView({ block: "nearest" });
    } else ta.removeAttribute("aria-activedescendant");
  }

  function draw() {
    const d = paint(p, { state, items, q: query(ta) ?? "", on, words });
    hits = d.hits;
    if (!open) {
      open = true;
      delete p.el.dataset.side;
      p.el.showPopover();
      ta.setAttribute("aria-controls", p.list.id);
    }
    mark();
    place();
    say(
      [hits.length ? words.count(d.total) : "", d.text]
        .filter(Boolean)
        .join(" "),
    );
  }

  function close() {
    clearTimeout(wait);
    if (!open) return;
    open = false;
    hits = [];
    p.el.hidePopover();
    clearTimeout(tell);
    sr.textContent = "";
    ta.removeAttribute("aria-activedescendant");
    ta.removeAttribute("aria-controls");
  }

  async function fetchRows() {
    const mine = ++ask;
    state = "loading";
    clearTimeout(wait);
    wait = setTimeout(
      () => state === "loading" && query(ta) !== null && !shut && draw(),
      WAIT,
    );
    try {
      const got = await load();
      if (mine !== ask) return;
      items = got;
      state = "ok";
    } catch {
      if (mine !== ask) return;
      state = "error";
    }
    clearTimeout(wait);
    if (!gone && query(ta) !== null && !shut && document.activeElement === ta)
      draw();
  }

  function look(typed) {
    const q = query(ta);
    if (q === null) {
      if (!startsWithSlash(ta)) {
        shut = false;
        state = "idle";
      }
      return close();
    }
    if (shut || ta.readOnly || ta.disabled) return;
    if (!open && !typed) return;
    if (typed) on = 0;
    if (state === "idle" || (state === "error" && typed))
      return void fetchRows();
    if (state !== "loading") draw();
  }

  function pick(k) {
    const item = hits[k];
    const end = ta.selectionStart;
    close();
    shut = true;
    ta.focus();
    ta.setSelectionRange(0, end);
    const t = insert(item);
    // execCommand keeps Undo and fires the box's own input event; the
    // fallback does the same by hand where it is missing.
    if (!document.execCommand("insertText", false, t)) {
      ta.setRangeText(t, 0, end, "end");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
    say(words.added(item.label));
    onPick?.(item);
  }

  // The host may clear the box without an input event (a message box does
  // after a send): the next "/" is a new one.
  listen(ta, "beforeinput", () => {
    if (!startsWithSlash(ta)) {
      shut = false;
      state = "idle";
    }
  });
  listen(ta, "input", (e) => {
    if (!e.isComposing) look(true);
  });
  listen(ta, "compositionend", () => look(true));
  listen(document, "selectionchange", () => {
    if (document.activeElement === ta && open) look(false);
  });
  listen(ta, "keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (!open) {
      if (e.key === "ArrowDown" && e.altKey && query(ta) !== null) {
        e.preventDefault();
        shut = false;
        look(true);
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      shut = true;
      return close();
    }
    if (e.key === "Tab") return close();
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) return close();
    if (!hits.length || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey)
      return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      on = (on + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length;
      mark();
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(on);
    }
  });
  const at = (e) =>
    [...p.list.children].indexOf(e.target.closest?.(".den-sugg-i"));
  // The box keeps the focus: a press on the menu never moves it.
  listen(p.el, "pointerdown", (e) => {
    if (e.pointerType === "mouse") e.preventDefault();
  });
  listen(p.el, "mousedown", (e) => e.preventDefault());
  listen(p.el, "pointermove", (e) => {
    const k = at(e);
    if (e.pointerType === "mouse" && k >= 0 && k !== on) {
      on = k;
      mark();
    }
  });
  listen(p.el, "click", (e) => {
    const k = at(e);
    if (k >= 0) pick(k);
  });
  listen(ta, "blur", close);
  listen(
    window,
    "scroll",
    (e) => {
      if (!p.el.contains(e.target)) place();
    },
    true,
  );
  listen(window, "resize", place);
  if (window.visualViewport) {
    listen(window.visualViewport, "resize", place);
    listen(window.visualViewport, "scroll", place);
  }

  return {
    close,
    /** Drop the rows, for when the agent or its skills change. */
    refresh() {
      state = "idle";
      items = [];
      if (open) void fetchRows();
    },
    /** Take the menu off the box and the page. */
    destroy() {
      gone = true;
      ask++;
      close();
      clearTimeout(tell);
      for (const f of cleanups.splice(0)) f();
      p.el.remove();
      sr.remove();
      ta.removeAttribute("aria-autocomplete");
      ta.removeAttribute("aria-haspopup");
    },
  };
}
