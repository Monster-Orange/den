import { INTENTS, categoryLabel, commandProblem, rolePreset } from "./persona-model.js";

export const PF = {
  name: "pf-name",
  role: "pf-role",
  category: "pf-cat",
  description: "pf-desc",
  instructions: "pf-instr",
  runtime: "pf-rt",
  model: "pf-model",
  version: "pf-ver",
  permission: "pf-perm",
  allowedCommands: "pf-cmds",
  skillPacks: "pf-packs",
};

export const LIMITS = { name: 40, description: 200, instructions: 20_000 };

const FIELD_OF_ERROR = [
  [/^displayName\b|^name\b/i, PF.name],
  [/^role\b/i, PF.role],
  [/^category\b/i, PF.category],
  [/^description\b/i, PF.description],
  [/^instructions?\b/i, PF.instructions],
  [/^runtime\b/i, PF.runtime],
  [/^model\b/i, PF.model],
  [/^version\b/i, PF.version],
  [/^permission\b/i, PF.permission],
  [/^allowedCommands\b|^command\b/i, PF.allowedCommands],
  [/^skillPacks\b/i, PF.skillPacks],
];

const runtimeOf = (data, id) => (data?.runtimes ?? []).find((r) => r.id === id);
const modelOf = (data, rt, id) =>
  (runtimeOf(data, rt)?.models ?? []).find((m) => m.id === id);
const defaultRuntime = (data) =>
  (data?.runtimes ?? []).find((r) => r.default)?.id || "";

export function personaDraft(data, src, dup, t) {
  const roles = data?.roles ?? [];
  const first = roles.find((r) => r.id === "sde") ?? roles[0];
  if (!src)
    return {
      displayName: first?.id || "",
      role: first?.id || "",
      category: first?.category || "engineering",
      description: "",
      instructions: first?.instructions || "",
      runtime: defaultRuntime(data),
      model: "",
      version: "latest",
      permission: first?.mode || "ask",
      allowedCommands: [],
      skillPacks: null,
    };
  return {
    displayName: dup
      ? t("pe.copy", { n: src.displayName || src.id })
      : src.displayName || "",
    role: src.role || first?.id || "",
    category: src.category || "engineering",
    description: src.description || "",
    instructions: src.instructions || "",
    runtime: src.runtime || defaultRuntime(data),
    model: src.model || "",
    version: src.version || "latest",
    permission: src.permission || "ask",
    allowedCommands: [...(src.allowedCommands ?? [])],
    skillPacks: src.skillPacks ?? null,
  };
}

export function modelOptions(data, rt, t) {
  return [
    { value: "", label: t("pe.rtDefault") },
    ...(runtimeOf(data, rt)?.models ?? []).map((m) => ({
      value: m.id,
      label: m.label || m.id,
    })),
  ];
}

function runtimeOptions(data, t) {
  return (data?.runtimes ?? [])
    .filter((r) => r.id !== "generic")
    .map((r) => ({
      value: r.id,
      label: r.label || r.id,
      ...(r.available
        ? r.version
          ? { hint: r.version }
          : {}
        : { hint: t("rt.missing") }),
    }));
}

function versionText(data, d, t) {
  const m = modelOf(data, d.runtime, d.model);
  const stale = Boolean(
    m && d.version && d.version !== "latest" && d.version !== m.latest,
  );
  return {
    value: d.version === "latest" ? t("ver.latestP") : d.version,
    ...(stale ? { help: t("ver.newerP") } : {}),
  };
}

function presetLine(data, role, t) {
  const xs = rolePreset(data, role);
  return xs.length ? t("pf.cmdsPreset", { role, list: xs.join(", ") }) : t("pe.extraP");
}

export function personaFormRow(data, o, t) {
  const src = o.src ?? null;
  const ro = Boolean(src && !o.dup && src.origin !== "local");
  const isNew = !src || Boolean(o.dup);
  const d = personaDraft(data, src, o.dup, t);
  const roles = data?.roles ?? [];
  const cats = data?.categories ?? [];
  const lock = ro ? { readOnly: true } : {};
  const packsOn = d.skillPacks !== "off";
  return {
    kind: "form",
    id: "persona",
    method: "post",
    action: isNew ? "/api/personas" : `/api/personas/${encodeURIComponent(src.id)}`,
    submit: ro ? t("pe.dup") : isNew ? t("pf.create") : t("pe.save"),
    cancel: { label: t("ag.cancel"), action: "cancel" },
    ...(!isNew && src.origin === "local"
      ? {
          aside: {
            label: t("pe.del"),
            action: "delete",
            danger: true,
            confirm: {
              danger: true,
              title: t("pf.delT", { n: d.displayName || src.id }),
              body: t("pf.delB"),
              okLabel: t("pe.del"),
            },
          },
        }
      : {}),
    attrs: { "data-pf-mode": ro ? "view" : isNew ? "new" : "edit" },
    rows: [
      { kind: "group", label: t("pf.g.who") },
      { kind: "text", id: PF.name, name: "displayName", label: t("pe.name"), value: d.displayName, placeholder: t("pe.nameP"), required: true, maxLength: LIMITS.name, ...lock },
      {
        kind: "picker",
        id: PF.category,
        name: "category",
        label: t("pe.cat"),
        style: "select",
        value: d.category,
        options: cats.map((c) => ({ value: c.id, label: categoryLabel(cats, c.id) })),
        ...lock,
      },
      { kind: "text", id: PF.description, name: "description", label: t("pe.desc"), value: d.description, required: true, maxLength: LIMITS.description, ...lock },
      { kind: "group", label: t("pf.g.what") },
      {
        kind: "picker",
        id: PF.role,
        name: "role",
        label: t("pe.role"),
        help: t("pf.roleHelp"),
        style: "select",
        required: true,
        value: d.role,
        options: roles.map((r) => ({ value: r.id, label: r.id })),
        ...lock,
      },
      { kind: "text", id: PF.instructions, name: "instructions", label: t("pe.instr"), value: d.instructions, multiline: true, rows: 12, mono: true, required: true, maxLength: LIMITS.instructions, ...lock },
      { kind: "group", label: t("pf.g.how") },
      {
        kind: "picker",
        id: PF.runtime,
        name: "runtime",
        label: t("pe.runtime"),
        style: "select",
        value: d.runtime,
        options: runtimeOptions(data, t),
        ...lock,
      },
      {
        kind: "picker",
        id: PF.model,
        name: "model",
        label: t("pe.model"),
        style: "select",
        value: d.model,
        options: modelOptions(data, d.runtime, t),
        ...lock,
      },
      { kind: "value", id: PF.version, label: t("pe.ver"), ...versionText(data, d, t) },
      { kind: "group", label: t("pf.g.may") },
      {
        kind: "picker",
        id: PF.permission,
        name: "permission",
        label: t("pe.perms"),
        style: "seg",
        value: d.permission,
        options: INTENTS.map((m) => ({ value: m, label: t(`pm.${m}`) })),
        ...lock,
      },
      {
        kind: "multipicker",
        id: PF.allowedCommands,
        name: "allowedCommands",
        label: t("pe.extra"),
        help: presetLine(data, d.role, t),
        value: d.allowedCommands,
        groups: [],
        free: true,
        addLabel: t("pf.cmdAdd"),
        empty: t("pf.cmdNone"),
        ...lock,
      },
      {
        kind: "toggle",
        id: PF.skillPacks,
        name: "skillPacks",
        label: t("pf.packs"),
        help: Array.isArray(d.skillPacks)
          ? t("pf.packsOwn", { n: d.skillPacks.length })
          : t("pf.packsInstall"),
        checked: packsOn,
        ...lock,
      },
    ],
  };
}

export const FILLED = ["instructions", "category", "permission"];

export function roleFill(data, roleId) {
  const r = (data?.roles ?? []).find((x) => x.id === roleId);
  if (!r) return null;
  return {
    instructions: r.instructions || "",
    category: r.category || "engineering",
    permission: r.mode || "ask",
  };
}

export function rolePick(data, state, roleId) {
  const fill = roleFill(data, roleId);
  if (!fill) return { fill: {} };
  const name =
    state.nameFollowsRole ? { displayName: roleId } : {};
  const edited = FILLED.some((k) => state.current[k] !== state.filled[k]);
  if (edited) return { ask: true, fill, name };
  return { fill: { ...fill, ...name } };
}

export function commandRefusal(value, t) {
  const why = commandProblem(String(value ?? ""));
  return why ? t("pe.badCmd", { c: value }) : null;
}

export function personaBody(form, orig) {
  const one = (k) => String(form.get(k) ?? "");
  const runtime = one("runtime");
  const model = one("model");
  const moved = runtime !== orig.runtime || model !== orig.model;
  const packsOn = form.has("skillPacks") && one("skillPacks") !== "false";
  return {
    displayName: one("displayName").trim(),
    role: one("role"),
    category: one("category"),
    description: one("description").trim(),
    instructions: one("instructions"),
    runtime,
    model,
    version: moved ? "latest" : orig.version || "latest",
    permission: one("permission") || "ask",
    allowedCommands: [
      ...new Set(form.getAll("allowedCommands").map((c) => String(c).trim()).filter(Boolean)),
    ],
    ...(packsOn && Array.isArray(orig.skillPacks)
      ? {}
      : { skillPacks: packsOn ? null : "off" }),
  };
}

export function personaFieldErrors(body, t) {
  const out = {};
  if (!body.displayName) out[PF.name] = t("pf.need.name");
  if (!body.role) out[PF.role] = t("pf.need.role");
  if (!body.instructions.trim()) out[PF.instructions] = t("pf.need.instr");
  if (!body.description) out[PF.description] = t("pf.need.desc");
  const bad = body.allowedCommands.find((c) => commandProblem(c));
  if (bad) out[PF.allowedCommands] = t("pe.badCmd", { c: bad });
  return out;
}

export function fieldOfServerError(message) {
  const m = String(message ?? "");
  for (const [re, id] of FIELD_OF_ERROR) if (re.test(m)) return id;
  return null;
}
