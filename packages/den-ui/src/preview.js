
export const PREVIEW_SANDBOX = "allow-scripts";
export const PREVIEW_WIDTHS = Object.freeze([390, 768, 1440]);

const THEME_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MODES = new Set(["light", "dark"]);

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

export function previewTheme(theme) {
  if (theme == null || theme === "") return null;
  if (typeof theme !== "string" || !THEME_RE.test(theme))
    throw new TypeError(`preview: not a theme name: ${String(theme)}`);
  return theme;
}

function modeOf(mode) {
  if (mode == null) return "light";
  if (!MODES.has(mode))
    throw new TypeError(`preview: mode is light or dark, not ${mode}`);
  return mode;
}

function baseOf(kitBase) {
  const b = kitBase ?? "/kit/";
  if (
    typeof b !== "string" ||
    !/^\/[\w./-]*\/$/.test(b) ||
    b.includes("..") ||
    b.includes("//")
  )
    throw new TypeError(`preview: kitBase is a path like /kit/, not ${b}`);
  return b;
}

function originOf(origin) {
  if (origin == null) {
    const here = typeof location === "object" ? location.origin : "";
    return /^https?:\/\/[^/\s]+$/.test(here) ? here : null;
  }
  if (
    typeof origin !== "string" ||
    !/^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(origin)
  )
    throw new TypeError(`preview: origin is like https://host, not ${origin}`);
  return origin;
}

function cspOf(origin, base) {
  const kit = origin ? `${origin}${base}` : "'none'";
  return [
    "default-src 'none'",
    `style-src ${kit} 'unsafe-inline'`,
    `script-src ${kit} 'unsafe-inline'`,
    `img-src data: ${origin ? kit : ""}`.trim(),
    `font-src ${kit}`,
    "connect-src 'none'",
    "form-action 'none'",
  ].join("; ");
}

function widthOf(width) {
  const w = Number(width ?? 1440);
  if (!Number.isFinite(w) || w < 240 || w > 2560)
    throw new RangeError(`preview: width is 240 to 2560, not ${width}`);
  return Math.round(w);
}

export function previewHtml(opts = {}) {
  const base = baseOf(opts.kitBase);
  const theme = previewTheme(opts.theme);
  const mode = modeOf(opts.mode);
  const origin = originOf(opts.origin);
  const themeLink = theme
    ? `<link rel="stylesheet" id="den-pv-theme" href="${esc(`${base}themes/${theme}.css`)}">`
    : `<link rel="stylesheet" id="den-pv-theme" disabled>`;
  return (
    `<!doctype html><html lang="${esc(opts.lang ?? "en")}" data-mode="${mode}">` +
    `<head><meta http-equiv="Content-Security-Policy" content="${cspOf(origin, base)}">` +
    `<meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<title>${esc(opts.title ?? "Preview")}</title>` +
    `<link rel="stylesheet" href="${esc(`${base}tokens.css`)}">` +
    `<link rel="stylesheet" href="${esc(`${base}base.css`)}">` +
    themeLink +
    `<script src="${esc(`${base}preview-frame.js`)}" data-base="${esc(base)}"></script>` +
    `</head><body>${opts.html ?? ""}</body></html>`
  );
}

export function mountPreview(el, opts = {}) {
  const s = {
    html: opts.html ?? "",
    width: widthOf(opts.width),
    height: Math.max(120, Math.round(Number(opts.height ?? 800)) || 800),
    theme: previewTheme(opts.theme),
    mode: modeOf(opts.mode),
    kitBase: baseOf(opts.kitBase),
    origin: originOf(opts.origin),
    title: opts.title ?? "Preview",
    lang: opts.lang ?? "en",
    fit: opts.fit !== false,
  };
  const box = document.createElement("div");
  box.className = "den-pv";
  box.dataset.denPreview = "";
  Object.assign(box.style, { overflow: "hidden", position: "relative" });
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", PREVIEW_SANDBOX);
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.setAttribute("title", s.title);
  Object.assign(frame.style, {
    border: "0",
    display: "block",
    transformOrigin: "0 0",
  });
  let loaded = false;
  frame.addEventListener("load", () => {
    loaded = true;
  });
  frame.srcdoc = previewHtml(s);
  box.append(frame);
  el.append(box);

  const fit = () => {
    const avail = el.clientWidth || s.width;
    const k = s.fit ? Math.min(1, avail / s.width) : 1;
    frame.style.width = `${s.width}px`;
    frame.style.height = `${s.height}px`;
    frame.style.transform = k === 1 ? "" : `scale(${k})`;
    box.style.width = `${Math.round(s.width * k)}px`;
    box.style.height = `${Math.round(s.height * k)}px`;
    box.dataset.width = String(s.width);
    box.dataset.scale = String(Math.round(k * 1000) / 1000);
  };
  fit();
  const ro =
    typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
  ro?.observe(el);

  return {
    frame,
    setWidth(width) {
      s.width = widthOf(width);
      fit();
    },
    setTheme(theme, mode) {
      s.theme = previewTheme(theme);
      if (mode !== undefined) s.mode = modeOf(mode);
      box.dataset.theme = s.theme ?? "";
      if (!loaded) {
        frame.srcdoc = previewHtml(s);
        return;
      }
      frame.contentWindow?.postMessage(
        { denPreview: { theme: s.theme, mode: s.mode } },
        "*",
      );
    },
    destroy() {
      ro?.disconnect();
      box.remove();
    },
  };
}
