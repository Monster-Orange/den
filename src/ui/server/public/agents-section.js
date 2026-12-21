import { fillStartForm, quarantineNext, wireQuarantine } from "/agent-start.js";
import { timeHtml } from "/kit/time.js";

const t = (key, vars) => window.denShell?.t?.(key, vars) ?? key;
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const api = (method, url, body, opts) =>
  window.denShell.api(method, url, body, opts);
const base = (ws) => `/api/workspaces/${encodeURIComponent(ws)}/agents`;

const REFRESH_MS = 15_000;
const STOPPING_MS = 1_000;

let current = null;
let personasAsked = null;

export function agentsSectionHtml(ws) {
  return `<section class="agents" id="agents-section" data-ws="${esc(ws)}" aria-labelledby="agents-h">
            <div class="ag-head">
              <h2 class="den-sec" id="agents-h">${esc(t("ag.title"))}</h2>
              <a href="/agents?project=${encodeURIComponent(ws)}" id="agents-open-all">${esc(t("ws.openAgents"))}</a>
            </div>
            <p class="agents-err" id="agents-err" role="alert" hidden></p>
            <div class="tablewrap" tabindex="0" role="region" aria-labelledby="agents-cap">
              <table class="svc" id="agent-table">
                <caption id="agents-cap">${esc(t("ag.caption", { ws }))}</caption>
                <thead><tr>
                  <th scope="col">${esc(t("ag.col.agent"))}</th>
                  <th scope="col">${esc(t("ag.col.runtime"))}</th>
                  <th scope="col">${esc(t("ag.col.state"))}</th>
                  <th scope="col">${esc(t("ag.col.cwd"))}</th>
                  <th scope="col">${esc(t("ag.col.started"))}</th>
                  <th scope="col"><span class="tbl-sr">${esc(t("ag.col.actions"))}</span></th>
                </tr></thead>
                <tbody><tr class="tbl-none"><td colspan="6">${esc(t("ag.loading"))}</td></tr></tbody>
              </table>
            </div>
            <div class="tbl-foot">
              <button type="button" class="add-svc-open-btn" id="agent-start-open" data-toast-clear aria-expanded="false" aria-controls="agent-start-form">${esc(t("ag.start"))}</button>
              <form class="agent-form" id="agent-start-form" hidden>
                <label>${esc(t("ag.persona"))} <select class="form-sel" name="persona" required></select></label>
                <label>${esc(t("ag.runtime"))} <select class="form-sel" name="runtime"></select></label>
                <p class="agent-form-help" data-persona-help hidden></p>
                <p class="agent-form-help" data-hub-personas hidden></p>
                <p class="agent-form-help" data-no-personas hidden>${esc(t("pe.noneYet"))} <a id="agent-new-persona" href="/settings#agents.personas">${esc(t("ag.new.newP"))}</a></p>
                <p class="agent-form-ready" data-runtime-ready role="status" hidden></p>
                <button type="submit" class="den-btn sm primary" id="agent-start-go">${esc(t("ag.go"))}</button>
                <button type="button" class="den-btn sm" data-agent-cancel>${esc(t("ag.cancel"))}</button>
              </form>
            </div>
          </section>`;
}

function stateText(state) {
  const m = /^exited(?: \((-?\d+)\))?$/.exec(state);
  if (m)
    return m[1] === undefined
      ? t("ag.state.exited")
      : t("ag.state.exitedCode", { code: m[1] });
  return ["running", "stopping", "stopped", "ended", "interrupted"].includes(
    state,
  )
    ? t(`ag.state.${state}`)
    : state;
}

function stateCell(state) {
  const cls =
    state === "running"
      ? { tone: " ok", dot: "" }
      : state === "stopping"
        ? { tone: "", dot: "pending" }
        : /^exited \((?!0\))/.test(state)
          ? { tone: " bad", dot: "bad" }
          : { tone: "", dot: "off" };
  return `<span class="tbl-health${cls.tone}" data-state="${esc(state)}"><span class="den-dot ${cls.dot}" aria-hidden="true"></span><span class="tbl-ht">${esc(stateText(state))}</span></span>`;
}

function when(iso) {
  return timeHtml(iso) || "—";
}

function rowHtml(r) {
  const running = r.state === "running" || r.state === "stopping";
  const btn = (act, label, name) =>
    `<button type="button" class="den-btn sm tbl-btn" data-agent-act="${act}" data-id="${esc(r.agent)}" aria-label="${esc(name)}">${esc(label)}</button>`;
  const sid = r.session?.ref?.id;
  const open = sid
    ? `<a class="den-btn sm tbl-btn" data-agent-open href="/agents?open=${encodeURIComponent(sid)}" aria-label="${esc(t("ag.openName", { id: r.agent }))}">${esc(t("ag.open"))}</a>`
    : "";
  const acts =
    open +
    (running
      ? btn("stop", t("ag.stop"), t("ag.stopName", { id: r.agent }))
      : "") +
    (r.resumable
      ? btn("resume", t("ag.resume"), t("ag.resumeName", { id: r.agent }))
      : "");
  const persona = r.persona
    ? ` <span class="tbl-muted">${esc(t("ag.personaOf", { persona: r.persona }))}</span>`
    : "";
  const model = r.model
    ? ` <span class="tbl-muted">· ${esc(r.model)}</span>`
    : "";
  return `<tr class="agent" data-agent="${esc(r.agent)}" data-state="${esc(r.state)}">
              <th scope="row">${r.displayName ? `<span class="repo-name">${esc(r.displayName)}</span> <span class="tbl-muted">${esc(r.agent)}</span>` : `<span class="repo-name">${esc(r.agent)}</span>`}${persona}</th>
              <td class="tbl-mono">${esc(r.runtime ?? "—")}${model}</td>
              <td>${stateCell(r.state)}</td>
              <td class="tbl-mono tbl-muted agent-cwd" title="${esc(r.cwd ?? "")}">${esc(r.cwd ?? "—")}</td>
              <td class="tbl-muted">${when(r.startedAt)}</td>
              <td><div class="tbl-acts">${acts}</div></td>
            </tr>`;
}

function paint(ws, rows) {
  const sec = document.getElementById("agents-section");
  if (!sec || sec.dataset.ws !== ws) return;
  const body = sec.querySelector("#agent-table tbody");
  body.innerHTML = rows.length
    ? rows.map(rowHtml).join("")
    : `<tr class="tbl-none"><td colspan="6">${esc(t("ag.none"))} <a class="den-btn primary sm" data-act="new-agent" href="/agents?project=${encodeURIComponent(ws)}&amp;start=1">${esc(t("ag.new"))}</a></td></tr>`;
  const count = document.getElementById("ws-agents-count");
  if (count) {
    count.textContent = t("ag.count", { n: rows.length });
    count.hidden = false;
  }
}

async function refresh(ws) {
  if (!current || current.ws !== ws) return;
  clearTimeout(current.timer);
  let rows = current.rows;
  try {
    const data = await api("GET", base(ws));
    rows = Array.isArray(data?.agents) ? data.agents : [];
    if (current) current.error = "";
  } catch (err) {
    if (current) {
      current.failed = true;
      current.error = t("ag.listFailed", {
        err: err?.message || String(err),
      });
    }
  }
  if (!current || current.ws !== ws) return;
  current.rows = rows;
  paint(ws, rows);
  const errEl = document.getElementById("agents-err");
  if (errEl) {
    errEl.textContent = current.error || "";
    errEl.hidden = !current.error;
  }
  if (!document.getElementById("agents-section")) return;
  const soon = rows.some((r) => r.state === "stopping");
  current.timer = setTimeout(
    () => {
      if (!document.hidden) void refresh(ws);
      else if (current)
        current.timer = setTimeout(() => refresh(ws), REFRESH_MS);
    },
    soon ? STOPPING_MS : REFRESH_MS,
  );
}

function fillForm(form, data) {
  fillStartForm(form, data, t);
  wireQuarantine(form.querySelector("[data-runtime-ready]"), {
    api,
    t,
    reload: async () => {
      personasAsked = api("GET", "/api/personas").catch((err) => {
        personasAsked = null;
        throw err;
      });
      fillForm(form, await personasAsked);
    },
  });
}

async function openForm(sec) {
  const form = sec.querySelector("#agent-start-form");
  const open = sec.querySelector("#agent-start-open");
  if (!form.hidden) {
    form.hidden = true;
    open.setAttribute("aria-expanded", "false");
    return;
  }
  personasAsked ??= api("GET", "/api/personas").catch((err) => {
    personasAsked = null;
    throw err;
  });
  let data;
  try {
    data = await personasAsked;
  } catch (err) {
    window.denShell?.errorToast?.(err);
    return;
  }
  fillForm(form, data);
  form.hidden = false;
  open.setAttribute("aria-expanded", "true");
  form.querySelector('select[name="persona"]').focus();
}

async function act(ws, verb, id, button) {
  const release = window.denShell?.holdDots
    ? window.denShell.holdDots(button)
    : () => {};
  try {
    const out = await api(
      "POST",
      `${base(ws)}/${encodeURIComponent(id)}/${verb}`,
    );
    window.denShell?.toast?.(
      t(
        verb === "stop"
          ? out?.stillStopping
            ? "ag.stillStopping"
            : "ag.stopped"
          : out?.fresh
            ? "ag.resumedFresh"
            : "ag.resumed",
        { id },
      ),
    );
  } catch (err) {
    const next = quarantineNext(err, t, ws);
    if (next && window.denShell?.toastAction)
      window.denShell.toastAction(
        err.message,
        next.label,
        () => location.assign(next.href),
        20_000,
      );
    else window.denShell?.errorToast?.(err);
  }
  try {
    await refresh(ws);
  } finally {
    void release();
  }
}

async function start(ws, form) {
  const go = form.querySelector("#agent-start-go");
  const persona = form.querySelector('select[name="persona"]').value;
  const runtime = form.querySelector('select[name="runtime"]').value;
  if (!persona) return;
  const r = await window.denShell.busyAction(
    "start-agent",
    (headers) =>
      api(
        "POST",
        base(ws),
        { persona, ...(runtime ? { runtime } : {}) },
        { headers },
      ),
    {
      button: go,
      vars: { name: persona },
      success: (o) => t("ag.started", { id: o?.agent?.id ?? persona }),
      next: (err) => quarantineNext(err, t, ws),
    },
  );
  if (r) {
    form.hidden = true;
    form
      .closest("section")
      ?.querySelector("#agent-start-open")
      ?.setAttribute("aria-expanded", "false");
  }
  await refresh(ws);
}

function mountPoc(ws) {
  const bar = document.querySelector(".cmd-bar");
  if (!bar) return;
  const host = document.createElement("div");
  host.id = "ws-poc";
  bar.before(host);
  void import("/poc-card.js").then((m) => m.mountPocCard(host, ws));
}

export function mountAgents(ws) {
  const sec = document.getElementById("agents-section");
  if (!sec || sec.dataset.ws !== ws) return;
  if (current) clearTimeout(current.timer);
  current = { ws, rows: [], timer: null, failed: false, error: "" };
  mountPoc(ws);
  sec.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || !sec.contains(b)) return;
    if (b.id === "agent-start-open") return void openForm(sec);
    if (b.hasAttribute("data-agent-cancel")) {
      sec.querySelector("#agent-start-form").hidden = true;
      sec
        .querySelector("#agent-start-open")
        .setAttribute("aria-expanded", "false");
      return;
    }
    const verb = b.dataset.agentAct;
    if (verb === "stop" || verb === "resume")
      void act(ws, verb, b.dataset.id, b);
  });
  sec.querySelector("#agent-start-form").addEventListener("submit", (e) => {
    e.preventDefault();
    void start(ws, e.currentTarget);
  });
  void refresh(ws);
}
