import { esc } from "./strings.js";

const VARIANTS = { secondary: "", primary: "primary", danger: "danger", ghost: "ghost" };
const SIZES = { md: "", sm: "sm", lg: "lg" };
const TYPES = ["button", "submit", "reset"];

function extra(attrs) {
  if (!attrs || typeof attrs !== "object") return "";
  let s = "";
  for (const [k, v] of Object.entries(attrs))
    if (/^(data|aria)-[a-z0-9-]+$/.test(k) && v != null)
      s += " " + k + '="' + esc(v) + '"';
  return s;
}

export function buttonClass(variant, size) {
  return ["den-btn", VARIANTS[variant] || "", SIZES[size] || ""]
    .filter(Boolean)
    .join(" ");
}

export function buttonHtml({
  label,
  variant,
  size,
  href,
  type,
  disabled,
  id,
  attrs,
} = {}) {
  const cls = ' class="' + buttonClass(variant, size) + '"';
  const idA = id ? ' id="' + esc(id) + '"' : "";
  if (href != null)
    return (
      "<a" +
      cls +
      (disabled
        ? ' role="link" aria-disabled="true"'
        : ' href="' + esc(href) + '"') +
      idA +
      extra(attrs) +
      ">" +
      esc(label) +
      "</a>"
    );
  return (
    '<button type="' +
    (TYPES.includes(type) ? type : "button") +
    '"' +
    cls +
    idA +
    extra(attrs) +
    (disabled ? " disabled" : "") +
    ">" +
    esc(label) +
    "</button>"
  );
}
