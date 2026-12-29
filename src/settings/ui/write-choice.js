export const WRITE_CHOICES = [
  { value: "ask", label: "Ask me first" },
  { value: "auto", label: "Just do it" },
];

export const writeChoice = (stored) => (stored === "ask" ? "ask" : "auto");

export function projectWritesShell(ctx, row) {
  const t = (k) => ctx.shell.t(k);
  const own = ctx.wsSettings?.approvals_policy != null;
  const follow = own
    ? ` <button type="button" class="den-btn sm" data-follow-all data-dn-action="${row.id}|follow">${t("set.workspace.approvals_policy.follow")}</button>`
    : "";
  return {
    kind: "picker",
    style: "seg",
    id: `${row.id}|set`,
    label: row.label,
    help: row.description,
    options: WRITE_CHOICES.map((o) => ({
      value: o.value,
      label: t(`set.workspace.approvals_policy.o.${o.value}`),
    })),
    value: row.read(ctx),
    preview: `<p>${t(`set.workspace.approvals_policy.${own ? "here" : "same"}`)}${follow}</p>`,
  };
}
