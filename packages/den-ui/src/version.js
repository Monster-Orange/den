export function versionLabel(running, changelog) {
  const v =
    (typeof running === "string" && running.trim()) || changelog?.[0]?.version;
  return v ? `v${v}` : null;
}

export function setVersion(label, root = document) {
  const el = root.getElementById
    ? root.getElementById("version-pill")
    : root.querySelector("#version-pill");
  const txt = el?.querySelector(".v-txt");
  if (txt && label) {
    txt.textContent = label;
    txt.title = label;
  }
}

export function setUnread(on, root = document) {
  const pip = root.getElementById
    ? root.getElementById("v-pip")
    : root.querySelector("#v-pip");
  if (pip) pip.style.display = on ? "block" : "none";
}
