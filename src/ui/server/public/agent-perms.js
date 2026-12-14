const t = (key, vars) => window.denShell?.t?.(key, vars) ?? key;
const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

export const reportFoot = () => window.denShell?.reportFoot?.() ?? "";

const line = (what, key, value, from) =>
  `<div class="den-svp-line" data-perm="${what}" data-from="${from}"><span>${esc(t(key))}: ${esc(value)}</span> ` +
  `<span class="den-lrow-chip" data-chip="source">${esc(t(`pe.from.${from}`))}</span></div>`;

export function permsSection(det) {
  const p = det?.hubPermissions;
  if (!p) return "";
  const { mode, commands } = p;
  return (
    `<div class="den-svp-sec"><div class="den-svp-k">${esc(t("ag.det.perms"))}</div>` +
    (mode ? line("mode", "pe.perms", t(`pm.${mode.value}`), mode.from) : "") +
    (mode?.hubAsked
      ? `<div class="den-svp-help" data-why="hub_wants_more">${esc(t("pe.ov.more", { mode: t(`pm.${mode.hubAsked}`) }))}</div>`
      : "") +
    line(
      "commands",
      "pe.extra",
      commands.value.join(", ") || t("pf.cmdNone"),
      commands.from,
    ) +
    `</div>`
  );
}
