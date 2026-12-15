import { codeInputHtml, wireCodeInput } from "/kit/code-input.js";

export function typed(v) {
  return String(v == null ? "" : v)
    .toUpperCase()
    .replace(/[\s-]/g, "");
}

function age(w, t) {
  const m = Math.floor((Date.now() - Date.parse(w.createdAt)) / 60000);
  return !isFinite(m) || m < 1 ? t("pair.ageNow") : t("pair.age", { n: m });
}

export function when(w, t, localTime) {
  const parts = [age(w, t)];
  const at = w.fromLogin ? localTime(w.fromLogin) : "";
  if (at) parts.push(t("pair.fromLogin", { time: at }));
  return parts.join(" ");
}

export function gone(code, t) {
  if (code === "ended" || code === "unknown") return t("pair.ended");
  return code === "expired" ? t("pair.expired") : "";
}

export function why(code, t) {
  if (code === "approve_not_agent" || code === "fixture_cannot_approve")
    return t("set.access.approveNotAgent");
  if (code === "approve_needs_browser" || code === "signin_to_approve")
    return t("set.access.approveNeedsBrowser");
  if (code === "wrong" || code === "malformed") return t("pair.wrong");
  return code === "rate_limited" ? t("pair.busy") : "";
}

export function fromKey(w) {
  if (w.clientName) return w.client ? "pair.fromNamed" : "pair.fromUnseenNamed";
  return w.client ? "pair.from" : "pair.fromUnseen";
}

export function codeHtml() {
  return codeInputHtml({
    id: "den-pair-code-in",
    length: 6,
    groups: [3, 3],
  });
}

export function wireCode(wrap, allow, t) {
  return wireCodeInput(wrap, {
    onComplete: () => {
      if (!allow.disabled) allow.focus();
    },
    words: { progress: t("err.signin.codeProgress") },
  });
}
