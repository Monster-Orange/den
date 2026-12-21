import { storedAt } from "./setting-paths.js";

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

const NO_LINE = new Set(["agents.account_pairs"]);

function recordOf(r, ctx) {
  const at = storedAt(r, ctx.workspace);
  if (!at) return null;
  const all = at.project ? ctx.wsSettings?.changed : ctx.data?.changed;
  return { keys: at.paths, all };
}

let me = null;

function newest({ keys, all }) {
  let got = null;
  for (const [k, v] of Object.entries(all ?? {}))
    if (keys.some((key) => k === key || k.startsWith(`${key}.`)))
      if (!got || v.at > got.at) got = v;
  return got && { ...got, you: me != null && got.by === me };
}

export function withLines(rows, r, ctx, { t, readOnly }) {
  const record = rows && recordOf(r, ctx);
  if (!rows || NO_LINE.has(r.id) || (!record && !readOnly)) return rows;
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
    .then((b) => {
      me = typeof b?.me === "string" ? b.me : null;
      return b?.view?.readOnly === true || b?.signedIn === false;
    })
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
