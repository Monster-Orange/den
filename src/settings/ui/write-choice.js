export const WRITE_CHOICES = [
  { value: "ask", label: "Ask me first" },
  { value: "auto", label: "Just do it" },
];

export const writeChoice = (stored) => (stored === "ask" ? "ask" : "auto");

let watching = false;

function pick(row, value) {
  const radio = row.querySelector(`input[type="radio"][value="${value}"]`);
  if (!radio) return;
  radio.checked = true;
  radio.focus();
}

function preview(row, button) {
  const line = row.querySelector("[data-follow-line]");
  const own = row.querySelector('input[type="radio"]:checked')?.value;
  line.dataset.own = own ?? "";
  line.dataset.followLine = "same";
  line.textContent = line.dataset.same;
  button.hidden = true;
  pick(row, button.dataset.all);
}

function unpreview(row, button) {
  const line = row.querySelector("[data-follow-line]");
  line.dataset.followLine = "here";
  line.textContent = line.dataset.here;
  button.hidden = false;
}

async function queued(button) {
  const row = button.closest("[data-dn-row]");
  if (!row?.hasAttribute("data-dn-removing")) return;
  row.removeAttribute("data-dn-removing");
  preview(row, button);
  const { kitT } = await import("/kit/strings.js");
  const tag = row.querySelector("[data-dn-tag]");
  if (tag)
    tag.textContent = kitT(document.documentElement.lang, "kit.dn.notSaved");
}

function watchFollowAll() {
  if (watching) return;
  watching = true;
  document.addEventListener("click", (e) => {
    const button = e.target.closest?.("[data-follow-all]");
    if (button) void queued(button);
  });
  document.addEventListener("change", (e) => {
    const row = e.target.closest?.("[data-dn-row]");
    const button = row?.querySelector("[data-follow-all][hidden]");
    if (!button) return;
    unpreview(row, button);
    button.click();
  });
}

export function projectWritesShell(ctx, row) {
  watchFollowAll();
  const t = (k) => ctx.shell.t(k);
  const own = ctx.wsSettings?.approvals_policy != null;
  const follow = own
    ? ` <button type="button" class="den-btn sm" data-follow-all data-dn-queue data-all="${writeChoice(ctx.data?.approvals_policy)}" data-dn-action="${row.id}|follow">${t("set.workspace.approvals_policy.follow")}</button>`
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
    preview: `<p><span data-follow-line="${own ? "here" : "same"}" data-here="${t("set.workspace.approvals_policy.here")}" data-same="${t("set.workspace.approvals_policy.same")}">${t(`set.workspace.approvals_policy.${own ? "here" : "same"}`)}</span>${follow}</p>`,
  };
}
