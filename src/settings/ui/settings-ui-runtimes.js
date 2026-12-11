import { comboHtml } from "/page-kit/ui/combobox.js";
import { L } from "./settings-common.js";

export const escR = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

export const RUNTIME_SOURCE = {
  workspace: "project",
  setting: "global",
  "login-shell": "detected · login shell",
  PATH: "detected · PATH",
  "well-known": "detected · install directory",
  "interactive-shell": "detected · interactive shell",
};

const rtSource = (src) =>
  RUNTIME_SOURCE[src]
    ? L(`set.ui.rt.src.${src}`, RUNTIME_SOURCE[src])
    : src || "";

export function runtimeRowHtml(r, scopeWs) {
  const id = escR(r.id);
  const name =
    `<b translate="no">${escR(r.label || r.id)}</b>` +
    (r.vendor
      ? ` <span class="rt-v" translate="no">${escR(r.vendor)}</span>`
      : "") +
    (r.denTools === false
      ? ` <span class="set-tag" data-den-tools="coming">${escR(L("set.ui.rt.toolsComing", "Den tools: coming"))}</span>`
      : "");
  const set = r.source === "workspace" || r.source === "setting";
  const status = r.available
    ? r.quarantined
      ? `<span class="rt-bad" data-quarantined="true">${escR(r.version ? `${r.version} · ` : "")}${escR(rtQuarantined())}</span>`
      : `<span class="rt-ok">✓ ${escR(r.version ? r.version : L("set.ui.rt.installed", "installed"))}</span>`
    : `<span class="rt-bad">${escR(set ? r.why : L("set.ui.rt.notInstalled", "Not installed"))}</span>`;
  const where = r.path
    ? `<span class="den-mono rt-p">${escR(r.path)}</span> <span class="set-tag" data-src="${escR(r.source || "")}">${escR(rtSource(r.source))}</span>`
    : set
      ? `<span class="set-tag" data-src="${escR(r.source)}">${escR(rtSource(r.source))}</span>`
      : "";
  const mine = scopeWs ? r.source === "workspace" : r.source === "setting";
  return (
    `<div class="rt" role="listitem" data-runtime="${id}" data-available="${r.available ? "true" : "false"}">` +
    `<div class="rt-n">${name}</div>` +
    `<div class="rt-s">${status}</div>` +
    `<div class="rt-w">${where}</div>` +
    `<div class="rt-a"><button type="button" class="den-btn sm" data-set-path="${id}">${escR(L("set.ui.rt.setPath", "Set path…"))}</button>` +
    (mine
      ? ` <button type="button" class="den-btn sm" data-clear-path="${id}">${escR(L("set.ui.rt.clear", "Clear"))}</button>`
      : "") +
    `</div>` +
    `<form class="rt-f" data-path-form="${id}" hidden>` +
    `<label class="rt-fl" for="rt-in-${id}">${escR(scopeWs ? L("set.ui.rt.pathToIn", "Path to {name} for {ws}", { name: r.label || r.id, ws: scopeWs }) : L("set.ui.rt.pathToAll", "Path to {name} (every project)", { name: r.label || r.id }))}</label>` +
    `<input type="text" id="rt-in-${id}" class="den-mono" spellcheck="false" autocomplete="off" placeholder="/absolute/path/to/${escR(r.id === "den-claude" ? "claude" : r.id)}" value="${escR(mine ? r.path || "" : "")}">` +
    `<button type="submit" class="den-btn sm primary">${escR(L("set.ui.rt.save", "Save"))}</button> <button type="button" class="den-btn sm" data-cancel-path>${escR(L("set.ui.rt.cancel", "Cancel"))}</button>` +
    `<div class="rt-err" role="alert" hidden></div></form>` +
    otherCopiesHtml(r) +
    `</div>`
  );
}

const rtQuarantined = () => L("set.ui.rt.quarantined", "quarantined, not run");

function otherCopiesHtml(r) {
  const others = r.others || [];
  if (!others.length) return "";
  const name = r.label || r.id;
  return (
    `<div class="rt-o" data-others="${escR(r.id)}">` +
    `<div class="rt-oh">${escR(L("set.ui.rt.alsoFound", "Also found:"))}</div>` +
    `<div role="list">` +
    others
      .map(
        (o) =>
          `<div class="rt-oi" role="listitem" data-copy="${escR(o.path)}">` +
          `<span class="den-mono rt-p">${escR(o.path)}</span> ` +
          `<span class="rt-ov">${escR(o.version || L("set.ui.rt.versionUnknown", "version unknown"))}</span> ` +
          `<span class="set-tag" data-src="${escR(o.source)}">${escR(rtSource(o.source))}</span>` +
          (o.quarantined
            ? ` <span class="rt-bad" data-quarantined="true">${escR(rtQuarantined())}</span>`
            : "") +
          ` <button type="button" class="den-btn sm" data-pin-path="${escR(r.id)}" data-bin="${escR(o.path)}" aria-label="${escR(L("set.ui.rt.useThisFor", "Use {path} for {name}", { path: o.path, name }))}">${escR(L("set.ui.rt.useThis", "Use this"))}</button>` +
          `</div>`,
      )
      .join("") +
    `</div>` +
    `<div class="rt-err" role="alert" hidden></div>` +
    `</div>`
  );
}

export function runtimeFocusFrom(search, wss) {
  const p = new URLSearchParams(search || "");
  const ws = p.get("project") || "";
  return {
    runtime: p.get("runtime") || "",
    ws: (wss || []).includes(ws) ? ws : "",
  };
}

export function renderRuntimes(host, ctx, only = null) {
  const wss = ctx.workspaces || [];
  const focus = runtimeFocusFrom(globalThis.location?.search, wss);
  let ws = only ? (only.ws ?? "") : focus.ws;
  const draw = (rows, note) => {
    host.innerHTML =
      (only
        ? ""
        : `<div class="rt-scope"><label for="rt-ws">${escR(L("set.ui.rt.pathsFor", "Paths for"))}</label> <select id="rt-ws" data-focus-key="rt-ws">` +
          `<option value="">${escR(L("set.ui.rt.everyProject", "every project (user.yml)"))}</option>` +
          wss
            .map(
              (w) =>
                `<option value="${escR(w)}"${w === ws ? " selected" : ""}>${escR(w)} (workspaces.yml)</option>`,
            )
            .join("") +
          `</select></div>`) +
      (note ? `<div class="set-note">${escR(note)}</div>` : "") +
      `<div class="rt-list" role="list">${rows.map((r) => runtimeRowHtml(r, ws)).join("")}</div>`;
  };
  const load = () => {
    if (ctx.shell?.configInvalid?.() === true)
      return draw(
        [],
        L(
          "set.ui.rt.fixConfig",
          "Fix the config first: the runtimes are read from it.",
        ),
      );
    return ctx.shell
      .api(
        "GET",
        `/api/agents/runtimes${ws ? `?workspace=${encodeURIComponent(ws)}` : ""}`,
      )
      .then((b) => {
        draw((b?.runtimes || []).filter((r) => r.setting));
        showFocused();
      })
      .catch((e) =>
        draw(
          [],
          e?.message || L("set.ui.rt.noLoad", "The runtimes did not load."),
        ),
      );
  };
  function showFocused() {
    if (!focus.runtime) return;
    const row = [...host.querySelectorAll(".rt[data-runtime]")].find(
      (x) => x.dataset.runtime === focus.runtime,
    );
    focus.runtime = "";
    if (!row) return;
    row.dataset.focused = "true";
    row.setAttribute("tabindex", "-1");
    row.scrollIntoView?.({ block: "center" });
    row.focus?.({ preventScroll: true });
  }
  host.addEventListener("change", (e) => {
    if (e.target.id !== "rt-ws") return;
    ws = e.target.value;
    void load();
  });
  host.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const row = b.closest(".rt");
    const form = row?.querySelector(".rt-f");
    if (b.dataset.setPath && form) {
      form.hidden = false;
      form.querySelector("input").focus();
    } else if (b.hasAttribute("data-cancel-path") && form) {
      form.hidden = true;
    } else if (b.dataset.clearPath) {
      await savePath(b.dataset.clearPath, null, form, b);
    } else if (b.dataset.pinPath && b.dataset.bin) {
      await savePath(b.dataset.pinPath, b.dataset.bin, b.closest(".rt-o"), b);
    }
  });
  host.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target.closest(".rt-f");
    if (!form) return;
    const bin = form.querySelector("input").value.trim();
    if (!bin) return;
    await savePath(form.dataset.pathForm, bin, form, e.submitter);
  });
  async function savePath(id, bin, form, pressed) {
    const err = form?.querySelector(".rt-err");
    const btns = form ? [...form.querySelectorAll("button")] : [];
    btns.forEach((x) => (x.disabled = true));
    const release = window.denShell?.holdDots?.(pressed) ?? (async () => {});
    try {
      await postRuntimePath(ctx, id, ws, bin);
      await load();
    } catch (x) {
      if (err) {
        err.textContent = x?.message || L("set.ui.notSaved", "Not saved");
        err.hidden = false;
      }
    } finally {
      await release();
      btns.forEach((x) => (x.disabled = false));
    }
  }
  void load();
}

function postRuntimePath(ctx, id, ws, bin) {
  return ctx.shell.api(
    "POST",
    `/api/agents/runtimes/${encodeURIComponent(id)}/path`,
    {
      scope: ws ? "workspace" : "global",
      ...(ws ? { workspace: ws } : {}),
      bin,
    },
  );
}

const rtEditing = new Set();
const rtKey = (rowId, id) => `${rowId}|${id}`;

export async function runtimesShell(ctx, row, only) {
  const ws = only?.ws ?? "";
  const base = {
    kind: "action",
    id: row.id,
    label: row.label,
    help: row.description,
    buttons: [],
  };
  if (ctx.shell?.configInvalid?.() === true)
    return {
      ...base,
      status: L(
        "set.ui.rt.fixConfig",
        "Fix the config first: the runtimes are read from it.",
      ),
    };
  let list;
  try {
    const b = await ctx.shell.api(
      "GET",
      `/api/agents/runtimes${ws ? `?workspace=${encodeURIComponent(ws)}` : ""}`,
    );
    list = (b?.runtimes || []).filter((r) => r.setting);
  } catch {
    return { ...base, status: ctx.shell.t("set.ui.rowFailed") };
  }
  return [base, ...list.flatMap((r) => runtimeShellRows(row.id, r, ws))];
}

function runtimeShellRows(rowId, r, ws) {
  const key = rtKey(rowId, r.id);
  const name = r.label || r.id;
  const set = r.source === "workspace" || r.source === "setting";
  const mine = ws ? r.source === "workspace" : r.source === "setting";
  const status = r.available
    ? r.quarantined
      ? `${r.version ? `${r.version} · ` : ""}${rtQuarantined()}`
      : `✓ ${r.version ? r.version : L("set.ui.rt.installed", "installed")}`
    : set
      ? r.why
      : L("set.ui.rt.notInstalled", "Not installed");
  const where = [
    r.vendor || "",
    r.denTools === false ? L("set.ui.rt.toolsComing", "Den tools: coming") : "",
    r.path || "",
    r.path || set ? rtSource(r.source) : "",
  ].filter(Boolean);
  const st = `${ws}\n${key}`;
  const editing = rtEditing.has(st);
  const out = [
    {
      kind: "action",
      id: key,
      label: name,
      help: where.join(" · ") || undefined,
      status,
      buttons: [
        editing
          ? {
              label: L("set.ui.rt.cancel", "Cancel"),
              action: `${key}|cancel`,
            }
          : {
              label: L("set.ui.rt.setPath", "Set path…"),
              action: `${key}|edit`,
            },
        ...(mine
          ? [{ label: L("set.ui.rt.clear", "Clear"), action: `${key}|clear` }]
          : []),
      ],
    },
  ];
  if (editing)
    out.push({
      kind: "form",
      id: `${key}|path`,
      action: "",
      attrs: { "data-den-act": key },
      rows: [
        {
          kind: "text",
          id: `${key}|bin`,
          name: "bin",
          label: ws
            ? L("set.ui.rt.pathToIn", "Path to {name} for {ws}", { name, ws })
            : L("set.ui.rt.pathToAll", "Path to {name} (every project)", {
                name,
              }),
          placeholder: `/absolute/path/to/${r.id === "den-claude" ? "claude" : r.id}`,
          value: mine ? r.path || "" : "",
          required: true,
        },
      ],
      submit: L("set.ui.rt.save", "Save"),
    });
  const others = r.others || [];
  if (others.length)
    out.push({
      kind: "list",
      id: `${key}|others`,
      label: L("set.ui.rt.alsoFound", "Also found:"),
      rows: others.map((o) => ({
        title: o.path,
        as: "div",
        reason: escR(
          [
            o.version || L("set.ui.rt.versionUnknown", "version unknown"),
            rtSource(o.source),
            o.quarantined ? rtQuarantined() : "",
          ]
            .filter(Boolean)
            .join(" · "),
        ),
        attrs: { "data-copy": o.path },
        actions: [
          {
            label: L("set.ui.rt.useThis", "Use this"),
            action: `${key}|pin`,
            attrs: {
              "data-bin": o.path,
              "aria-label": L("set.ui.rt.useThisFor", "Use {path} for {name}", {
                path: o.path,
                name,
              }),
            },
          },
        ],
      })),
    });
  return out;
}

export async function runtimesAct(action, ctx, el, only) {
  const [rowId, id, verb] = String(action ?? "").split("|");
  if (!only || !id) return false;
  const key = `${only.ws ?? ""}\n${rtKey(rowId, id)}`;
  if (verb === "edit") rtEditing.add(key);
  else if (verb === "cancel") rtEditing.delete(key);
  if (verb === "edit" || verb === "cancel") return true;
  let bin = null;
  if (verb === "pin") bin = el?.dataset?.bin || null;
  else if (verb === "submit") {
    const f = el?.closest?.("form") ?? el;
    bin = String(f?.elements?.namedItem?.("bin")?.value ?? "").trim();
  } else if (verb !== "clear") return false;
  if (verb !== "clear" && !bin) return false;
  const release =
    verb === "submit"
      ? async () => {}
      : (globalThis.window?.denShell?.holdDots?.(el) ?? (async () => {}));
  try {
    await postRuntimePath(ctx, id, only.ws ?? "", bin);
    rtEditing.delete(key);
  } catch (x) {
    throw new Error(x?.message || "");
  } finally {
    await release();
  }
  return true;
}

export const withArticle = (w) => `${/^[aeiou]/.test(w) ? "an" : "a"} ${w}`;

export const ROT_SCOPES = [
  ["agent", "Agent", "agent id"],
  ["persona-workspace", "Persona in a project", "persona@project"],
  ["persona", "Persona", "persona id"],
  ["workspace", "Project", "project"],
  ["service", "Service", "service, as the project names it"],
];
export const ROT_KEYS = [
  ["after_compactions", "After compactions", "a number, or never"],
  ["on_due", "When due", "auto, ask or off"],
  ["on_pr_merged", "When its PR merges", "true or false"],
  ["after_context_tokens", "Context size limit", "a number, or never"],
  ["daily_hour", "Daily rotation hour", "an hour from 0 to 23, or off"],
  ["relaunch_gap_minutes", "Minutes between automatic relaunches", "1 to 1440"],
];
const ROT_TEXT_KEYS = [
  "after_context_tokens",
  "daily_hour",
  "relaunch_gap_minutes",
];
const rotVal = (v) => (v === undefined ? "" : String(v));
const rotScope = (v) => {
  const x = ROT_SCOPES.find((r) => r[0] === v);
  return x ? L(`set.ui.rot.scope.${v}`, x[1]) : v;
};
const rotKey = (k) => {
  const x = ROT_KEYS.find((r) => r[0] === k);
  return x ? L(`set.ui.rot.key.${k}`, x[1]) : k;
};
const rotAuto = () => L("set.ui.rot.auto", "Auto");
const rotAsk = () => L("set.ui.rot.ask", "Ask");
const rotOff = () => L("set.ui.off", "Off");
const rotRelaunch = () => L("set.ui.rot.relaunch", "Relaunch");
const rotKeep = () => L("set.ui.rot.keep", "Keep going");
function rotValText(k, v) {
  if (k === "on_due")
    return { auto: rotAuto, ask: rotAsk, off: rotOff }[v]?.() ?? rotVal(v);
  if (k === "on_pr_merged")
    return v === true ? rotRelaunch() : v === false ? rotKeep() : rotVal(v);
  return rotVal(v);
}

export function rotTargetName(scope, target, c = {}) {
  const find = (list, id) => (list || []).find((x) => x.id === id);
  if (scope === "agent") {
    const a = find(c.agents, target);
    return a
      ? { name: a.workspace ? `${a.name} (${a.workspace})` : a.name }
      : { name: target, gone: true };
  }
  if (scope === "persona-workspace") {
    const [pid, ws] = String(target).split("@");
    const p = find(c.personas, pid);
    const w = find(c.workspaces, ws);
    return p && w
      ? { name: `${p.name} in ${w.name}` }
      : { name: target, gone: true };
  }
  const list =
    scope === "persona"
      ? c.personas
      : scope === "workspace"
        ? c.workspaces
        : c.services;
  const x = find(list, target);
  return x ? { name: x.name } : { name: target, gone: true };
}

export function rotPickItems(kind, c = {}) {
  if (kind === "agent")
    return (c.agents || []).map((a) => ({
      id: a.id,
      label: a.name,
      sub: [a.workspace, a.state].filter(Boolean).join(" · "),
    }));
  if (kind === "persona")
    return (c.personas || []).map((p) => ({
      id: p.id,
      label: p.name,
      sub: p.category,
    }));
  if (kind === "workspace")
    return (c.workspaces || []).map((w) => ({ id: w.id, label: w.name }));
  return (c.services || []).map((x) => ({
    id: x.id,
    label: x.name,
    sub: x.workspace,
  }));
}

export function rotationValue(key, raw) {
  const v = String(raw ?? "").trim();
  if (key === "after_compactions")
    return v === "never" || v === "0"
      ? "never"
      : /^\d+$/.test(v)
        ? Number(v)
        : v;
  if (key === "after_context_tokens")
    return v === "never" || v === "0"
      ? "never"
      : /^\d+$/.test(v)
        ? Number(v)
        : v;
  if (key === "daily_hour" || key === "relaunch_gap_minutes")
    return /^\d+$/.test(v) ? Number(v) : v;
  if (key === "on_pr_merged")
    return v === "true" ? true : v === "false" ? false : v;
  return v;
}

export function rotationHtml(b) {
  const inherited = (k) =>
    b.org?.[k] !== undefined
      ? L("set.ui.rot.org", "org config: {v}", { v: rotVal(b.org[k]) }) // words-ok: moved word for word into the catalog (0.4.45)
      : L("set.ui.rot.default", "default: {v}", {
          v: rotVal(b.defaults?.[k]),
        });
  const inst = b.install || {};
  const field = (k, control) =>
    `<div class="rot-f" data-rot-key="${k}"><label for="rot-${k}">${escR(rotKey(k))}</label>${control}<span class="set-tag" data-rot-src>${escR(inst[k] !== undefined ? L("set.ui.rot.install", "this install") : inherited(k))}</span></div>`;
  const sel = (k, opts) =>
    `<select id="rot-${k}" data-focus-key="rot-${k}"><option value=""${inst[k] === undefined ? " selected" : ""}>${escR(L("set.ui.rot.inherit", "inherit ({v})", { v: rotVal(b.org?.[k] !== undefined ? b.org[k] : b.defaults?.[k]) }))}</option>` +
    opts
      .map(
        ([v, l]) =>
          `<option value="${escR(v)}"${rotVal(inst[k]) === v ? " selected" : ""}>${escR(l)}</option>`,
      )
      .join("") +
    `</select>`;
  const textField = (k) =>
    field(
      k,
      `<input type="text" id="rot-${k}" data-focus-key="rot-${k}" inputmode="numeric" spellcheck="false" autocomplete="off" placeholder="${escR(inherited(k))}" value="${escR(inst[k] === undefined ? "" : rotVal(inst[k]))}"> <button type="button" class="den-btn sm" data-rot-save="${k}">${escR(L("set.ui.save", "Save"))}</button>`,
    );
  const rows = [];
  for (const [scope, byTarget] of Object.entries(b.overrides || {}))
    for (const [target, vals] of Object.entries(byTarget || {}))
      for (const [k, v] of Object.entries(vals || {})) {
        const who = rotTargetName(scope, target, b.choices);
        const setting = rotKey(k);
        rows.push(
          `<tr data-rot-row${who.gone ? " data-rot-gone" : ""}><td data-l="${escR(L("set.ui.rot.thScope", "Scope"))}">${escR(rotScope(scope))}</td>` +
            `<td data-l="${escR(L("set.ui.rot.thFor", "For"))}"${who.gone ? ' class="rot-gone"' : ""}>${who.gone ? L("set.ui.rot.gone", "{name} (gone)", { name: `<span class="den-mono">${escR(who.name)}</span>` }) : escR(who.name)}</td>` +
            `<td data-l="${escR(L("set.ui.rot.thSetting", "Setting"))}">${escR(setting)}</td><td data-l="${escR(L("set.ui.rot.thValue", "Value"))}">${escR(rotValText(k, v))}</td>` +
            `<td class="rot-act"><button type="button" class="den-btn sm" data-rot-clear data-scope="${escR(scope)}" data-target="${escR(target)}" data-key="${escR(k)}" aria-label="${escR(L(who.gone ? "set.ui.rot.removeX" : "set.ui.rot.clearX", who.gone ? "Remove {setting} for {name}" : "Clear {setting} for {name}", { setting, name: who.name }))}">${escR(who.gone ? L("set.ui.rot.remove", "Remove") : L("set.ui.rot.clear", "Clear"))}</button></td></tr>`,
        );
      }
  return (
    `<div class="rot" data-rotation-settings>` +
    `<div class="rot-inst">` +
    textField("after_compactions") +
    field(
      "on_due",
      sel("on_due", [
        ["auto", rotAuto()],
        ["ask", rotAsk()],
        ["off", rotOff()],
      ]),
    ) +
    field(
      "on_pr_merged",
      sel("on_pr_merged", [
        ["true", rotRelaunch()],
        ["false", rotKeep()],
      ]),
    ) +
    ROT_TEXT_KEYS.map(textField).join("") +
    `</div>` +
    `<div class="tablewrap"><table class="svc rot-ov"><caption>${escR(L("set.ui.rot.caption", "Overrides (the most specific wins)"))}</caption><thead><tr><th scope="col">${escR(L("set.ui.rot.thScope", "Scope"))}</th><th scope="col">${escR(L("set.ui.rot.thFor", "For"))}</th><th scope="col">${escR(L("set.ui.rot.thSetting", "Setting"))}</th><th scope="col">${escR(L("set.ui.rot.thValue", "Value"))}</th><th scope="col"><span class="den-sr">${escR(L("set.ui.rot.thActions", "Actions"))}</span></th></tr></thead><tbody>` +
    (rows.length
      ? rows.join("")
      : `<tr><td colspan="5" class="set-note">${escR(L("set.ui.rot.none", "No overrides: every agent uses this install's values."))}</td></tr>`) +
    `</tbody></table></div>` +
    `<form class="rot-add" data-rot-add>` +
    `<span class="rot-pick"><label for="rot-a-scope">${escR(L("set.ui.rot.thScope", "Scope"))}</label> <select id="rot-a-scope">${ROT_SCOPES.map(([v]) => `<option value="${v}">${escR(rotScope(v))}</option>`).join("")}</select></span>` +
    `<span class="rot-pick" data-for="agent">${comboHtml({ id: "rot-a-agent", label: rotScope("agent"), placeholder: L("set.ui.rot.findAgent", "Type to find an agent") })}</span>` +
    `<span class="rot-pick" data-for="persona persona-workspace" hidden>${comboHtml({ id: "rot-a-persona", label: rotScope("persona"), placeholder: L("set.ui.rot.findPersona", "Type to find a persona") })}</span>` +
    `<span class="rot-pick" data-for="workspace persona-workspace" hidden>${comboHtml({ id: "rot-a-ws", label: rotScope("workspace"), placeholder: L("set.ui.rot.findProject", "Type to find a project") })}</span>` +
    `<span class="rot-pick" data-for="service" hidden>${comboHtml({ id: "rot-a-service", label: rotScope("service"), placeholder: L("set.ui.rot.findService", "Type to find a service") })}</span>` +
    `<span class="rot-pick"><label for="rot-a-key">${escR(L("set.ui.rot.thSetting", "Setting"))}</label> <select id="rot-a-key">${ROT_KEYS.map(([v]) => `<option value="${v}">${escR(rotKey(v))}</option>`).join("")}</select></span>` +
    `<span class="rot-pick" data-val="after_compactions"><label for="rot-a-n">${escR(L("set.ui.rot.thValue", "Value"))}</label> <input type="number" id="rot-a-n" min="1" max="100" step="1" value="3"> <label class="rot-never"><input type="checkbox" id="rot-a-never"> ${escR(L("set.ui.rot.never", "never"))}</label></span>` +
    `<span class="rot-pick" data-val="on_due" hidden><label for="rot-a-due">${escR(L("set.ui.rot.thValue", "Value"))}</label> <select id="rot-a-due"><option value="auto">${escR(rotAuto())}</option><option value="ask">${escR(rotAsk())}</option><option value="off">${escR(rotOff())}</option></select></span>` +
    `<span class="rot-pick" data-val="on_pr_merged" hidden><label for="rot-a-pr">${escR(L("set.ui.rot.thValue", "Value"))}</label> <select id="rot-a-pr"><option value="true">${escR(rotRelaunch())}</option><option value="false">${escR(rotKeep())}</option></select></span>` +
    ROT_TEXT_KEYS.map(
      (k) =>
        `<span class="rot-pick" data-val="${k}" hidden><label for="rot-a-${k}">${escR(L("set.ui.rot.thValue", "Value"))}</label> <input type="text" id="rot-a-${k}" inputmode="numeric" spellcheck="false" autocomplete="off"></span>`,
    ).join("") +
    `<button type="submit" class="den-btn sm primary">${escR(L("set.ui.rot.add", "Add override"))}</button></form>` +
    `<div class="rt-err" role="alert" hidden></div>` +
    `</div>`
  );
}
