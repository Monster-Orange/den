
export const EDITORS = ["vscode", "cursor", "zed", "none"];

export function isWebUrl(uri) {
  if (typeof uri !== "string" || !uri) return false;
  let u;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  return (u.protocol === "http:" || u.protocol === "https:") && !!u.host;
}

export function isMac(nav = globalThis.navigator) {
  const p = nav?.userAgentData?.platform || nav?.platform || "";
  return /mac|iphone|ipad/i.test(p);
}

export function linkOpen(url, doc = globalThis.document) {
  if (!isWebUrl(url) || !doc?.body) return;
  const a = doc.createElement("a");
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.hidden = true;
  doc.body.appendChild(a);
  a.click();
  a.remove();
}

export function webLinkWait(open = linkOpen) {
  let held = null;
  const drop = () => {
    held = null;
  };
  return {
    arm(url) {
      held = isWebUrl(url) ? url : null;
    },
    drop,
    click() {
      const url = held;
      held = null;
      if (url) open(url);
    },
  };
}

export function linkModifier(e, mac = isMac()) {
  if (!e) return false;
  return mac ? !!e.metaKey : !!e.ctrlKey;
}

const WEB_URL_RE =
  /^(?:https?|HTTPS?):[/]{2}[^\s"'!*(){}|\\^<>`]*[^\s"':,.!?{}|\\^~[\]`()<>]/;
const BROKEN_URL_ROWS = 24;

function urlChain(row, top, cols) {
  const first = row(top);
  if (!first || first.wrapped) return null;
  const tail = /\S+$/.exec(first.text);
  const at = tail ? tail[0].search(/https?:\/\//i) : -1;
  if (at < 0) return null;
  const x = tail.index + at;
  const edge = first.text.length;
  if (cols && edge < cols - 10) return null;
  const parts = [{ y: top, x, len: edge - x }];
  let text = first.text.slice(x);
  for (let y = top + 1; ; y++) {
    const r = row(y);
    if (!r || r.wrapped) break;
    const ind = r.text.length - r.text.trimStart().length;
    const tok = /^\S+/.exec(r.text.slice(ind))?.[0];
    if (!tok || /^https?:\/\//i.test(tok)) break;
    parts.push({ y, x: ind, len: tok.length });
    text += tok;
    if (ind + tok.length !== r.text.length || r.text.length !== edge) break;
  }
  if (parts.length < 2 || text.length <= edge - parts[1].x) return null;
  const url = WEB_URL_RE.exec(text)?.[0];
  if (!url || url.length <= parts[0].len || !isWebUrl(url)) return null;
  let left = url.length;
  for (const p of parts) {
    if (left <= p.len)
      return { url, from: [top, x], to: [p.y, p.x + left], last: p.y };
    left -= p.len;
  }
  return null;
}

export function brokenUrl(row, y, cols) {
  for (let top = y; top >= 0 && top > y - BROKEN_URL_ROWS; top--) {
    const c = urlChain(row, top, cols);
    if (c && c.last >= y) return { url: c.url, from: c.from, to: c.to };
    if (top < y && c) return null;
  }
  return null;
}

const PATH_RE =
  /(?<![\w./~:@%+-])((?:\.{1,2}\/|\/)?[\w@+-][\w.@+-]*(?:\/[\w.@+-]+)*)(?::(\d+)(?::(\d+))?)?/g;
const EXT_RE = /[^/.]\.[A-Za-z0-9]{1,12}$/;

export function findPaths(line) {
  const out = [];
  if (typeof line !== "string" || !line) return out;
  PATH_RE.lastIndex = 0;
  for (let m; (m = PATH_RE.exec(line)); ) {
    let p = m[1];
    const ln = m[2] === undefined ? undefined : Number(m[2]);
    const col = m[3] === undefined ? undefined : Number(m[3]);
    let text = m[0];
    if (ln === undefined) {
      const trimmed = p.replace(/\.+$/, "");
      text = trimmed;
      p = trimmed;
    }
    if (!p) continue;
    const slash = p.includes("/");
    const rooted = /^(?:\/|\.{1,2}\/)/.test(p);
    const ext = EXT_RE.test(p);
    const ok = slash
      ? rooted || ext || ln !== undefined
        ? !/^\d+\/\d+$/.test(p)
        : false
      : ext && ln !== undefined;
    if (!ok) continue;
    out.push({
      text,
      start: m.index,
      end: m.index + text.length,
      path: p,
      ...(ln !== undefined ? { line: ln } : {}),
      ...(col !== undefined ? { col } : {}),
    });
  }
  return out;
}

export function editorUrl(editor, abs, line, col) {
  if (!["vscode", "cursor", "zed"].includes(editor)) return null;
  if (typeof abs !== "string" || !abs.startsWith("/")) return null;
  const p = abs.split("/").map(encodeURIComponent).join("/");
  const at = line ? `:${line}${col ? `:${col}` : ""}` : "";
  return `${editor}://file${p}${at}`;
}

export function softNewlineKey(e) {
  return (
    e?.type === "keydown" &&
    e.key === "Enter" &&
    e.shiftKey &&
    !e.ctrlKey &&
    !e.altKey &&
    !e.metaKey &&
    !e.isComposing
  );
}

export function layoutKeyIndex(e) {
  if (e?.type !== "keydown") return -1;
  if (!e.ctrlKey || !e.shiftKey || e.metaKey || e.altKey) return -1;
  return ["Digit1", "Digit2", "Digit3"].indexOf(e.code);
}

export function imeOnce(el, typeIn) {
  let composing = false;
  let imeKey = false;
  el.addEventListener("compositionstart", () => (composing = true), true);
  el.addEventListener("compositionend", () => (composing = false), true);
  el.addEventListener(
    "keydown",
    (e) => {
      imeKey = e.keyCode === 229 && !e.isComposing && !composing;
      if (imeKey) e.stopPropagation();
    },
    true,
  );
  el.addEventListener(
    "beforeinput",
    (e) => {
      if (!imeKey || composing || e.isComposing) return;
      if (e.inputType !== "insertText" || !e.data) return;
      imeKey = false;
      e.preventDefault();
      e.stopPropagation();
      typeIn(e.data);
    },
    true,
  );
}

export const TERM_KEYS = [
  "esc",
  "ctrlc",
  "tab",
  "enter",
  "left",
  "up",
  "down",
  "right",
];

const ARROWS = { up: "A", down: "B", right: "C", left: "D" };

export function termKeySeq(key, appCursor = false) {
  if (key === "esc") return "\x1b";
  if (key === "ctrlc") return "\x03";
  if (key === "tab") return "\t";
  if (key === "enter") return "\r";
  const a = ARROWS[key];
  if (!a) return "";
  return (appCursor ? "\x1bO" : "\x1b[") + a;
}
