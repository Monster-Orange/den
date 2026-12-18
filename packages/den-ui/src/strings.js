import { en } from "./strings-en.js";
import { es } from "./strings-es.js";
import { ja } from "./strings-ja.js";

export { en } from "./strings-en.js";
export { es } from "./strings-es.js";
export { ja } from "./strings-ja.js";

export const STRINGS = { en, es, ja };

const added = {};
let productName = "";

export function setProduct(name) {
  productName = String(name ?? "");
}

export function addStrings(lang, table) {
  if (!lang || !table || typeof table !== "object") return;
  added[lang] = Object.assign(added[lang] || {}, table);
}

const has = (t, k) => !!t && Object.prototype.hasOwnProperty.call(t, k);

function pluralOf(lang, n) {
  try {
    return new Intl.PluralRules(lang).select(n);
  } catch {
    return n === 1 ? "one" : "other";
  }
}

function num(lang, n) {
  try {
    return new Intl.NumberFormat(lang).format(n);
  } catch {
    return String(n);
  }
}

function lookup(lang, key, vars) {
  for (const t of [added[lang], STRINGS[lang]]) {
    if (!has(t, key)) continue;
    if (vars && typeof vars.n === "number") {
      const form = `${key}.${pluralOf(lang, vars.n)}`;
      if (has(t, form)) return t[form];
    }
    return t[key];
  }
  return null;
}

export function kitT(lang, key, vars) {
  const l = has(STRINGS, lang) || has(added, lang) ? lang : "en";
  let s = lookup(l, key, vars);
  if (s == null && l !== "en") s = lookup("en", key, vars);
  if (s == null) s = key;
  const all = { product: productName, ...(vars || {}) };
  return String(s).replace(/\{(\w+)\}/g, (m, k) =>
    all[k] == null || all[k] === ""
      ? m
      : typeof all[k] === "number"
        ? num(l, all[k])
        : String(all[k]),
  );
}

export function safeId(v) {
  return String(v).replace(/[^A-Za-z0-9_-]/g, "-");
}

export function esc(v) {
  return String(v == null ? "" : v).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
