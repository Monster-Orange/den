
export const LAYER =
  '.den-pop, [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], dialog[open]';

const FOCUSABLE =
  'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable="true"]';

function inBox(el, e) {
  const r = el.getBoundingClientRect();
  return (
    e.clientX >= r.left &&
    e.clientX <= r.right &&
    e.clientY >= r.top &&
    e.clientY <= r.bottom
  );
}

export function pressInside(el, t, e) {
  if (el.tagName === "DIALOG" && t === el) return inBox(el, e);
  return el.contains(t);
}

export const TAP_WAIT_MS = 700;

function afterPress(e, fn) {
  if (e.pointerType !== "touch" && e.pointerType !== "pen")
    return void setTimeout(fn, 0);
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    document.removeEventListener("click", go, true);
    clearTimeout(t);
    setTimeout(fn, 0);
  };
  const t = setTimeout(go, TAP_WAIT_MS);
  document.addEventListener("click", go, true);
}

export function focusBack(...els) {
  for (const x of els) {
    if (!x?.isConnected || typeof x.focus !== "function") continue;
    x.focus();
    if (document.activeElement === x) return true;
  }
  return false;
}

export function dismissable(el, { opener, close, ignore } = {}) {
  const op = () => (typeof opener === "function" ? opener() : opener);
  let on = true;
  const release = () => {
    if (!on) return;
    on = false;
    document.removeEventListener("pointerdown", down, true);
    document.removeEventListener("keydown", key, true);
  };
  function down(e) {
    if (!el.isConnected) return release();
    const t = e.target;
    if (!(t instanceof Node) || pressInside(el, t, e)) return;
    if (op()?.contains?.(t)) return;
    if (ignore?.(t)) return;
    const layer = t instanceof Element ? t.closest(LAYER) : null;
    if (layer && layer !== el && !layer.contains(el)) return;
    release();
    if (t instanceof Element && t.closest(FOCUSABLE)) return close(false);
    afterPress(e, () => close(true));
  }
  function key(e) {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (!el.isConnected) return release();
    if (el.tagName === "DIALOG") return;
    const a = document.activeElement;
    const layer = a instanceof Element ? a.closest(LAYER) : null;
    if (layer && !el.contains(a)) return;
    e.preventDefault();
    e.stopPropagation();
    release();
    close(true);
  }
  document.addEventListener("pointerdown", down, true);
  document.addEventListener("keydown", key, true);
  return release;
}
