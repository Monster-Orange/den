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
  gap: 10px;
  padding: 24px 16px;
  text-align: center;
}
[data-empty="no-projects"] h2,
[data-empty="no-projects"] p {
  margin: 0;
}
[data-empty="no-projects"] p {
  color: var(--muted);
  max-width: 44ch;
}
[data-empty="no-projects"] .new-ws-form {
  border-top: 0;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
}
[data-empty="no-projects"] label {
  width: 100%;
}
[data-empty="no-projects"] input {
  flex: 0 1 240px;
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
    <h2>${t("ws.noProjects")}</h2>
    <p>${t("ws.projectIs")}</p>
    <form class="new-ws-form" onsubmit="createWorkspace(event)">
      <label for="np-name">${t("pj.newLabel")}</label>
      <input id="np-name" placeholder="${t("pj.newPh")}" autocomplete="off" />
      <button type="submit">${t("sa.newProject")}</button>
      <a class="den-btn" href="/server-agent" data-ask-agent>${t("ws.askAgent")}</a>
    </form>
  </div>`;
}
