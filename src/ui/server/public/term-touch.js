import { isWebUrl, linkOpen } from "/term-input.js";

const SLOP = 8;
const FRICTION = 0.95;
const STOP = 0.02;
const FLING = 0.1;
const LINES_PER_NOTCH = 3;
const REPORTS_WHEEL = ["vt200", "drag", "any"];
const PRESS_MS = 500;
const URL_RE = /https?:\/\/[^\s"'`<>(){}[\]|\\^]+/g;

let sendingWheel = false;

export const wheelFromFinger = () => sendingWheel;

function urlAt(term, root, x, y) {
  const box = root.querySelector(".xterm-screen")?.getBoundingClientRect();
  if (!box?.width || !box.height) return null;
  const col = Math.floor(((x - box.left) / box.width) * term.cols);
  const row = Math.floor(((y - box.top) / box.height) * term.rows);
  if (col < 0 || col >= term.cols || row < 0 || row >= term.rows) return null;
  const buffer = term.buffer.active;
  const tapped = buffer.viewportY + row;
  let first = tapped;
  while (first > 0 && buffer.getLine(first)?.isWrapped) first--;
  let text = "";
  let at = -1;
  for (let n = first; ; n++) {
    const line = buffer.getLine(n);
    if (!line || (n > first && !line.isWrapped)) break;
    for (let c = 0; c < term.cols; c++) {
      if (n === tapped && c === col) at = text.length;
      const cell = line.getCell(c);
      if (cell?.getWidth()) text += cell.getChars() || " ";
    }
  }
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0].replace(/[.,;:!?]+$/, "");
    if (at >= m.index && at < m.index + url.length)
      return isWebUrl(url) ? url : null;
  }
  return null;
}

function cellHeight(term, root) {
  const screen = root.querySelector(".xterm-screen");
  return (screen?.getBoundingClientRect().height || 0) / term.rows || 15;
}

function wheel(root, steps, at) {
  const screen = root.querySelector(".xterm-screen") ?? root;
  sendingWheel = true;
  try {
    for (let i = 0; i < Math.abs(steps); i++)
      screen.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: Math.sign(steps),
          deltaMode: WheelEvent.DOM_DELTA_LINE,
          clientX: at.x,
          clientY: at.y,
          bubbles: true,
          cancelable: true,
        }),
      );
  } finally {
    sendingWheel = false;
  }
}

function move(term, root, state, pixels, at) {
  const reports = REPORTS_WHEEL.includes(term.modes.mouseTrackingMode);
  const unit = cellHeight(term, root) * (reports ? LINES_PER_NOTCH : 1);
  state.rest += pixels;
  const steps = Math.trunc(state.rest / unit);
  if (!steps) return true;
  state.rest -= steps * unit;
  if (reports) {
    wheel(root, steps, at);
    return true;
  }
  if (term.buffer.active.type === "alternate") return false;
  const before = term.buffer.active.viewportY;
  term.scrollLines(steps);
  return term.buffer.active.viewportY !== before;
}

export function touchScroll(term) {
  const root = term.element;
  if (!root) return term;
  root.style.touchAction = "pinch-zoom";
  root.dataset.term = "screen";
  let gesture = null;
  let momentum = 0;

  const stopMomentum = () => {
    if (!momentum) return false;
    cancelAnimationFrame(momentum);
    momentum = 0;
    return true;
  };

  function fling(state, velocity, at) {
    let last = performance.now();
    const step = (now) => {
      const passed = Math.min(now - last, 64);
      last = now;
      const moving = move(term, root, state, velocity * passed, at);
      velocity *= FRICTION ** (passed / 16);
      momentum =
        moving && Math.abs(velocity) > STOP && root.isConnected
          ? requestAnimationFrame(step)
          : 0;
    };
    momentum = requestAnimationFrame(step);
  }

  function release() {
    const g = gesture;
    gesture = null;
    if (!g) return null;
    g.target.removeEventListener("touchmove", onMove);
    g.target.removeEventListener("touchend", onEnd);
    g.target.removeEventListener("touchcancel", onCancel);
    return g;
  }

  function onMove(e) {
    const g = gesture;
    if (!g) return;
    if (e.touches.length !== 1) {
      g.dead = true;
      return;
    }
    const t = e.touches[0];
    const dx = t.clientX - g.startX;
    const dy = t.clientY - g.startY;
    if (!g.moved) {
      if (Math.hypot(dx, dy) < SLOP) return;
      g.moved = true;
      g.vertical = Math.abs(dy) > Math.abs(dx);
    }
    if (e.cancelable) e.preventDefault();
    if (g.dead || !g.vertical) return;
    const pixels = g.y - t.clientY;
    g.y = t.clientY;
    g.trail.push({ y: t.clientY, at: e.timeStamp });
    while (g.trail.length > 2 && e.timeStamp - g.trail[0].at > 100)
      g.trail.shift();
    move(term, root, g, pixels, { x: t.clientX, y: t.clientY });
  }

  function onEnd(e) {
    const g = release();
    if (!g) return;
    if ((g.moved || g.stopped) && e.cancelable) e.preventDefault();
    if (!g.moved && !g.dead && !g.stopped && e.timeStamp - g.at < PRESS_MS) {
      const url = urlAt(term, root, g.startX, g.startY);
      if (url) {
        if (e.cancelable) e.preventDefault();
        term.focus();
        linkOpen(url);
      }
    }
    if (!g.moved || g.dead || !g.vertical) return;
    const first = g.trail[0];
    const last = g.trail[g.trail.length - 1];
    const span = last.at - first.at;
    if (!span || e.timeStamp - last.at > 80) return;
    const velocity = (first.y - last.y) / span;
    if (Math.abs(velocity) > FLING)
      fling(g, velocity, { x: g.startX, y: last.y });
  }

  function onCancel() {
    release();
  }

  root.addEventListener(
    "touchstart",
    (e) => {
      const stopped = stopMomentum();
      if (e.touches.length !== 1) {
        if (gesture) gesture.dead = true;
        return;
      }
      release();
      const t = e.touches[0];
      gesture = {
        target: e.target,
        startX: t.clientX,
        startY: t.clientY,
        at: e.timeStamp,
        y: t.clientY,
        rest: 0,
        trail: [{ y: t.clientY, at: e.timeStamp }],
        moved: false,
        vertical: false,
        dead: false,
        stopped,
      };
      e.target.addEventListener("touchmove", onMove, { passive: false });
      e.target.addEventListener("touchend", onEnd, { passive: false });
      e.target.addEventListener("touchcancel", onCancel);
    },
    { passive: true },
  );
  return term;
}
