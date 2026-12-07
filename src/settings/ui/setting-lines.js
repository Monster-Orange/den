const SETS = new Set([
  "toggle",
  "toggles",
  "text",
  "picker",
  "pickers",
  "multipicker",
  "searchpicker",
  "swatch",
  "order",
  "form",
]);

const PROJECT_KEYS = {
  "workspace.editor": ["editor"],
  "workspace.approvals_policy": ["approvals_policy"],
  "workspace.approvals_watch": ["approvals_watch"],
  "workspace.approvals_critical": ["approvals_critical"],
  "workspace.hub_delivery_loop": ["hub_delivery_loop"],
  "workspace.hub_delivery_loop_extra": ["hub_delivery_loop_extra"],
  "workspace.agents_max_per_project": ["agents_max_per_project"],
};

function recordOf(r, ctx) {
  if (r.scope === "distribution") return null;
  if (PROJECT_KEYS[r.id])
    return { keys: PROJECT_KEYS[r.id], all: ctx.wsSettings?.changed };
  if (r.keys?.length) return { keys: r.keys, all: ctx.data?.changed };
  return null;
}

function newest({ keys, all }) {
  let got = null;
  for (const [k, v] of Object.entries(all ?? {}))
    if (keys.some((key) => k === key || k.startsWith(`${key}.`)))
      if (!got || v.at > got.at) got = v;
  return got;
}

export function withLines(rows, r, ctx, { t, readOnly }) {
  const record = rows && recordOf(r, ctx);
  if (!rows || (!record && !readOnly)) return rows;
  const list = [rows].flat();
  const at = list.findLastIndex((x) => SETS.has(x?.kind));
  const out = list.map((x, i) =>
    !SETS.has(x?.kind)
      ? x
      : {
          ...x,
          ...(readOnly ? { readOnly: true } : {}),
          ...(i === at && (record || r.write)
            ? { who: [t("set.ui.whoSignedIn")] }
            : {}),
          ...(i === at && record ? { last: newest(record) } : {}),
        },
  );
  return Array.isArray(rows) ? out : out[0];
}

let viewer = null;
export function viewerReadOnly() {
  viewer ??= fetch("/api/session", { cache: "no-store" })
    .then((r) => r.json())
    .then((b) => b?.view?.readOnly === true || b?.signedIn === false)
    .catch(() => false);
  return viewer;
}

export async function redrawLine(dialog, id, r, ctx, t) {
  const record = r && recordOf(r, ctx);
  const el = [...(dialog?.querySelectorAll("[data-entry]") ?? [])]
    .filter((e) => e.dataset.entry === id || e.dataset.entry === r?.id)
    .map((e) => e.querySelector('[id$="-meta"]'))
    .find(Boolean);
  if (!record || !el) return;
  const { settingMetaHtml } = await import("/kit/setting-row.js");
  el.innerHTML = settingMetaHtml({
    who: [t("set.ui.whoSignedIn")],
    last: newest(record),
    lang: document.documentElement.lang || "en",
  });
}
