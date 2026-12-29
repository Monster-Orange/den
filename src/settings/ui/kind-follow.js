let watching = false;

function show(line, state) {
  line.dataset.kindLine = state;
  line.textContent = line.dataset[state];
}

async function previewed(button) {
  const row = button.closest("[data-dn-row]");
  if (!row) return;
  const line = row.querySelector("[data-kind-line]");
  if (!row.hasAttribute("data-dn-removing")) {
    show(line, "here");
    return;
  }
  row.removeAttribute("data-dn-removing");
  const radio = row.querySelector(`input[value="${button.dataset.all}"]`);
  if (radio) radio.checked = true;
  show(line, "same");
  button.hidden = true;
  const { kitT } = await import("/kit/strings.js");
  const tag = row.querySelector("[data-dn-tag]");
  if (tag)
    tag.textContent = kitT(document.documentElement.lang, "kit.dn.notSaved");
}

function watch() {
  if (watching) return;
  watching = true;
  document.addEventListener("click", (e) => {
    const button = e.target.closest?.("[data-kind-follow]");
    if (button) void previewed(button);
  });
  document.addEventListener("change", (e) => {
    const row = e.target.closest?.("[data-dn-row]");
    const button = row?.querySelector("[data-kind-follow][hidden]");
    if (!button) return;
    button.hidden = false;
    button.click();
  });
}

export function followPreview(t, { id, all, project }) {
  watch();
  const here = t("crit.kind.set");
  const same = t(project ? "crit.kind.sameProject" : "crit.kind.same");
  const label = t(project ? "crit.kind.followProject" : "crit.kind.follow");
  return `<p><span data-kind-line="here" data-here="${here}" data-same="${same}">${here}</span> <button type="button" class="den-btn sm" data-kind-follow data-dn-queue data-all="${all}" data-dn-action="${id}">${label}</button></p>`;
}
