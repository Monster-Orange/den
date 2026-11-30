
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );

export async function viewScope() {
  const v = await fetch("/api/scope", { headers: { accept: "json" } })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  return {
    scope: typeof v?.scope === "string" && v.scope ? v.scope : "all",
    inView: Array.isArray(v?.inView) ? v.inView : [],
  };
}

const t = (key, vars) => globalThis.window?.denShell?.t?.(key, vars) ?? key;

export function viewNoteHtml(view) {
  const what =
    view.scope === "all"
      ? esc(t("view.all"))
      : t("view.one", { name: `<b>${esc(view.scope)}</b>` });
  return `<span class="note view-note" data-view="${esc(view.scope)}">${t("view.note", { what })}</span>`;
}

export function viewQuery(view) {
  return view.scope === "all"
    ? ""
    : `&workspace=${encodeURIComponent(view.scope)}`;
}

export async function viewRepos(view) {
  if (view.scope === "all") return null;
  const d = await fetch("/api/workspaces", { headers: { accept: "json" } })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  const ws = d?.workspaces?.[view.scope];
  return ws ? new Set(Object.keys(ws.services ?? {})) : null;
}
