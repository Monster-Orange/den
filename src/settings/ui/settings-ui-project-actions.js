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

export function renderProjectCliDefault(host, ctx) {
  const ws = ctx.workspace;
  const draw = async () => {
    const d = await workspaces();
    const is = d?.focus === ws;
    host.innerHTML = is
      ? `<span class="set-state">${esc(L("set.ui.pa.isDefault", "This is the CLI's default project"))}</span>`
      : button(L("pj.makeDefault", "Make CLI default"), "data-pa-focus");
    wire(host, "[data-pa-focus]", async (b) => {
      await act(ws, "focus", b);
      await draw();
    });
  };
  void draw();
}

export function renderProjectDelete(host, ctx) {
  const ws = ctx.workspace;
  if (ws === "default") {
    host.innerHTML = `<span class="set-state">${esc(L("set.ui.pa.keepDefault", "The default project can't be deleted"))}</span>`;
    return;
  }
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

// The same three rows as the kit's action rows (the settings shell).
// `row` is the row in the reader's language; buttons fire dn:action.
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

export async function shellProjectCliDefault(ctx, row) {
  const d = await workspaces();
  const is = d?.focus === ctx.workspace;
  return {
    kind: "action",
    id: row.id,
    label: row.label,
    help: row.description,
    status: is
      ? L("set.ui.pa.isDefault", "This is the CLI's default project")
      : undefined,
    buttons: is
      ? []
      : [{ label: L("pj.makeDefault", "Make CLI default"), action: "focus" }],
  };
}

export function shellProjectDelete(ctx, row) {
  if (ctx.workspace === "default")
    return {
      kind: "action",
      id: row.id,
      label: row.label,
      help: row.description,
      status: L(
        "set.ui.pa.keepDefault",
        "The default project can't be deleted",
      ),
      buttons: [],
    };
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

// dn:action for those rows. Returns true when the pane should redraw.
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
