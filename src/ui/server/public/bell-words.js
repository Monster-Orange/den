import { formatTime } from "/kit/time.js";

const tr = (k, v) => window.denShell?.t?.(k, v) ?? k;

export function localVars(vars) {
  const since = vars?.since;
  if (typeof since !== "string" || Number.isNaN(Date.parse(since))) return vars;
  return { ...vars, since: formatTime(since) };
}

export function heldWhat(vars) {
  if (typeof vars?.category === "string")
    return { ...vars, group: tr(`ap.group.${vars.category}`) };
  if (typeof vars?.kind === "string") {
    const label = tr(`crit.k.${vars.kind}`);
    return { ...vars, what: label.charAt(0).toLowerCase() + label.slice(1) };
  }
  const words = window.denApWhat;
  if (typeof vars?.action !== "string" || typeof words !== "function")
    return vars;
  let params = {};
  try {
    params = vars.params ? JSON.parse(String(vars.params)) : {};
  } catch {
    params = {};
  }
  return {
    ...vars,
    what: words({ action: vars.action, params, summary: vars.what }),
  };
}

export function allowWhat(w) {
  const words = window.denApWhat;
  return typeof words === "function"
    ? String(words({ action: w.action, params: w.params, summary: w.what }))
    : String(w.what ?? w.action ?? "");
}
