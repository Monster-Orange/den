import { esc, t } from "/agents-core.js";

const WHY = new Set(["expired", "could-not-confirm", "no-route", "agent-replaced", "agent-not-resumable", "agent-removed", "cannot-resume"]);

export function messageLines(r, { stopped = false } = {}) {
  const m = r?.kind === "agent" ? r.messages : null;
  if (!m) return [];
  const out = [];
  if (m.failed)
    out.push({
      code: "failed",
      text: t("ag.msg.failed", { n: m.failed.n, why: t(`ag.msg.why.${WHY.has(m.failed.reason) ? m.failed.reason : "other"}`, { runtime: m.failed.runtime ?? "" }) }),
    });
  if (m.waiting) out.push({ code: "waiting", text: t(stopped ? "ag.msg.waitingStopped" : "ag.msg.waiting", { n: m.waiting }) });
  if (m.unconfirmed) out.push({ code: "unconfirmed", text: t("ag.msg.unconfirmed") });
  return out;
}

export const messagesHtml = (r, { stopped = false } = {}) =>
  messageLines(r, { stopped })
    .map((l) => `<span class="${stopped ? "" : "meta "}agmsg${l.code === "failed" ? " fail" : ""}" data-msg="${l.code}">${esc(l.text)}</span>`)
    .join("");
