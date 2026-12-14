const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const CSS = `
[data-empty="no-projects"] {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--muted);
  font-size: 12px;
}
[data-empty="no-projects"] .new-ws-form {
  border-top: 0;
}
.ws-order[hidden],
.new-ws-form[hidden] {
  display: none;
}`;

export function paintNoProjects(none) {
  const content = document.getElementById("content");
  document.querySelector("[data-new-ws]").hidden = none;
  if (!none) {
    content.querySelector('[data-empty="no-projects"]')?.remove();
    return;
  }
  if (!document.getElementById("no-projects-css")) {
    const style = document.createElement("style");
    style.id = "no-projects-css";
    style.textContent = CSS;
    document.head.append(style);
  }
  const t = (key) => esc(window.denShell?.t?.(key) ?? key);
  content.innerHTML = `<div data-empty="no-projects">
    <p>${t("ws.noProjects")}</p>
    <form class="new-ws-form" onsubmit="createWorkspace(event)">
      <input placeholder="${t("pj.newPh")}" aria-label="${t("pj.newLabel")}" autocomplete="off" />
      <button type="submit">${t("sa.newProject")}</button>
    </form>
  </div>`;
}
