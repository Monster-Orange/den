
const STYLES = ["datetime", "date", "time", "relative"];

let picked = null;

const hasDoc = () =>
  typeof document !== "undefined" && !!document.documentElement;

export function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function timeZones() {
  try {
    return typeof Intl.supportedValuesOf === "function"
      ? Intl.supportedValuesOf("timeZone")
      : [];
  } catch {
    return [];
  }
}

export function isTimeZone(zone) {
  if (typeof zone !== "string" || !zone) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export function setTimeZone(zone) {
  picked = isTimeZone(zone) ? zone : null;
  if (hasDoc()) {
    const ds = document.documentElement.dataset;
    if (picked) ds.denTz = picked;
    else delete ds.denTz;
  }
}

export function currentTimeZone(zone) {
  if (isTimeZone(zone)) return zone;
  if (hasDoc()) {
    const z = document.documentElement.dataset?.denTz;
    if (isTimeZone(z)) return z;
  }
  return picked ?? browserTimeZone();
}

function currentLocale(locale) {
  if (locale) return locale;
  return localeOf(hasDoc() ? document.documentElement.lang : "");
}

function localeOf(lang) {
  const nav =
    typeof navigator !== "undefined" && navigator.language
      ? navigator.language
      : undefined;
  if (!lang) return nav;
  if (nav && !lang.includes("-") && nav.split("-")[0] === lang) return nav;
  return lang;
}

function toDate(v) {
  if (v === null || v === undefined || v === "") return null;
  const d = v instanceof Date ? new Date(v.getTime()) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function fmt(locale, o) {
  try {
    return new Intl.DateTimeFormat(locale, o);
  } catch {
    return new Intl.DateTimeFormat("en", o);
  }
}

function yearIn(d, zone) {
  return fmt("en", { timeZone: zone, year: "numeric" }).format(d);
}

function absolute(d, style, o) {
  const f = { timeZone: o.zone };
  const withYear = yearIn(d, o.zone) !== yearIn(o.now, o.zone);
  if (style !== "time") {
    f.month = "short";
    f.day = "numeric";
    if (withYear) f.year = "numeric";
  }
  if (style !== "date") {
    f.hour = "numeric";
    f.minute = "2-digit";
    if (o.seconds) f.second = "2-digit";
  }
  return fmt(o.locale, f).format(d);
}

function full(d, o) {
  return fmt(o.locale, {
    timeZone: o.zone,
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "long",
  }).format(d);
}

const UNITS = [
  ["year", 365 * 86400],
  ["month", 30 * 86400],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

function relative(d, o) {
  const s = Math.round((d.getTime() - o.now.getTime()) / 1000);
  let rtf;
  try {
    rtf = new Intl.RelativeTimeFormat(o.locale, { numeric: "auto" });
  } catch {
    rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  }
  const abs = Math.abs(s);
  if (abs < 45) return rtf.format(0, "second");
  for (const [unit, size] of UNITS)
    if (abs >= size || unit === "minute")
      return rtf.format(Math.round(s / size), unit);
  return "";
}

function resolve(opts) {
  const o = opts || {};
  return {
    style: STYLES.includes(o.style) ? o.style : "datetime",
    seconds: !!o.seconds,
    zone: currentTimeZone(o.zone),
    locale: currentLocale(o.locale),
    now: toDate(o.now) ?? new Date(),
  };
}

export function formatTime(iso, opts) {
  const d = toDate(iso);
  if (!d) return "";
  const o = resolve(opts);
  return o.style === "relative" ? relative(d, o) : absolute(d, o.style, o);
}

export function formatTitle(iso, opts) {
  const d = toDate(iso);
  return d ? full(d, resolve(opts)) : "";
}

const ESC = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

export function timeHtml(iso, opts) {
  const d = toDate(iso);
  if (!d) return "";
  const o = resolve(opts);
  const text = formatTime(d, opts);
  return (
    `<time datetime="${esc(d.toISOString())}" title="${esc(full(d, o))}"` +
    ` data-den-time="${esc(o.style)}"${o.seconds ? ' data-den-seconds=""' : ""}>` +
    `${esc(text)}</time>`
  );
}

export function upgradeTimes(root) {
  const r = root || (hasDoc() ? document : null);
  if (!r || typeof r.querySelectorAll !== "function") return;
  for (const el of r.querySelectorAll("time[datetime][data-den-time]")) {
    const iso = el.getAttribute("datetime");
    const opts = {
      style: el.getAttribute("data-den-time"),
      seconds: el.hasAttribute("data-den-seconds"),
    };
    const near = typeof el.closest === "function" ? el.closest("[lang]") : null;
    const page = hasDoc() ? document.documentElement : null;
    if (near && near !== page)
      opts.locale = localeOf(near.getAttribute("lang"));
    const text = formatTime(iso, opts);
    if (!text) continue;
    el.textContent = text;
    el.title = formatTitle(iso, opts);
  }
}
