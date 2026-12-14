import { L } from "./settings-common.js";

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

async function workspaces() {
  const r = await fetch("/api/workspaces", {
    headers: { accept: "application/json" },
  }).catch(() => null);
  return r?.ok ? r.json() : null;
}

function act(name, action, button) {
  const sh = window.denShell;
  return sh.busyAction(
    "save",
    (headers) =>
      sh.api("POST", "/api/workspaces", { name, action }, { headers }),
    { button },
  );
}

function button(label, attrs = "", danger = false) {
  return `<button type="button" class="den-btn sm${danger ? " danger" : ""}" ${attrs}>${esc(label)}</button>`;
}

function wire(host, sel, run) {
  const btn = host.querySelector(sel);
  if (!btn) return;
  btn.addEventListener("click", () => {
    run(btn).catch((err) => window.denShell?.errorToast?.(err));
  });
}

export function renderProjectActive(host, ctx) {
  const ws = ctx.workspace;
  const draw = async () => {
    const d = await workspaces();
    const on = (d?.active ?? []).includes(ws);
    host.innerHTML =
      `<span class="set-state">${esc(on ? L("set.ui.pa.on", "Active: its services may run") : L("set.ui.pa.off", "Not active"))}</span> ` +
      button(
        on ? L("pj.deactivate", "Deactivate") : L("pj.activate", "Activate"),
        "data-pa-toggle",
      );
    wire(host, "[data-pa-toggle]", async (b) => {
      await act(ws, on ? "deactivate" : "activate", b);
      await draw();
    });
  };
  void draw();
}

function renderDefaultProject(host) {
  const draw = async () => {
    const d = await workspaces();
    const names = Object.keys(d?.workspaces ?? {});
    const options = names.length
      ? names.map(
          (n) =>
            `<option value="${esc(n)}"${n === d.focus ? " selected" : ""}>${esc(d.workspaces[n].name ?? n)}</option>`,
        )
      : [`<option value="">${esc(L("ws.noneLabel", "none"))}</option>`];
    host.innerHTML = `<select data-default-project aria-label="${esc(L("set.workspace.cli_default", "Default project"))}"${names.length ? "" : " disabled"}>${options.join("")}</select>`;
    const pick = host.querySelector("select");
    pick.addEventListener("change", () => {
      pick.disabled = true;
      act(pick.value, "use", pick)
        .catch((err) => window.denShell?.errorToast?.(err))
        .then(draw);
    });
  };
  void draw();
}

async function shellDefaultProject(ctx, row) {
  const d = await workspaces();
  const names = Object.keys(d?.workspaces ?? {});
  return {
    kind: "picker",
    id: `${row.id}|use`,
    label: row.label,
    help: row.description,
    style: "select",
    value: d?.focus ?? "",
    options: names.length
      ? names.map((n) => ({ value: n, label: d.workspaces[n].name ?? n }))
      : [{ value: "", label: L("ws.noneLabel", "none") }],
    ...(names.length ? {} : { readOnly: true }),
  };
}

async function actDefaultProject(action, ctx, el, value) {
  if (!value) return false;
  await act(value, "use", el);
  return true;
}

function renderProjectCliDefault(host, ctx) {
  const ws = ctx.workspace;
  const draw = async () => {
    const d = await workspaces();
    const is = d?.focus === ws;
    host.innerHTML = is
      ? `<span class="set-state">${esc(L("set.ui.pa.isDefault", "This is the default project"))}</span>`
      : button(L("pj.makeDefault", "Make default"), "data-pa-focus");
    wire(host, "[data-pa-focus]", async (b) => {
      await act(ws, "focus", b);
      await draw();
    });
  };
  void draw();
}

export function renderProjectDelete(host, ctx) {
  const ws = ctx.workspace;
  host.innerHTML = button(
    L("pj.deleteDots", "Delete…"),
    "data-pa-delete",
    true,
  );
  wire(host, "[data-pa-delete]", async () => {
    const d = await workspaces();
    const { deleteProject } = await import("/project-delete.js");
    const gone = await deleteProject(ws, {
      dir: d?.resolvedDirs?.[ws] ?? null,
      others: Object.keys(d?.workspaces ?? {}),
    });
    if (gone) location.assign("/?settings=projects");
  });
}

export async function shellProjectActive(ctx, row) {
  const d = await workspaces();
  const on = (d?.active ?? []).includes(ctx.workspace);
  return {
    kind: "action",
    id: row.id,
    label: row.label,
    help: row.description,
    status: on
      ? L("set.ui.pa.on", "Active: its services may run")
      : L("set.ui.pa.off", "Not active"),
    buttons: [
      {
        label: on
          ? L("pj.deactivate", "Deactivate")
          : L("pj.activate", "Activate"),
        action: on ? "deactivate" : "activate",
      },
    ],
  };
}

async function shellProjectCliDefault(ctx, row) {
  const d = await workspaces();
  const is = d?.focus === ctx.workspace;
  return {
    kind: "action",
    id: row.id,
    label: row.label,
    help: row.description,
    status: is
      ? L("set.ui.pa.isDefault", "This is the default project")
      : undefined,
    buttons: is
      ? []
      : [{ label: L("pj.makeDefault", "Make default"), action: "focus" }],
  };
}

export function shellProjectDelete(ctx, row) {
  return {
    kind: "action",
    id: row.id,
    label: row.label,
    help: row.description,
    buttons: [
      { label: L("pj.deleteDots", "Delete…"), action: "delete", danger: true },
    ],
  };
}

export async function actProject(action, ctx, button) {
  const ws = ctx.workspace;
  if (action === "activate" || action === "deactivate" || action === "focus") {
    await act(ws, action, button);
    return true;
  }
  if (action === "delete") {
    const d = await workspaces();
    const { deleteProject } = await import("/project-delete.js");
    const gone = await deleteProject(ws, {
      dir: d?.resolvedDirs?.[ws] ?? null,
      others: Object.keys(d?.workspaces ?? {}),
    });
    if (gone) location.assign("/?settings=projects");
    return false;
  }
  return false;
}

const DEFAULT_HELP =
  "The project the den command and agents use when you don't name one.";

export const defaultProjectRow = {
  id: "projects.default",
  category: "projects",
  label: "Default project",
  description: DEFAULT_HELP,
  keywords: ["default", "project", "cli"],
  scope: "user",
  control: { type: "custom", render: renderDefaultProject },
  shell: shellDefaultProject,
  act: actDefaultProject,
  read: () => null,
};

export const cliDefaultRow = {
  id: "workspace.cli_default",
  category: "workspace",
  label: "Default project",
  description: DEFAULT_HELP,
  keywords: ["cli", "default", "focus", "project"],
  scope: "workspace",
  control: { type: "custom", render: renderProjectCliDefault },
  shell: shellProjectCliDefault,
  act: actProject,
  read: () => null,
};
