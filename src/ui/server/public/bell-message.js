export const MESSAGE_FAILED = "bell.m.msgFailed";

const WHY = new Set([
  "expired",
  "could-not-confirm",
  "no-route",
  "agent-replaced",
  "agent-not-resumable",
  "cannot-resume",
]);

export function messageSubHtml(n, { tr, esc }) {
  if (n.msg?.key !== MESSAGE_FAILED) return "";
  const v = n.msg.vars ?? {};
  const from = v.from === "hub" ? "bell.msgFrom.hub" : "bell.msgFrom.person";
  const why = `bell.msgWhy.${WHY.has(v.reason) ? v.reason : "no-route"}`;
  const go = `<span class="den-msg-go" data-msg-open>${esc(tr("bell.msgOpen", { name: v.name ?? "" }))}</span>`;
  const said = esc(
    tr(why, { name: v.name ?? "", runtime: v.runtime ?? "", open: "\u0001" }),
  ).replace("\u0001", () => go);
  return (
    `<span class="den-bell-sub"><span class="den-msg-pv" data-msg-preview>${esc(tr(from, { preview: v.preview ?? "" }))}</span>` +
    `<span class="den-msg-rs" data-msg-why="${esc(v.reason ?? "")}">${said}</span></span>`
  );
}
