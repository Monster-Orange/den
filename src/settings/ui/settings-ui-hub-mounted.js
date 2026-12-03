import {
  drawHubReview,
  hostOf,
  renderHub,
  renderHubLinkAll,
} from "./settings-ui-hub-project.js";
import {
  HUB_FLASH,
  hubAddressProblem,
  offerRestart,
} from "./settings-ui-hub.js";
import { renderHubProject } from "./settings-ui-projects.js";

function holdHubAddress(el) {
  const form = el.parentElement?.querySelector(
    `form[data-den-act="${el.dataset.entry}|addr"]`,
  );
  const input = form?.querySelector('input[name="url"]');
  const save = form?.querySelector('button[type="submit"]');
  if (!input || !save || form.dataset.hubChecked) return;
  form.dataset.hubChecked = "1";
  input.insertAdjacentHTML(
    "afterend",
    `<p class="set-note set-warn" data-hub-addr-problem role="status" hidden></p>`,
  );
  const problem = form.querySelector("[data-hub-addr-problem]");
  const check = () => {
    const p = hubAddressProblem(input.value);
    problem.hidden = !p;
    problem.textContent = p || "";
    save.disabled = !!p || !input.value.trim();
  };
  input.addEventListener("input", check);
  check();
}

renderHub.mounted = (el, ctx) => {
  el.parentElement
    ?.querySelectorAll(`[data-hub-extras="${el.dataset.entry}"]`)
    .forEach((x) => x.remove());
  holdHubAddress(el);
  const b = renderHub.state;
  if (!b) return;
  const box = document.createElement("div");
  box.dataset.hubExtras = el.dataset.entry;
  el.after(box);
  if (
    b.configured &&
    (b.state || (b.connected ? "connected" : "")) === "connected"
  ) {
    const rv = document.createElement("div");
    rv.dataset.hubReviewHost = "";
    box.append(rv);
    void drawHubReview(rv, ctx, {
      sel: {},
      open: null,
      picked: "",
      company: b.team || "",
      owner: b.role ? b.role === "owner" : null,
      host: b.url ? hostOf(b.url) : "",
      role: b.role || "",
      login: b.login || "",
      result: null,
    });
  }
  const back = renderHub.back;
  void offerRestart(box, ctx, Boolean(b.connect || HUB_FLASH[back]));
};

renderHubLinkAll.mounted = (el) => {
  for (const f of el.parentElement?.querySelectorAll(
    `form[data-den-act^="${el.dataset.entry}|"]`,
  ) ?? []) {
    const link = f.querySelector('button[type="submit"]');
    if (!link) continue;
    const sync = () => {
      link.disabled = !f.querySelector('input[name="hub"]:checked');
    };
    f.addEventListener("change", sync);
    sync();
  }
};

renderHubProject.mounted = (el, ctx) => {
  const form = el.parentElement?.querySelector(
    `[data-entry="${el.dataset.entry}.create"]`,
  );
  const label = form?.querySelector(":scope > p");
  const name = form?.querySelector('[name="name"]');
  if (!label || !name) return;
  const first = name.value;
  name.addEventListener("input", () => {
    label.textContent = ctx.shell.t("hubp.createOpt", {
      name: name.value.replace(/\s+/g, " ").trim() || first,
    });
  });
};
