const SLOP = 4;
const TOUCH_SLOP = 8;
const LONG_PRESS = 350;
const EDGE = 40;
const STEP = 12;

function scrollerOf(el) {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    const o = getComputedStyle(n).overflowY;
    if ((o === "auto" || o === "scroll") && n.scrollHeight > n.clientHeight)
      return n;
  }
  return document.scrollingElement;
}

function ghostOf(item, box, strip) {
  const g = item.cloneNode(true);
  for (const n of [g, ...g.querySelectorAll("*")]) {
    n.removeAttribute("id");
    for (const a of strip) n.removeAttribute(a);
  }
  g.setAttribute("data-sort-ghost", "");
  g.setAttribute("aria-hidden", "true");
  g.inert = true;
  g.classList.add("den-sort-ghost");
  g.style.width = `${box.width}px`;
  g.style.height = `${box.height}px`;
  return g;
}

export function sortable(root, options) {
  const {
    item: itemSel,
    handle,
    list: listSel,
    canDrag = () => true,
    allow = () => true,
    onStart,
    onEnd,
    onDrop,
    longPress = LONG_PRESS,
    strip = [],
    gapLabel,
  } = options;
  let press = null;
  let drag = null;
  let timer = 0;
  let frame = 0;

  const listen = (on) => {
    const f = on ? "addEventListener" : "removeEventListener";
    window[f]("pointermove", move, true);
    window[f]("pointerup", up, true);
    window[f]("pointercancel", cancel, true);
    window[f]("keydown", key, true);
    window[f]("blur", cancel);
  };

  const swallowClick = () => {
    const stop = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("click", stop, true);
    setTimeout(() => window.removeEventListener("click", stop, true), 0);
  };

  const swallowAfterRelease = () => {
    const released = () => {
      window.removeEventListener("pointerup", released, true);
      swallowClick();
    };
    window.addEventListener("pointerup", released, true);
  };

  const listAt = (el) => {
    const list = el?.closest(listSel);
    return list && root.contains(list) ? list : null;
  };

  function place(x, y) {
    const el = document.elementFromPoint(x, y);
    const list = listAt(el);
    const { item } = drag;
    if (!list || !allow(item, list)) return;
    const over = el.closest(itemSel);
    if (over === item) return;
    if (over && list.contains(over)) {
      const box = over.getBoundingClientRect();
      const ref = y > box.top + box.height / 2 ? over.nextSibling : over;
      if (ref !== item) over.parentNode.insertBefore(item, ref);
      return;
    }
    if (list.contains(item)) return;
    const first = list.querySelector(itemSel);
    if (first && y < first.getBoundingClientRect().top)
      first.parentNode.insertBefore(item, first);
    else list.append(item);
  }

  function label() {
    if (!gapLabel) return;
    const list = listAt(drag.item);
    drag.item.setAttribute("data-sort-label", gapLabel(drag.item, list));
  }

  function follow(x, y) {
    drag.ghost.style.left = `${x - drag.dx}px`;
    drag.ghost.style.top = `${y - drag.dy}px`;
  }

  function autoScroll() {
    if (!drag) return;
    const { scroller, x, y } = drag;
    const whole = scroller === document.scrollingElement;
    const box = whole
      ? { top: 0, bottom: window.innerHeight }
      : scroller.getBoundingClientRect();
    const by = y < box.top + EDGE ? -STEP : y > box.bottom - EDGE ? STEP : 0;
    if (by) {
      const was = scroller.scrollTop;
      scroller.scrollTop = was + by;
      if (scroller.scrollTop !== was) {
        place(x, y);
        label();
      }
    }
    frame = requestAnimationFrame(autoScroll);
  }

  function lift() {
    clearTimeout(timer);
    const { item, x, y } = press;
    const box = item.getBoundingClientRect();
    const ghost = ghostOf(item, box, strip);
    drag = {
      item,
      ghost,
      x,
      y,
      dx: x - box.left,
      dy: y - box.top,
      from: listAt(item),
      parent: item.parentNode,
      next: item.nextSibling,
      scroller: options.scroller ?? scrollerOf(root),
    };
    root.append(ghost);
    follow(x, y);
    item.setAttribute("data-sort-gap", "");
    root.setAttribute("data-sorting", "");
    onStart?.(item);
    label();
    frame = requestAnimationFrame(autoScroll);
  }

  function finish() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    listen(false);
    press = null;
    const d = drag;
    drag = null;
    if (!d) return null;
    d.ghost.remove();
    d.item.removeAttribute("data-sort-gap");
    d.item.removeAttribute("data-sort-label");
    root.removeAttribute("data-sorting");
    return d;
  }

  function cancel() {
    const d = finish();
    if (!d) return;
    d.parent.insertBefore(d.item, d.next);
    onEnd?.();
  }

  function move(e) {
    if (!press || e.pointerId !== press.id) return;
    if (!drag) {
      const far = Math.hypot(e.clientX - press.x, e.clientY - press.y);
      if (press.hold) {
        if (far > TOUCH_SLOP) finish();
        return;
      }
      if (far < SLOP) return;
      lift();
    }
    e.preventDefault();
    drag.x = e.clientX;
    drag.y = e.clientY;
    follow(drag.x, drag.y);
    place(drag.x, drag.y);
    label();
  }

  function up(e) {
    if (!press || e.pointerId !== press.id) return;
    const d = finish();
    if (!d) return;
    swallowClick();
    if (d.item.parentNode !== d.parent || d.item.nextSibling !== d.next)
      drop(d);
    onEnd?.();
  }

  function drop(d) {
    const list = listAt(d.item);
    const items = [...list.querySelectorAll(itemSel)];
    const i = items.indexOf(d.item);
    onDrop?.({
      item: d.item,
      list,
      from: d.from,
      prev: items[i - 1] ?? null,
      next: items[i + 1] ?? null,
    });
  }

  function key(e) {
    if (e.key !== "Escape" || !drag) return;
    e.preventDefault();
    e.stopPropagation();
    swallowAfterRelease();
    cancel();
  }

  function down(e) {
    if (press || (e.pointerType === "mouse" && e.button !== 0)) return;
    const item = e.target.closest?.(itemSel);
    if (!item || !root.contains(item) || !listAt(item) || !canDrag(item))
      return;
    const grabbed = Boolean(e.target.closest(handle));
    if (e.pointerType === "mouse" && !grabbed) return;
    if (grabbed) e.preventDefault();
    press = {
      item,
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      hold: !grabbed,
      touch: e.pointerType !== "mouse",
    };
    listen(true);
    if (press.hold) timer = setTimeout(lift, longPress);
  }

  const noScroll = (e) => {
    if (drag) e.preventDefault();
  };
  const noMenu = (e) => {
    if (press?.touch) e.preventDefault();
  };

  root.setAttribute("data-sort-root", "");
  root.addEventListener("pointerdown", down);
  root.addEventListener("touchmove", noScroll, { passive: false });
  root.addEventListener("contextmenu", noMenu);

  return {
    get active() {
      return Boolean(drag);
    },
    cancel,
    destroy() {
      cancel();
      finish();
      root.removeAttribute("data-sort-root");
      root.removeEventListener("pointerdown", down);
      root.removeEventListener("touchmove", noScroll);
      root.removeEventListener("contextmenu", noMenu);
    },
  };
}
