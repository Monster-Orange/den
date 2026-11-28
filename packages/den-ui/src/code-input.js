/**
 * The one-time code input (DS component 15): one real field, drawn as a
 * box per character in groups with a dash between them. Pure builder,
 * runs in Node too:
 *
 *   codeInputHtml({ id, name, label, help, length, groups, alphabet })
 *
 * In the page:
 *
 *   const ci = wireCodeInput(el, { onComplete(code), words });
 *     ci.clear(), ci.setError(msg), ci.setBusy(on), ci.disable(on),
 *     ci.value(), ci.focus(), ci.destroy()
 *
 * The kit has no words of its own: the host passes the label, the help,
 * and words.progress ("{n} of {total} typed") and words.checking. The
 * look is code-input.css, linked once by wireCodeInput when the page
 * has not linked it.
 */
import { esc } from "./strings.js";

export const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A typed or pasted code, as the server reads it, cut to `length`. */
export function normalizeCode(v, alphabet = CROCKFORD, length = 8) {
  const up = String(v ?? "").toUpperCase();
  const crock = alphabet === CROCKFORD;
  let out = "";
  for (let c of up) {
    if (crock) c = c === "O" ? "0" : c === "I" || c === "L" ? "1" : c;
    if (alphabet.includes(c)) out += c;
    if (out.length === length) break;
  }
  return out;
}

const digitsOnly = (alphabet) => /^[0-9]+$/.test(alphabet);

function groupsOf(length, groups) {
  const g = Array.isArray(groups) ? groups.map(Number) : [];
  if (
    g.length &&
    g.every((n) => n > 0) &&
    g.reduce((a, n) => a + n, 0) === length
  )
    return g;
  const half = Math.ceil(length / 2);
  return length > 4 ? [half, length - half] : [length];
}

/** The code input's markup (see the top of this file). */
export function codeInputHtml(o = {}) {
  const length = Math.max(1, Number(o.length) || 8);
  const alphabet = o.alphabet ? String(o.alphabet).toUpperCase() : CROCKFORD;
  const id = String(o.id || "den-code");
  const groups = groupsOf(length, o.groups);
  const digits = digitsOnly(alphabet);
  const help = o.help == null ? "" : String(o.help);
  const said = [help ? `${id}-help` : "", `${id}-msg`, `${id}-said`]
    .filter(Boolean)
    .join(" ");
  let boxes = "";
  groups.forEach((n, gi) => {
    if (gi) boxes += '<span class="den-code-dash">–</span>';
    for (let i = 0; i < n; i++)
      boxes += '<span class="den-code-box" data-box></span>';
  });
  return (
    `<div class="den-code" data-den-code data-length="${length}" data-alphabet="${esc(alphabet)}">` +
    (o.label == null
      ? ""
      : `<label class="den-code-label" for="${esc(id)}">${esc(o.label)}</label>`) +
    `<div class="den-code-row" dir="ltr">` +
    `<span class="den-code-boxes" data-boxes aria-hidden="true">${boxes}</span>` +
    `<input class="den-code-field" id="${esc(id)}"` +
    (o.name ? ` name="${esc(o.name)}"` : "") +
    Object.entries(o.data ?? {})
      .map(([k, v]) => ` data-${esc(k)}="${esc(v)}"`)
      .join("") +
    ` type="text" autocomplete="one-time-code"` +
    (digits
      ? ` inputmode="numeric"`
      : ` inputmode="text" autocapitalize="characters"`) +
    ` spellcheck="false" autocorrect="off" maxlength="${length}"` +
    ` aria-describedby="${said}">` +
    `</div>` +
    (help
      ? `<p class="den-code-help" id="${esc(id)}-help">${esc(help)}</p>`
      : "") +
    `<p class="den-code-msg" id="${esc(id)}-msg" data-msg role="alert"></p>` +
    `<span class="den-code-said" id="${esc(id)}-said" aria-live="polite"></span>` +
    `</div>`
  );
}

function ensureCss() {
  const has = (n) =>
    document.querySelector(`link[rel="stylesheet"][href*="${n}"]`);
  if (has("code-input.css")) return;
  const beside = has("tokens.css");
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = beside
    ? new URL("code-input.css", beside.href).href
    : "/kit/code-input.css";
  document.head.append(l);
}

/** The code input in the page (see the top of this file). */
export function wireCodeInput(el, opts = {}) {
  const root = el?.matches?.("[data-den-code]")
    ? el
    : el?.querySelector?.("[data-den-code]");
  const input = root?.querySelector("input.den-code-field");
  if (!root || !input) return null;
  ensureCss();
  const length = Number(root.dataset.length) || 8;
  const alphabet = root.dataset.alphabet || CROCKFORD;
  const boxes = [...root.querySelectorAll("[data-box]")];
  input.maxLength = length + root.querySelectorAll(".den-code-dash").length;
  const msg = root.querySelector("[data-msg]");
  const said = root.querySelector(".den-code-said");
  const words = opts.words || {};
  let at = 0;
  let sent = "";
  let echo = false;

  const fill = (s, n) =>
    String(s).replace(/\{(\w+)\}/g, (m, k) => (k in n ? n[k] : m));
  const clearMsg = () => {
    if (!root.hasAttribute("data-bad")) return;
    root.removeAttribute("data-bad");
    input.removeAttribute("aria-invalid");
    msg.textContent = "";
  };
  const paint = () => {
    const v = input.value;
    const focused = document.activeElement === input;
    boxes.forEach((b, i) => {
      const c = v[i] ?? "";
      if (b.textContent !== c) b.textContent = c;
      b.toggleAttribute("data-filled", c !== "");
      b.toggleAttribute(
        "data-current",
        focused && i === Math.min(at, length - 1),
      );
    });
    if (words.progress)
      said.textContent = fill(words.progress, { n: v.length, total: length });
  };
  const place = (i) => {
    at = Math.max(0, Math.min(i, input.value.length, length - 1));
    const end = Math.min(at + 1, input.value.length);
    try {
      input.setSelectionRange(at, Math.max(at, end));
    } catch {
      // A field that is not focusable yet keeps its old selection.
    }
    paint();
  };
  const settle = (v, caret, native = false) => {
    const was = input.value;
    input.value = normalizeCode(v, alphabet, length);
    place(caret);
    if (!native && was !== input.value) {
      echo = true;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      echo = false;
    }
    if (input.value.length < length) sent = "";
    else if (sent !== input.value) {
      sent = input.value;
      opts.onComplete?.(input.value);
    }
  };
  const put = (text) => {
    const add = normalizeCode(text, alphabet, length);
    if (!add) return paint();
    clearMsg();
    const v = input.value;
    const head = v.slice(0, at);
    const next = (head + add + v.slice(at + add.length)).slice(0, length);
    settle(next, at + add.length);
  };

  const onBefore = (e) => {
    if (input.readOnly || input.disabled) return;
    const t = e.inputType;
    const s0 = input.selectionStart ?? at;
    const s1 = input.selectionEnd ?? s0;
    if (s1 - s0 > 1 && (t.startsWith("insert") || t.startsWith("delete"))) {
      const add = t.startsWith("insert")
        ? normalizeCode(
            e.dataTransfer?.getData("text/plain") ?? e.data ?? "",
            alphabet,
            length,
          )
        : "";
      e.preventDefault();
      clearMsg();
      const v = input.value;
      settle(v.slice(0, s0) + add + v.slice(s1), s0 + add.length);
      return;
    }
    if (t === "insertText" && e.data != null) {
      e.preventDefault();
      if (
        input.value.length >= length &&
        at >= length - 1 &&
        input.value[at] &&
        sent
      )
        return;
      put(e.data);
    } else if (t === "insertFromPaste" || t === "insertReplacementText") {
      const text = e.dataTransfer?.getData("text/plain") ?? e.data;
      if (text == null) return;
      e.preventDefault();
      clearMsg();
      settle(text, length);
    } else if (t === "deleteContentBackward") {
      e.preventDefault();
      clearMsg();
      const v = input.value;
      if (at < v.length) settle(v.slice(0, at) + v.slice(at + 1), at);
      else if (at > 0) settle(v.slice(0, at - 1), at - 1);
    } else if (t === "deleteContentForward") {
      e.preventDefault();
      const v = input.value;
      settle(v.slice(0, at) + v.slice(at + 1), at);
    }
  };
  const onInput = () => {
    if (echo) return;
    clearMsg();
    settle(input.value, input.selectionStart ?? input.value.length, true);
  };
  const onPaste = (e) => {
    if (input.readOnly || input.disabled) return;
    const text = e.clipboardData?.getData("text/plain");
    if (text == null) return;
    e.preventDefault();
    clearMsg();
    settle(text, length);
  };
  const onKey = (e) => {
    const k = e.key;
    if (k === "ArrowLeft") place(at - 1);
    else if (k === "ArrowRight") place(at + 1);
    else if (k === "Home" || k === "ArrowUp") place(0);
    else if (k === "End" || k === "ArrowDown") place(length);
    else return;
    e.preventDefault();
  };
  const onPoint = (e) => {
    if (input.disabled) return;
    const x = e.clientX;
    const hit = boxes.findIndex((b) => {
      const r = b.getBoundingClientRect();
      return x >= r.left - 4 && x <= r.right + 4;
    });
    e.preventDefault();
    input.focus();
    place(hit >= 0 && hit < input.value.length ? hit : input.value.length);
  };
  const onFocus = () =>
    place(input.value.length < length ? input.value.length : at);
  const onBlur = () => paint();

  input.addEventListener("beforeinput", onBefore);
  input.addEventListener("input", onInput);
  input.addEventListener("paste", onPaste);
  input.addEventListener("keydown", onKey);
  input.addEventListener("pointerdown", onPoint);
  input.addEventListener("focus", onFocus);
  input.addEventListener("blur", onBlur);
  if (input.value) settle(input.value, input.value.length);
  else paint();

  return {
    value: () => input.value,
    focus: () => {
      input.focus();
      place(input.value.length);
    },
    clear() {
      sent = "";
      input.value = "";
      input.focus();
      place(0);
    },
    setError(text) {
      root.setAttribute("data-bad", "");
      input.setAttribute("aria-invalid", "true");
      msg.setAttribute("role", "alert");
      msg.textContent = String(text ?? "");
      sent = "";
      input.readOnly = false;
      root.removeAttribute("data-busy");
      input.value = "";
      if (!input.disabled) input.focus();
      place(0);
    },
    setBusy(on) {
      input.readOnly = Boolean(on);
      root.toggleAttribute("data-busy", Boolean(on));
      if (on) {
        clearMsg();
        msg.textContent = "";
        if (words.checking) {
          const t = document.createElement("span");
          t.textContent = words.checking;
          const dots = document.createElement("span");
          dots.className = "den-code-dots";
          dots.setAttribute("aria-hidden", "true");
          dots.innerHTML = "<i></i><i></i><i></i>";
          msg.removeAttribute("role");
          msg.replaceChildren(t, dots);
        }
      } else if (!root.hasAttribute("data-bad")) {
        msg.textContent = "";
        msg.setAttribute("role", "alert");
      }
    },
    disable(on) {
      input.disabled = Boolean(on);
      root.toggleAttribute("data-disabled", Boolean(on));
      paint();
    },
    destroy() {
      input.removeEventListener("beforeinput", onBefore);
      input.removeEventListener("input", onInput);
      input.removeEventListener("paste", onPaste);
      input.removeEventListener("keydown", onKey);
      input.removeEventListener("pointerdown", onPoint);
      input.removeEventListener("focus", onFocus);
      input.removeEventListener("blur", onBlur);
    },
  };
}
