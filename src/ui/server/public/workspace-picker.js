export const EN_FALLBACK = {
  "ws.all": "All active",
  "ws.allN": "All active ({n})",
  "ws.allTip": "Every active project; a service several define is listed once",
  "ws.noneLabel": "none",
  "ws.noneYet": "No projects",
  "ws.viewTitle":
    "View: what every page shows ({ws}). A view filter only: it starts, stops and routes nothing.",
  "ws.viewTitleFocus":
    "View: what every page shows ({ws}). It starts, stops and routes nothing. Default project: {focus}.",
  "ws.pickTip":
    "Picking a project here also makes it the default, so __DEN_CLI__ commands run there.",
  "ws.defaultTag": "(default)",
};
function enT(key, vars) {
  return String(EN_FALLBACK[key] ?? key).replace(/\{(\w+)\}/g, (m, k) =>
    vars && vars[k] != null ? String(vars[k]) : m,
  );
}

function activeNames(data) {
  const active = data?.active;
  if (Array.isArray(active)) return active.filter(Boolean);
  return active ? [active] : [];
}

function focusName(data) {
  const active = activeNames(data);
  if (data?.focus) return data.focus;
  return active[0] ?? null;
}

export function wsLabel(data, slug) {
  const n = data?.workspaces?.[slug]?.name;
  return typeof n === "string" && n.trim() ? n.trim() : slug;
}

export function projectLabel(data, slug) {
  const h = hubNameOf(data, slug);
  return h || wsLabel(data, slug);
}

export function projectNameSource(data, slug) {
  return hubNameOf(data, slug) ? "hub" : "local";
}

function hubNameOf(data, slug) {
  if (data?.hubElsewhere?.[slug]) return "";
  const h = data?.workspaces?.[slug]?.hub_project?.name;
  return typeof h === "string" && h.trim() ? h.trim() : "";
}

export function hubChipModel(data, slug, hub) {
  const href = `/settings?project=${encodeURIComponent(slug)}#workspace`;
  if (data?.hubElsewhere?.[slug]) return { kind: "elsewhere", href };
  const project = hubNameOf(data, slug);
  if (!project) return null;
  return {
    kind: "linked",
    company: typeof hub?.team === "string" ? hub.team : "",
    project,
    host: String(hub?.url || "").replace(/^https?:\/\//, ""),
    href,
  };
}

export function orderProjects(slugs, data, saved = [], locale) {
  let coll;
  try {
    coll = new Intl.Collator(locale || undefined, { sensitivity: "base" });
  } catch {
    coll = new Intl.Collator(undefined, { sensitivity: "base" });
  }
  const by = (a, b) =>
    coll.compare(projectLabel(data, a), projectLabel(data, b)) ||
    (a < b ? -1 : a > b ? 1 : 0);
  const az = [...new Set(slugs)].sort(by);
  const keep = Array.isArray(saved) ? saved.filter((s) => az.includes(s)) : [];
  const out = [...new Set(keep)];
  for (const s of az) {
    if (out.includes(s)) continue;
    const at = out.findIndex((o) => by(o, s) > 0);
    if (at < 0) out.push(s);
    else out.splice(at, 0, s);
  }
  return out;
}

export function moveProject(list, slug, by) {
  const out = [...list];
  const i = out.indexOf(slug);
  if (i < 0) return out;
  if (typeof by === "number") {
    const j = i + by;
    if (j < 0 || j >= out.length) return out;
    [out[i], out[j]] = [out[j], out[i]];
    return out;
  }
  out.splice(i, 1);
  const at = by?.before ? out.indexOf(by.before) : -1;
  if (at < 0) out.push(slug);
  else out.splice(at, 0, slug);
  return out;
}

export function buildScopeMenuModel(scope, data, t = enT, locale) {
  const active = orderProjects(
    activeNames(data),
    data,
    data?.projectOrder,
    locale,
  );
  const focus = scope?.focus ?? focusName(data);
  const multi = active.length > 1;
  const selected =
    scope?.scope && scope.scope !== "all" && active.includes(scope.scope)
      ? scope.scope
      : "all";
  const inView = Array.isArray(scope?.inView) ? scope.inView : active;
  const one = multi ? (selected === "all" ? null : selected) : active[0];
  const items = [
    ...(multi
      ? [
          {
            value: "all",
            label: t("ws.allN", { n: active.length }),
            checked: selected === "all",
            focused: false,
            title: t("ws.allTip"),
          },
        ]
      : []),
    ...active.map((n) => ({
      value: n,
      label:
        n === focus
          ? `${projectLabel(data, n)} ${t("ws.defaultTag")}`
          : projectLabel(data, n),
      checked: n === one,
      focused: n === focus,
      title: t("ws.pickTip"),
    })),
  ];
  return {
    empty: !Object.keys(data?.workspaces ?? {}).length,
    label:
      active.length === 0
        ? t(
            Object.keys(data?.workspaces ?? {}).length
              ? "ws.noneLabel"
              : "ws.noneYet",
          )
        : one
          ? projectLabel(data, one)
          : t("ws.all"),
    items,
    names: Object.keys(data?.workspaces ?? {}),
    pinProject: one ?? null,
    isDefault: !!one && one === focusName(data),
    colour: one ? projectColour(data, one) : null,
    colours: projectColours(data),
    pinImplicit: !!one && !multi && scope?.scope !== one,
    focus: focus ?? null,
    title: t(focus ? "ws.viewTitleFocus" : "ws.viewTitle", {
      ws:
        inView.map((n) => projectLabel(data, n)).join(", ") ||
        t("ws.noneLabel"),
      focus: focus ? projectLabel(data, focus) : focus,
    }),
  };
}

export function ownersLabel(owners) {
  return Array.isArray(owners) && owners.length > 1
    ? ` · ${owners.join(", ")}`
    : "";
}

export const PROJECT_COLOURS = [
  "blue",
  "teal",
  "green",
  "purple",
  "pink",
  "gold",
  "brown",
  "slate",
];

const NO_COLOUR = new Set(["den-server"]);

export const PROJECT_COLOURS_KEY = "den-project-colours-at";

function colourSeed(slug) {
  let h = 2166136261;
  for (const c of String(slug)) {
    h ^= c.codePointAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h % PROJECT_COLOURS.length;
}

export function projectColours(data) {
  const saved =
    data?.projectColours && typeof data.projectColours === "object"
      ? data.projectColours
      : {};
  const out = {};
  for (const s of Object.keys(data?.workspaces ?? {})) {
    if (NO_COLOUR.has(s)) continue;
    out[s] = PROJECT_COLOURS.includes(saved[s])
      ? saved[s]
      : PROJECT_COLOURS[colourSeed(s)];
  }
  return out;
}

export function projectColour(data, slug) {
  if (!slug || NO_COLOUR.has(slug)) return null;
  return (
    projectColours(data)[slug] ?? PROJECT_COLOURS[colourSeed(slug)] ?? null
  );
}
