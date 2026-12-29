export const WRITE_CHOICES = [
  { value: "ask", label: "Ask me first" },
  { value: "auto", label: "Just do it" },
];

export const writeChoice = (stored) => (stored === "ask" ? "ask" : "auto");

let tagging = false;
function tagAsNotSaved() {
  if (tagging) return;
  tagging = true;
  const retag = async (button) => {
    const { kitT } = await import("/kit/strings.js");
    const row = button.closest("[data-dn-row]");
    if (!row?.hasAttribute("data-dn-removing")) return;
    row.removeAttribute("data-dn-removing");
    const tag = row.querySelector("[data-dn-tag]");
    if (tag)
      tag.textContent = kitT(document.documentElement.lang, "kit.dn.notSaved");
  };
  document.addEventListener("click", (e) => {
    const button = e.target.closest?.("[data-follow-all]");
    if (button) setTimeout(() => void retag(button));
  });
}

export function projectWritesShell(ctx, row) {
  tagAsNotSaved();
  const t = (k) => ctx.shell.t(k);
  const own = ctx.wsSettings?.approvals_policy != null;
  const follow = own
    ? ` <button type="button" class="den-btn sm" data-follow-all data-dn-queue data-dn-action="${row.id}|follow">${t("set.workspace.approvals_policy.follow")}</button>`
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
