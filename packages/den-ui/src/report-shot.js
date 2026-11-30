
let LIB = "";
let lib = null;

export function configureShots({ library } = {}) {
  if (library && library !== LIB) {
    LIB = library;
    lib = null;
  }
}

function loadLib() {
  if (lib) return lib;
  lib = new Promise((ok, no) => {
    if (window.htmlToImage) return ok(window.htmlToImage);
    if (!LIB) return no(new Error("html-to-image: no library configured"));
    const sc = document.createElement("script");
    sc.src = LIB;
    sc.onload = () =>
      window.htmlToImage
        ? ok(window.htmlToImage)
        : no(new Error("html-to-image"));
    sc.onerror = () => no(new Error("html-to-image"));
    document.head.append(sc);
  });
  lib.catch(() => (lib = null));
  return lib;
}

function timeout(ms) {
  return new Promise((_, no) =>
    setTimeout(() => no(new Error("capture timed out")), ms),
  );
}

const TAG = "data-den-shot";

const px = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

function scrollPlan(skip) {
  const se = document.scrollingElement || document.documentElement;
  const steps = new Map();
  const step = (el) => {
    let m = steps.get(el);
    if (!m) {
      m = { dx: 0, dy: 0, sticky: false, clip: false, text: null };
      steps.set(el, m);
    }
    return m;
  };
  const skipped = [];
  for (const el of document.body ? document.body.querySelectorAll("*") : []) {
    if (el === se || skipped.some((r) => r.contains(el))) continue;
    if (skip(el)) {
      skipped.push(el);
      continue;
    }
    if (getComputedStyle(el).position === "sticky") {
      const before = el.getBoundingClientRect();
      const v = el.style.getPropertyValue("position");
      const pr = el.style.getPropertyPriority("position");
      el.style.setProperty("position", "static", "important");
      const flat = el.getBoundingClientRect();
      if (v) el.style.setProperty("position", v, pr);
      else el.style.removeProperty("position");
      const m = step(el);
      m.sticky = true;
      m.dx += before.left - flat.left;
      m.dy += before.top - flat.top;
    }
    const st = el.scrollTop;
    const sl = el.scrollLeft;
    if (!st && !sl) continue;
    step(el).clip = true;
    for (const c of el.childNodes) {
      if (c.nodeType === 3 && c.nodeValue.trim())
        step(el).text = { dx: -sl, dy: -st };
      if (c.nodeType !== 1 || skip(c)) continue;
      if (getComputedStyle(c).position === "fixed") continue;
      const m = step(c);
      m.dx -= sl;
      m.dy -= st;
    }
  }
  const plan = [];
  for (const [el, m] of steps) {
    let css = m.clip ? "overflow:hidden;" : "";
    if (m.dx || m.dy || m.sticky) {
      const cs = getComputedStyle(el);
      if (cs.position === "absolute" || cs.position === "relative")
        css +=
          `top:${px(cs.top) + m.dy}px;bottom:${px(cs.bottom) - m.dy}px;` +
          `left:${px(cs.left) + m.dx}px;right:${px(cs.right) - m.dx}px;`;
      else
        css += `position:relative;top:${m.dy}px;left:${m.dx}px;bottom:auto;right:auto;`;
      if (m.sticky && cs.zIndex === "auto") css += "z-index:1;";
    }
    if (css || m.text)
      plan.push({
        el,
        css,
        text: m.text,
        still: m.sticky && !m.dx && !m.dy && !m.clip && !m.text,
      });
  }
  return plan.every((x) => x.still) ? [] : plan.map(({ still, ...x }) => x);
}

function applyPlan(url, plan) {
  const head = "data:image/svg+xml;charset=utf-8,";
  const doc = new DOMParser().parseFromString(
    decodeURIComponent(url.slice(head.length)),
    "image/svg+xml",
  );
  if (doc.getElementsByTagName("parsererror").length) return url;
  const byTag = new Map();
  for (const n of doc.querySelectorAll(`[${TAG}]`)) {
    byTag.set(n.getAttribute(TAG), n);
    n.removeAttribute(TAG);
  }
  plan.forEach((step, i) => {
    const n = byTag.get(String(i));
    if (!n) return;
    if (step.css)
      n.setAttribute("style", `${n.getAttribute("style") || ""};${step.css}`);
    if (!step.text) return;
    for (const c of [...n.childNodes]) {
      if (c.nodeType !== 3 || !c.nodeValue.trim()) continue;
      const span = doc.createElementNS(n.namespaceURI, "span");
      span.setAttribute(
        "style",
        `position:relative;top:${step.text.dy}px;left:${step.text.dx}px;`,
      );
      n.replaceChild(span, c);
      span.append(c);
    }
  });
  return head + encodeURIComponent(new XMLSerializer().serializeToString(doc));
}

function imageOf(url) {
  return new Promise((ok, no) => {
    const img = new Image();
    img.onload = () =>
      img
        .decode()
        .catch(() => {})
        .then(() => requestAnimationFrame(() => ok(img)));
    img.onerror = no;
    img.decoding = "async";
    img.src = url;
  });
}

export async function capture({ seconds = 15, skip = () => false } = {}) {
  let plan = [];
  try {
    const h2i = await Promise.race([loadLib(), timeout(seconds * 1000)]);
    const root = document.documentElement;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const backgroundColor = getComputedStyle(document.body).backgroundColor;
    plan = scrollPlan(skip);
    const x = window.scrollX;
    const y = window.scrollY;
    if (x || y)
      plan.push({
        el: root,
        css: `position:relative;top:${-y}px;left:${-x}px;bottom:auto;right:auto;`,
      });
    plan.forEach((step, i) => step.el.setAttribute(TAG, String(i)));
    const opts = {
      width,
      height,
      pixelRatio: 1,
      skipFonts: true,
      backgroundColor,
      filter: (n) => !(n.nodeType === 1 && skip(n)),
    };
    let canvas;
    if (!plan.length) {
      canvas = await Promise.race([
        h2i.toCanvas(root, opts),
        timeout(seconds * 1000),
      ]);
    } else {
      const svg = await Promise.race([
        h2i.toSvg(root, opts),
        timeout(seconds * 1000),
      ]);
      for (const step of plan) step.el.removeAttribute(TAG);
      const img = await Promise.race([
        imageOf(applyPlan(svg, plan)),
        timeout(seconds * 1000),
      ]);
      canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const g = canvas.getContext("2d");
      g.fillStyle = backgroundColor;
      g.fillRect(0, 0, width, height);
      g.drawImage(img, 0, 0, width, height);
    }
    return canvas && canvas.width > 0 && canvas.height > 0 ? canvas : null;
  } catch {
    return null;
  } finally {
    for (const step of plan) step.el.removeAttribute(TAG);
  }
}

export function masked(canvas, masks) {
  const out = document.createElement("canvas");
  out.width = canvas.width;
  out.height = canvas.height;
  const g = out.getContext("2d");
  g.drawImage(canvas, 0, 0);
  g.fillStyle = "black";
  for (const m of masks)
    g.fillRect(
      Math.floor(m.x * out.width),
      Math.floor(m.y * out.height),
      Math.ceil(m.w * out.width),
      Math.ceil(m.h * out.height),
    );
  return out;
}

export function rectOf(a, b) {
  const c = (v) => Math.min(1, Math.max(0, v));
  const x = c(Math.min(a.x, b.x));
  const y = c(Math.min(a.y, b.y));
  return {
    x,
    y,
    w: c(Math.max(a.x, b.x)) - x,
    h: c(Math.max(a.y, b.y)) - y,
  };
}

export function rectOfPercent(x, y, w, h) {
  const n = (v) => Math.min(100, Math.max(0, Number(v) || 0)) / 100;
  const r = { x: n(x), y: n(y), w: n(w), h: n(h) };
  r.w = Math.min(r.w, 1 - r.x);
  r.h = Math.min(r.h, 1 - r.y);
  return r;
}

export function toBlob(canvas) {
  return new Promise((ok) => canvas.toBlob(ok, "image/png"));
}

export async function canvasOf(src) {
  let url = "";
  try {
    url = typeof src === "string" ? src : URL.createObjectURL(src);
    const img = new Image();
    await new Promise((ok, no) => {
      img.onload = ok;
      img.onerror = no;
      img.src = url;
    });
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext("2d").drawImage(img, 0, 0);
    return c.width && c.height ? c : null;
  } catch {
    return null;
  } finally {
    if (url && typeof src !== "string") URL.revokeObjectURL(url);
  }
}

const DB = "den-report";
const STORE = "shots";

function openDb() {
  return new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}

async function inStore(mode, f) {
  const db = await openDb();
  try {
    return await new Promise((ok, no) => {
      const tx = db.transaction(STORE, mode);
      const req = f(tx.objectStore(STORE));
      tx.oncomplete = () => ok(req.result);
      tx.onerror = () => no(tx.error);
      tx.onabort = () => no(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function keepShot(id, canvas, masks, noShot) {
  try {
    const blob = await toBlob(canvas);
    if (!blob) return false;
    await inStore("readwrite", (s) =>
      s.put({ blob, masks, noShot: !!noShot }, id),
    );
    return true;
  } catch {
    return false;
  }
}

export async function loadShot(id) {
  try {
    const v = await inStore("readonly", (s) => s.get(id));
    if (!v || !v.blob) return null;
    const canvas = await canvasOf(v.blob);
    return canvas
      ? {
          canvas,
          masks: Array.isArray(v.masks) ? v.masks : [],
          noShot: !!v.noShot,
        }
      : null;
  } catch {
    return null;
  }
}

export async function dropShot(id) {
  try {
    await inStore("readwrite", (s) => s.delete(id));
  } catch {
    /* empty */
  }
}
