import { sayError } from "/say-error.js";
const EN = {
  "pj.poc.title": "Point of contact",
  "pj.poc.session": "conversation {n}",
  "pj.poc.running": "running",
  "pj.poc.stopped": "stopped",
  "pj.poc.always": "always answers under this name",
  "pj.poc.message": "Message",
  "pj.poc.change": "Change",
  "pj.poc.none": "No point of contact yet",
  "pj.poc.hint": "One per project. Only standing agents can be picked.",
  "pj.poc.current": "current conversation",
  "pj.poc.reach":
    "Messages sent to this name reach whichever conversation is running.",
  "pj.poc.send": "Send",
};

const translate = (key, vars) => {
  const found = window.denShell?.t?.(key, vars);
  if (found && found !== key) return found;
  return String(EN[key] ?? key).replace(/\{(\w+)\}/g, (m, k) =>
    vars?.[k] != null ? String(vars[k]) : m,
  );
};

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function initials(name) {
  return String(name ?? "")
    .split(/[\s_-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
}

function whoHtml(agent, t, state) {
  if (!agent)
    return `<div class="poc-grow" data-poc-none>${esc(t("pj.poc.none"))}</div>`;
  const now = state
    ? `<span class="poc-dot" aria-hidden="true"></span><span data-poc-now>${esc(t(`pj.poc.${state}`))}</span> · `
    : "";
  return (
    `<span class="poc-av" aria-hidden="true">${esc(initials(agent.name))}</span>` +
    `<div class="poc-grow"><strong>${esc(agent.name)}</strong> ` +
    `<span class="tagx">${esc(t("pj.poc.session", { n: agent.session }))}</span>` +
    `<div class="poc-dim">${now}${esc(t("pj.poc.always"))}</div></div>`
  );
}

const button = (act, label, { primary, open } = {}) =>
  `<button type="button" class="den-btn sm${primary ? " primary" : ""}" data-act="${act}" aria-expanded="${!!open}">${esc(label)}</button>`;

export function pocCardHtml(
  standing,
  { t = translate, state = "", error = "" } = {},
) {
  if (!standing?.agents?.length) return "";
  const agent = standing.agents.find((a) => a.id === standing.poc);
  const options = [{ id: "", name: "—" }, ...standing.agents]
    .map((a) =>
      a.id === ""
        ? `<option value=""${agent ? "" : " selected"}>${a.name}</option>`
        : `<option value="${esc(a.id)}"${a.id === agent?.id ? " selected" : ""}>${esc(a.name)}</option>`,
    )
    .join("");
  const stateAttr = agent && state ? ` data-poc-state="${esc(state)}"` : "";
  return (
    `<section class="poc-card" aria-labelledby="poc-h" data-poc="${esc(agent?.id ?? "")}"${agent ? ` data-poc-session="${esc(agent.session)}"` : ""}${stateAttr}>` +
    `<h3 id="poc-h">${esc(t("pj.poc.title"))}</h3>` +
    `<div class="poc-row">${whoHtml(agent, t, state)}` +
    (agent
      ? button("poc-message", t("pj.poc.message"), { primary: true })
      : "") +
    button("poc-change", t("pj.poc.change"), { open: error }) +
    `</div>` +
    (agent
      ? `<form class="poc-panel" data-panel="message" hidden><div><strong>${esc(agent.name)}</strong> <span class="poc-dim">· ${esc(t("pj.poc.current"))}</span></div>` +
        `<div class="poc-dim">${esc(t("pj.poc.reach"))}</div>` +
        `<div class="poc-send"><input name="text" class="den-input" autocomplete="off" aria-label="${esc(t("pj.poc.message"))}" placeholder="${esc(t("pj.poc.message"))}">` +
        `<button type="submit" class="den-btn sm primary" data-act="poc-send">${esc(t("pj.poc.send"))}</button></div></form>`
      : "") +
    `<div class="poc-panel" data-panel="change"${error ? "" : " hidden"}><label>${esc(t("pj.poc.title"))} <select data-poc-pick>${options}</select></label>` +
    (error ? `<div class="err" role="alert">${esc(error)}</div>` : "") +
    `<div class="poc-dim">${esc(t("pj.poc.hint"))}</div></div>` +
    `</section>`
  );
}

const getJson = async (url) => {
  const r = await fetch(url, { headers: { accept: "application/json" } });
  return r.ok ? r.json() : null;
};

async function read(ws) {
  const q = encodeURIComponent(ws);
  const [standing, live] = await Promise.all([
    getJson(`/api/workspaces/${q}/standing`),
    getJson(`/api/sessions?ws=${q}`),
  ]);
  const session = live?.sessions?.find(
    (s) => s.kind === "agent" && s.agent === standing?.poc,
  );
  const state = live
    ? session?.state === "running"
      ? "running"
      : "stopped"
    : undefined;
  return { standing, state };
}

const CSS = `
.poc-card { padding: 10px 18px; border-bottom: 1px solid var(--border); }
.poc-card h3 { font-size: 11px; color: var(--muted); margin: 0 0 6px; }
.poc-row, .poc-send { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.poc-av { width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; flex: none; background: var(--accent); color: var(--on-accent); font-weight: 600; }
.poc-grow { flex: 1; min-width: 180px; }
.poc-dim { font-size: 11px; color: var(--muted); }
.poc-dot { display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 50%; background: var(--muted); }
.poc-card[data-poc-state="running"] .poc-dot { background: var(--green); }
.poc-panel { margin-top: 10px; }
.poc-panel[hidden] { display: none; }
.poc-send input { flex: 1; min-width: 180px; }
`;

function styleCard() {
  if (document.getElementById("poc-css")) return;
  const style = document.createElement("style");
  style.id = "poc-css";
  style.textContent = CSS;
  document.head.append(style);
}

let linkUsed = false;

function openFromLink(host, ws) {
  const q = new URLSearchParams(location.search);
  if (linkUsed || q.get("edit") !== "poc" || q.get("project") !== ws) return;
  const pick = host.querySelector("[data-poc-pick]");
  if (!pick) return;
  linkUsed = true;
  pick.closest("[data-panel]").hidden = false;
  host
    .querySelector('[data-act="poc-change"]')
    .setAttribute("aria-expanded", "true");
  pick.focus();
}

export async function mountPocCard(host, ws) {
  styleCard();
  const base = `/api/workspaces/${encodeURIComponent(ws)}`;
  const draw = async (error) => {
    const { standing, state } = await read(ws).catch(() => ({}));
    if (host.isConnected)
      host.innerHTML = pocCardHtml(standing, { state, error });
  };
  host.onclick = (e) => {
    const b = e.target.closest?.(
      '[data-act="poc-message"], [data-act="poc-change"]',
    );
    if (!b) return;
    const panel = host.querySelector(
      `[data-panel="${b.dataset.act.slice(4)}"]`,
    );
    panel.hidden = !panel.hidden;
    b.setAttribute("aria-expanded", String(!panel.hidden));
  };
  host.onchange = async (e) => {
    const pick = e.target.closest?.("[data-poc-pick]");
    if (!pick) return;
    let error = "";
    await window.denShell
      .busyAction(
        "save",
        (headers) =>
          window.denShell.api(
            "PUT",
            `${base}/standing`,
            { agent: pick.value || null },
            { headers },
          ),
        { button: pick, inlineError: true, quietFail: true },
      )
      .catch((err) => {
        error = String(err?.message ?? err);
      });
    await draw(error);
  };
  host.onsubmit = async (e) => {
    e.preventDefault();
    const card = host.querySelector("[data-poc]");
    const input = e.target.elements.text;
    const text = input.value.trim();
    if (!text) return;
    const name = card.querySelector("strong").textContent;
    const sent = await window.denShell.busyAction(
      "send-message",
      (headers) =>
        window.denShell
          .api(
            "POST",
            `${base}/agents/${encodeURIComponent(card.dataset.poc)}/say`,
            { text },
            { headers },
          )
          .catch((e) => {
            throw sayError(e, name, translate);
          }),
      {
        button: e.target.querySelector('[data-act="poc-send"]'),
        vars: { name },
        inlineError: true,
      },
    );
    if (sent) input.value = "";
  };
  await draw();
  openFromLink(host, ws);
}
