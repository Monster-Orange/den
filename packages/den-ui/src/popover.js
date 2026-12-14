
const GAP = 6;
const EDGE = 8;
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let current = null;
let seq = 0;
let held = null;
let listening = false;

function isButton(el) {
  return (
    el instanceof Element &&
    (el.tagName === "BUTTON" || el.getAttribute("role") === "button")
  );
}

function listen() {
  if (listening) return;
  listening = true;
  document.addEventListener("pointerdown", () => (held = null), true);
  document.addEventListener(
    "click",
    (e) => {
      const a = held;
      held = null;
      if (!a || !(e.target instanceof Node) || !a.contains(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
}

function tabbables(box) {
  return [...document.querySelectorAll(FOCUSABLE)].filter(
    (n) =>
      !box.contains(n) &&
      n.getAttribute("tabindex") !== "-1" &&
      typeof n.focus === "function" &&
      n.getClientRects().length > 0,
  );
}

export function placeBox(a, w, h, vw, vh, want = "below") {
  const roomBelow = vh - a.bottom - GAP - EDGE;
  const roomAbove = a.top - GAP - EDGE;
  let side = want;
  if (side === "below" && h > roomBelow && roomAbove > roomBelow)
    side = "above";
  else if (side === "above" && h > roomAbove && roomBelow > roomAbove)
    side = "below";
  let top = side === "below" ? a.bottom + GAP : a.top - GAP - h;
  top = Math.max(EDGE, Math.min(top, vh - EDGE - h));
  let left = a.left;
  left = Math.max(EDGE, Math.min(left, vw - EDGE - w));
  return { top: Math.round(top), left: Math.round(left), side };
}

export function openPopover(anchor, o = {}) {
  listen();
  if (current) current.close(false);
  const el = document.createElement("div");
  el.className = "den-pop den-popover";
  el.id = `den-popover-${++seq}`;
  el.tabIndex = -1;
  if (typeof o.content === "string") el.innerHTML = o.content;
  else if (o.content instanceof Node) el.append(o.content);
  const menu = o.role === "menu" || el.firstElementChild?.getAttribute("role") === "menu";
  if (menu) el.dataset.denMenu = "";
  else el.setAttribute("role", "dialog");
  if (o.labelledBy) el.setAttribute("aria-labelledby", o.labelledBy);
  else if (o.label && !menu) el.setAttribute("aria-label", o.label);
  else if (o.label && !el.firstElementChild?.hasAttribute("aria-label")) el.firstElementChild?.setAttribute("aria-label", o.label);
  (anchor.closest?.("dialog[open]") ?? document.body).append(el);
  if (typeof el.showPopover === "function") {
    el.popover = "manual";
    el.showPopover();
  }

  const button = isButton(anchor);
  if (button) {
    if (!anchor.hasAttribute("aria-haspopup")) anchor.setAttribute("aria-haspopup", menu ? "menu" : "dialog");
    anchor.setAttribute("aria-expanded", "true");
    anchor.setAttribute("aria-controls", el.id);
  }

  const place = () => {
    if (!el.isConnected) return;
    const r = anchor.getBoundingClientRect();
    const p = placeBox(
      r,
      el.offsetWidth,
      el.offsetHeight,
      Math.min(window.innerWidth, (o.within === "dialog" && anchor.closest?.("dialog[open]")?.getBoundingClientRect().right) || Infinity),
      window.innerHeight,
      o.placement,
    );
    el.style.top = `${p.top}px`;
    el.style.left = `${p.left}px`;
    el.dataset.side = p.side;
  };

  let open = true;
  const close = (refocus = true) => {
    if (!open) return;
    open = false;
    if (current === pop) current = null;
    document.removeEventListener("pointerdown", down, true);
    document.removeEventListener("keydown", key, true);
    el.removeEventListener("focusout", out);
    el.removeEventListener("dk-close", shut);
    window.removeEventListener("scroll", place, true);
    window.removeEventListener("resize", place);
    el.remove();
    if (button) {
      anchor.setAttribute("aria-expanded", "false");
      anchor.removeAttribute("aria-controls");
    }
    if (refocus && anchor.isConnected && typeof anchor.focus === "function")
      anchor.focus();
    o.onClose?.();
  };

  const refocusLater = () =>
    setTimeout(() => {
      const now = document.activeElement;
      if (anchor.isConnected && (!now || now === document.body)) anchor.focus();
    }, 0);
  const holding = () => el.hasAttribute("data-dk-hold");
  const shut = () => close(true);
  function down(e) {
    if (holding()) return;
    const t = e.target;
    if (!(t instanceof Node) || el.contains(t)) return;
    if (anchor.contains(t)) {
      held = anchor;
      close(true);
      refocusLater();
      return;
    }
    const onControl = t instanceof Element && t.closest(FOCUSABLE);
    close(false);
    if (!onControl) refocusLater();
  }
  function tab(e) {
    const a = document.activeElement;
    if (!el.contains(a)) return;
    const inside = [...el.querySelectorAll(FOCUSABLE)];
    if (e.shiftKey) {
      if (a !== el && a !== inside[0]) return;
      e.preventDefault();
      close(true);
      return;
    }
    if (inside.length && a !== inside[inside.length - 1]) return;
    const after = tabbables(el).find(
      (n) =>
        !anchor.contains(n) &&
        anchor.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    if (!after) return;
    e.preventDefault();
    close(false);
    after.focus();
  }
  function key(e) {
    if (e.defaultPrevented || holding()) return;
    if (e.key === "Tab" && !e.altKey && !e.ctrlKey && !e.metaKey) return tab(e);
    if (e.key !== "Escape") return;
    const a = document.activeElement;
    if (a !== anchor && !el.contains(a) && a !== document.body) return;
    e.preventDefault();
    e.stopPropagation();
    close(true);
  }
  function out(e) {
    if (holding()) return;
    const to = e.relatedTarget;
    if (to instanceof Node && el.contains(to)) return;
    close(false);
  }

  const pop = { el, close, place };
  current = pop;
  place();
  document.addEventListener("pointerdown", down, true);
  document.addEventListener("keydown", key, true);
  el.addEventListener("focusout", out);
  el.addEventListener("dk-close", shut);
  window.addEventListener("scroll", place, true);
  window.addEventListener("resize", place);
  const first = el.querySelector(FOCUSABLE);
  (first instanceof HTMLElement || first instanceof SVGElement
    ? first
    : el
  ).focus();
  return pop;
}
