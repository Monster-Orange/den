
const t = (key, vars) => window.denShell?.t?.(key, vars) ?? key;
export const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const api = (method, url, body) => window.denShell.api(method, url, body);

export const INTENTS = ["ask", "edits", "auto", "all"];
export const ORIGINS = ["builtin", "distribution", "project", "local"];

const PREFIX_RE = /^[A-Za-z0-9][A-Za-z0-9 ._/:=@%+,-]*$/;
const PATTERN_RE = /[*?[\]^$(){}|]/;
const MAX_COMMAND_LEN = 120;

const DEN_CATEGORIES = [
  "engineering",
  "design",
  "product",
  "marketing",
  "operations",
].map((id) => ({ id, label: id, source: "den" }));

export function normalizeData(data) {
  const key = (r) => typeof r === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(r);
  const personas = (data?.personas ?? []).map((p) => ({
    ...p,
    role: key(p.role) ? p.role : undefined,
    category: p.category || "engineering",
    description: p.description ?? (key(p.role) ? "" : (p.role ?? "")),
    allowedCommands: p.allowedCommands ?? [],
  }));
  return {
    ...data,
    personas,
    runtimes: data?.runtimes ?? [],
    roles: data?.roles ?? [],
    categories: data?.categories?.length ? data.categories : DEN_CATEGORIES,
  };
}

export function commandProblem(c) {
  if ([...c].length > MAX_COMMAND_LEN) return "long";
  if (PATTERN_RE.test(c)) return "pattern";
  if (!PREFIX_RE.test(c) || /\s{2,}/.test(c) || c !== c.trim())
    return "invalid";
  return null;
}

export function splitCommands(text) {
  return [
    ...new Set(
      String(text ?? "")
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];
}

export function categoryLabel(categories, id) {
  const c = (categories ?? []).find((x) => x.id === id);
  if (!c) return id ?? "";
  return c.source === "den" ? t(`cat.${c.id}`) : c.label;
}

export function personaNameHtml(p) {
  if (p.displayName)
    return `<span translate="no">${esc(p.displayName)} <span class="role">(${esc(p.role || p.id)})</span></span>`;
  return `<span translate="no">${esc(p.id)}${p.role && p.role !== p.id ? ` <span class="role">(${esc(p.role)})</span>` : ""}</span>`;
}

export function personaName(p) {
  if (!p) return "";
  return p.displayName ? `${p.displayName} (${p.role || p.id})` : p.id;
}

const originOf = (p) => (ORIGINS.includes(p.origin) ? p.origin : "builtin");

export function originBadge(p) {
  const o = originOf(p);
  return `<span class="tagx src-${o}" title="${esc(t(`pe.src.${o}.p`))}">${esc(t(`pe.src.${o}`))}</span>`;
}

export function matchPersona(p, f, categories) {
  if (f.cat && p.category !== f.cat) return false;
  if (f.src && originOf(p) !== f.src) return false;
  if (!f.q) return true;
  const hay = [
    p.displayName,
    p.id,
    p.role,
    p.description,
    categoryLabel(categories, p.category),
  ]
    .join(" ")
    .toLowerCase();
  return f.q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

const noFilter = (f) => !f.q && !f.cat && !f.src;

export function filterBarHtml(f, ctx, personas, categories) {
  const chip = (k, v, label, n) =>
    `<button type="button" class="pfc" data-pf="${k}" data-v="${esc(v)}" aria-pressed="${(f[k] || "") === v}">${esc(label)}${n != null ? `<span class="c">${n}</span>` : ""}</button>`;
  const cats = (categories ?? []).filter((c) =>
    personas.some((p) => p.category === c.id),
  );
  return (
    `<div class="pfbar"><input type="search" id="${ctx}-q" value="${esc(f.q)}" placeholder="${esc(t("pf.search"))}" aria-label="${esc(t("pf.search"))}" autocomplete="off" spellcheck="false">` +
    `<div class="pfrow" role="group" aria-label="${esc(t("pf.cat"))}"><span class="lab">${esc(t("pf.cat"))}</span>${chip("cat", "", t("pf.all"))}` +
    cats
      .map((c) =>
        chip(
          "cat",
          c.id,
          categoryLabel(categories, c.id),
          personas.filter((p) => p.category === c.id).length,
        ),
      )
      .join("") +
    `</div><div class="pfrow" role="group" aria-label="${esc(t("pf.src"))}"><span class="lab">${esc(t("pf.src"))}</span>${chip("src", "", t("pf.all"))}` +
    ORIGINS.map((o) => chip("src", o, t(`pe.src.${o}`))).join("") +
    `</div></div>`
  );
}

export function personaListHtml(f, personas, categories, rowFn) {
  const xs = personas.filter((p) => matchPersona(p, f, categories));
  if (!xs.length)
    return `<div class="pempty">${esc(t("pf.none"))} <button type="button" class="lnk" data-x="clear">${esc(t("pf.clear"))}</button></div>`;
  if (!noFilter(f)) return xs.map(rowFn).join("");
  const order = [
    ...(categories ?? []).map((c) => c.id),
    ...new Set(xs.map((p) => p.category)),
  ];
  return [...new Set(order)]
    .filter((id) => xs.some((p) => p.category === id))
    .map((id) => {
      const g = xs.filter((p) => p.category === id);
      return `<div class="pgh"><span>${esc(categoryLabel(categories, id))}</span><span>${g.length}</span></div>${g.map(rowFn).join("")}`;
    })
    .join("");
}

const runtimeOf = (data, id) => (data?.runtimes ?? []).find((r) => r.id === id);
const runtimeLabel = (data, id) => runtimeOf(data, id)?.label || id || "";

export function personaRuntime(data, p) {
  return p?.runtime || (data?.runtimes ?? []).find((r) => r.default)?.id || "";
}

export function runtimeInstalled(data, p) {
  return runtimeOf(data, personaRuntime(data, p))?.available !== false;
}

export function rolePreset(data, role) {
  return (data?.roles ?? []).find((r) => r.id === role)?.preset ?? [];
}

export function versionLabel(v) {
  return !v || v === "latest" ? t("ver.latest") : v;
}

export function modelOf(data, runtime, model) {
  return (runtimeOf(data, runtime)?.models ?? []).find((m) => m.id === model);
}

export function isStale(data, runtime, model, version) {
  const m = modelOf(data, runtime, model);
  return Boolean(m && version && version !== "latest" && version !== m.latest);
}

const newerBadge = () =>
  `<span class="tagx warn" data-newer title="${esc(t("ver.newerP"))}">${esc(t("ver.newer"))}</span>`;

export function personaRowHtml(p, checked, data) {
  const missing = !runtimeInstalled(data, p)
    ? ` <span class="tagx warn">${esc(t("rt.notInst", { r: runtimeLabel(data, personaRuntime(data, p)) }))}</span>`
    : "";
  return (
    `<button type="button" class="pr" role="radio" data-pid="${esc(p.id)}" aria-checked="${checked}">` +
    `<span class="rd" aria-hidden="true"></span><span class="pn">${personaNameHtml(p)}${missing}</span>${originBadge(p)}` +
    `<span class="pd" translate="no">${esc(p.description || "")}</span></button>`
  );
}

export function permPreviewHtml(data, rtId, intent, preset, extras) {
  const rt = runtimeOf(data, rtId);
  const name = runtimeLabel(data, rtId);
  const perms = rt?.permissions;
  const rule = (c) =>
    perms ? perms.commandRules.map((r) => r.split("{c}").join(c)) : null;
  const line = (c, src) => {
    const why = commandProblem(c);
    const rules = why ? null : rule(c);
    const body = rules
      ? rules.map((r) => `<span class="mono">${esc(r)}</span>`).join(" ")
      : `<span class="mono gone">${esc(c)}</span> <span class="tagx warn">${esc(
          why === "pattern"
            ? t("pe.nsPat")
            : why
              ? t("pe.nsBad")
              : t("pe.ns", { r: name }),
        )}</span>`;
    return `<li data-cmd="${esc(c)}">${body} <span class="src">· ${esc(src)}</span></li>`;
  };
  const mode = perms
    ? `<li><span class="mono">${esc(perms.modes[intent] ?? "")}</span></li>`
    : `<li><span class="tagx warn">${esc(t("pe.nsMode", { r: name }))}</span></li>`;
  return (
    `<div class="pv" data-runtime="${esc(rtId)}"><b>${esc(t("pe.allows", { r: name }))}</b><ul>` +
    mode +
    preset.map((c) => line(c, t("pe.preset").toLowerCase())).join("") +
    extras.map((c) => line(c, t("pe.extraS"))).join("") +
    `</ul></div>`
  );
}

const presetChips = (preset) =>
  preset.length
    ? preset.map((c) => `<span class="pchip">${esc(c)}</span>`).join("")
    : `<span class="faint">—</span>`;

export function permBlockHtml(ctx, data, s) {
  const dis = s.disabled ? " disabled" : "";
  const preset = rolePreset(data, s.role);
  return (
    `<div class="fld"><span>${esc(t("pe.perms"))}</span><div class="seg pmode" role="radiogroup" aria-label="${esc(t("pe.perms"))}">` +
    INTENTS.map(
      (m) =>
        `<button type="button" data-pm="${m}" role="radio" aria-checked="${s.intent === m}" aria-pressed="${s.intent === m}"${dis}>${esc(t(`pm.${m}`))}</button>`,
    ).join("") +
    `</div></div>` +
    `<div class="fld"><span>${esc(t("pe.preset"))} · <span id="${ctx}-presetrole">${esc(s.role || "—")}</span></span><div class="pchips" id="${ctx}-preset">${presetChips(preset)}</div></div>` +
    `<details class="xtra" id="${ctx}-xtra"${s.extrasOpen ? " open" : ""}><summary>${esc(t("pe.extra"))} (<span id="${ctx}-xn">${s.extras.length}</span>)</summary>` +
    `<textarea id="${ctx}-tools" rows="3" spellcheck="false" aria-label="${esc(t("pe.extra"))}"${dis}>${esc(s.extras.join("\n"))}</textarea><small class="faint">${esc(t("pe.extraP"))}</small></details>` +
    `<div class="pvw" id="${ctx}-pv">${permPreviewHtml(data, s.runtime, s.intent, preset, s.extras)}</div>` +
    `<div class="helpl"><button type="button" class="lnk" data-x="raw" aria-disabled="true" title="${esc(t("pe.rawLater"))}">${esc(t("pe.raw"))}</button> <span class="tagx warn">${esc(t("pe.vendor"))}</span> <span class="tagx">${esc(t("rt.later"))}</span></div>`
  );
}

export function syncPermBlock(root, ctx, data, s) {
  const preset = rolePreset(data, s.role);
  const pv = root.querySelector(`#${ctx}-pv`);
  if (pv)
    pv.innerHTML = permPreviewHtml(data, s.runtime, s.intent, preset, s.extras);
  const xn = root.querySelector(`#${ctx}-xn`);
  if (xn) xn.textContent = String(s.extras.length);
  const pr = root.querySelector(`#${ctx}-preset`);
  if (pr) pr.innerHTML = presetChips(preset);
  const rl = root.querySelector(`#${ctx}-presetrole`);
  if (rl) rl.textContent = s.role || "—";
  for (const b of root.querySelectorAll("[data-pm]")) {
    b.setAttribute("aria-pressed", String(b.dataset.pm === s.intent));
    b.setAttribute("aria-checked", String(b.dataset.pm === s.intent));
  }
}

export function modelOptionsHtml(data, rt, cur, first) {
  const ms = runtimeOf(data, rt)?.models ?? [];
  return (
    `<option value="">${esc(first)}</option>` +
    ms
      .map(
        (m) =>
          `<option value="${esc(m.id)}"${m.id === cur ? " selected" : ""}>${esc(m.label || m.id)}</option>`,
      )
      .join("")
  );
}

export function versionOptionsHtml(data, rt, model, cur, first) {
  const m = modelOf(data, rt, model);
  const opts = [
    ...(first != null ? [["", first]] : []),
    ["latest", t("ver.latestP")],
    ...(m?.versions ?? []).map((v) => [v, v]),
  ];
  return opts
    .map(
      ([v, l]) =>
        `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(l)}</option>`,
    )
    .join("");
}

export function personaDetailHtml(p, data) {
  const rt = personaRuntime(data, p);
  const intent = p.permission || "ask";
  const preset = rolePreset(data, p.role);
  const extras = p.allowedCommands ?? [];
  const list = (xs) =>
    xs.length
      ? xs.map((x) => `<span class="mono">${esc(x)}</span>`).join(" · ")
      : esc(t("pe.noneCmd"));
  return (
    `<div class="pdet" id="ag-det"><div class="why">${originBadge(p)} ${esc(t(`pe.src.${originOf(p)}.p`))}</div>` +
    `<div><span class="k">${esc(t("pe.instr"))}</span><pre>${p.instructions == null ? esc(t("pe.loading")) : esc(p.instructions)}</pre></div>` +
    `<div><span class="k">${esc(t("pe.runtime"))}</span> <span class="mono" translate="no">${esc(runtimeLabel(data, rt))}</span> · <span class="k">${esc(t("pe.model"))}</span> <span class="mono">${esc(p.model || t("pe.rtDefault"))} · ${esc(versionLabel(p.version))}</span>${isStale(data, rt, p.model, p.version) ? ` ${newerBadge()}` : ""}</div>` +
    `<div><span class="k">${esc(t("pe.perms"))}</span> ${esc(t(`pm.${intent}`))}</div>` +
    `<div><span class="k">${esc(t("pe.preset"))}</span> ${list(preset)}</div>` +
    `<div><span class="k">${esc(t("pe.extra"))}</span> ${list(extras)}</div>` +
    `<div class="pvw">${permPreviewHtml(data, rt, intent, preset, extras)}</div></div>`
  );
}

const detailAsked = new Map();
export function personaDetail(id, ws) {
  const key = `${ws || ""}\n${id}`;
  if (!detailAsked.has(key))
    detailAsked.set(
      key,
      api(
        "GET",
        `/api/personas/${encodeURIComponent(id)}${ws ? `?workspace=${encodeURIComponent(ws)}` : ""}`,
      )
        .then((r) => r.persona)
        .catch((e) => {
          detailAsked.delete(key);
          throw e;
        }),
    );
  return detailAsked.get(key);
}
export function forgetPersonaDetails() {
  detailAsked.clear();
}

export function ownModeLabel(r) {
  if (r?.kind !== "agent" || !r.modeOwn || !r.mode) return "";
  const name = (m) => t(`pm.name.${m}`);
  return r.modeFollowed && r.modeFollowed !== r.mode
    ? t("ag.mode.ownNot", { m: name(r.mode), p: name(r.modeFollowed) })
    : t("ag.mode.own", { m: name(r.mode) });
}

export function modeLabel(r) {
  if (r?.kind !== "agent" || !r.mode) return "";
  const own = ownModeLabel(r);
  if (own) return own;
  const m = t(`pm.name.${r.mode}`);
  return r.modeSource
    ? t("ag.mode.from", { m, src: t(`ag.mode.src.${r.modeSource}`) })
    : t("ag.mode.tag", { m });
}

const AGENT_MODES = ["ask", "edits", "auto", "all"];

export function openAgentModeMenu(anchor, a, onDone) {
  const sh = window.denShell;
  const id = a.name || a.agent;
  const name = (m) => t(`pm.name.${m}`);
  const pick = (mode) => {
    if (mode === (a.own ?? null)) return;
    const m = mode ?? a.project;
    const key = mode
      ? a.stopped
        ? "ag.mode.setStopped"
        : "ag.mode.setS"
      : a.stopped
        ? "ag.mode.followStopped"
        : "ag.mode.followS";
    const url = `/api/workspaces/${encodeURIComponent(a.workspace)}/agents/${encodeURIComponent(a.agent)}/mode`;
    void sh
      .busyAction(
        "agent-mode",
        (headers) => sh.api("POST", url, { mode }, { headers }),
        {
          button: anchor,
          vars: { name: id },
          success: () => t(key, { id, m: m ? name(m) : t("ag.mode.follow") }),
        },
      )
      .then((r) => {
        if (r !== undefined && r !== null) onDone?.(r);
      });
  };
  sh.openMenu(anchor, {
    label: t("ag.mode.menu", { id }),
    items: [
      ...AGENT_MODES.map((m) => ({
        label: t(`pm.${m}`),
        checked: a.own === m,
        onSelect: () => pick(m),
      })),
      {
        label: t("ag.mode.follow"),
        checked: !a.own,
        ...(a.project ? { tag: name(a.project) } : {}),
        onSelect: () => pick(null),
      },
    ],
  });
}

export function overrideTagsHtml(r) {
  const ov = r.overrides ?? [];
  const tags = [];
  if (ov.includes("runtime") && r.runtime)
    tags.push(["", t("ov.runtime", { r: r.runtime }), "runtime"]);
  if (ov.includes("model") && r.model)
    tags.push(["", t("ov.model", { m: r.model }), "model"]);
  if (ov.includes("version") && r.version)
    tags.push([
      "",
      r.version === "latest"
        ? t("ov.latest")
        : t("ver.pinned", { v: r.version }),
      "version",
    ]);
  if (r.mode) {
    /* empty */
  } else if (r.permission === "all")
    tags.push(["warn", t("pm.tag.all"), "permission"]);
  else if (r.permission === "auto")
    tags.push(["", t("pm.tag.auto"), "permission"]);
  else if (ov.includes("permission") && r.permission)
    tags.push([
      r.permission === "ask" ? "" : "warn",
      t(`pm.tag.${r.permission}`),
      "permission",
    ]);
  if (ov.includes("allow")) tags.push(["", t("ov.tools"), "allow"]);
  if (r.newer) tags.push(["warn", t("ver.newer"), "newer"]);
  return tags
    .map(
      ([cls, label, k]) =>
        `<span class="tagx${cls ? ` ${cls}` : ""}" data-ov="${k}"${k === "newer" ? ` title="${esc(t("ver.newerOf", { v: r.newer }))}"` : ""}>${esc(label)}</span>`,
    )
    .join("");
}


function editorBody(dlg, s) {
  const v = (sel) => dlg.querySelector(sel)?.value ?? "";
  return {
    displayName: v("#pe-name").trim(),
    role: v("#pe-role"),
    category: v("#pe-cat"),
    description: v("#pe-desc").trim(),
    instructions: v("#pe-instr"),
    runtime: v("#pe-rt"),
    model: v("#pe-model"),
    version: v("#pe-ver") || "latest",
    permission: s.intent,
    allowedCommands: splitCommands(v("#pe-tools")),
    ...(v("#pe-packs") === "list"
      ? {}
      : { skillPacks: v("#pe-packs") === "off" ? "off" : null }),
  };
}

function runtimeOptionsHtml(data, cur) {
  const rts = (data?.runtimes ?? []).filter((r) => r.id !== "generic");
  const opt = (r) =>
    `<option value="${esc(r.id)}"${r.id === cur ? " selected" : ""}>${esc(r.label || r.id)}${r.available ? (r.version ? ` · ${esc(r.version)}` : "") : ` · ${esc(t("rt.missing"))}`}</option>`;
  const ins = rts.filter((r) => r.available);
  const out = rts.filter((r) => !r.available);
  return (
    `<optgroup label="${esc(t("rt.installed"))}">${ins.map(opt).join("")}</optgroup>` +
    (out.length
      ? `<optgroup label="${esc(t("rt.missing"))}">${out.map(opt).join("")}</optgroup>`
      : "")
  );
}

export function openPersonaEditor(o) {
  const data = o.data;
  const src = o.src ?? null;
  const ro = Boolean(src && !o.dup && src.origin !== "local");
  const isNew = !src || o.dup;
  const roles = data?.roles ?? [];
  const firstRole = roles.find((r) => r.id === "sde") ?? roles[0];
  const d = src
    ? {
        displayName: o.dup
          ? t("pe.copy", { n: src.displayName || src.id })
          : src.displayName || "",
        role: src.role || firstRole?.id || "",
        category: src.category || "engineering",
        description: src.description || "",
        instructions: src.instructions || "",
        runtime: src.runtime || personaRuntime(data, src),
        model: src.model || "",
        version: src.version || "latest",
        permission: src.permission || "ask",
        allowedCommands: [...(src.allowedCommands ?? [])],
        skillPacks: src.skillPacks ?? null,
      }
    : {
        displayName: "",
        role: firstRole?.id || "",
        category: firstRole?.category || "engineering",
        description: "",
        instructions: "",
        runtime: personaRuntime(data, null),
        model: "",
        version: "latest",
        permission: firstRole?.mode || "ask",
        allowedCommands: [],
        skillPacks: null,
      };
  const s = {
    intent: d.permission,
    role: d.role,
    runtime: d.runtime,
    extras: d.allowedCommands,
  };
  const dis = ro ? " disabled" : "";
  const title = ro
    ? personaName(src)
    : isNew
      ? t(o.dup ? "pe.dupT" : "pe.new")
      : t("pe.edit");
  const dlg = document.createElement("dialog");
  dlg.className = "ag-dlg pe-dlg";
  dlg.id = "pe-dlg";
  dlg.setAttribute("aria-labelledby", "pe-h");
  const cats = data?.categories ?? [];
  dlg.innerHTML =
    `<form method="dialog" id="pe-form" novalidate>` +
    `<h2 id="pe-h">${esc(title)}</h2>` +
    (ro ? `<p class="help">${originBadge(src)} ${esc(t("pe.ro"))}</p>` : "") +
    `<div class="two"><label class="fld"><span>${esc(t("pe.name"))}</span><input type="text" id="pe-name" maxlength="40" value="${esc(d.displayName)}" placeholder="${esc(t("pe.nameP"))}"${dis}></label>` +
    `<label class="fld"><span>${esc(t("pe.role"))}</span><select id="pe-role"${dis}>${roles.map((r) => `<option value="${esc(r.id)}"${r.id === d.role ? " selected" : ""}>${esc(r.id)}</option>`).join("")}</select></label></div>` +
    `<div class="helpl">${esc(t("pe.roleHelp"))}</div>` +
    `<div class="two"><label class="fld"><span>${esc(t("pe.cat"))}</span><select id="pe-cat"${dis}>${cats.map((c) => `<option value="${esc(c.id)}"${c.id === d.category ? " selected" : ""}>${esc(categoryLabel(cats, c.id))}</option>`).join("")}</select></label>` +
    `<label class="fld"><span>${esc(t("pe.desc"))}</span><input type="text" id="pe-desc" maxlength="200" value="${esc(d.description)}"${dis}></label></div>` +
    `<label class="fld"><span>${esc(t("pe.instr"))}</span><textarea id="pe-instr" rows="5" spellcheck="true"${dis}>${esc(d.instructions)}</textarea></label>` +
    `<div class="two"><label class="fld"><span>${esc(t("pe.runtime"))}</span><select id="pe-rt"${dis}>${runtimeOptionsHtml(data, d.runtime)}</select></label>` +
    `<label class="fld"><span>${esc(t("pe.model"))}</span><select id="pe-model"${dis}>${modelOptionsHtml(data, d.runtime, d.model, t("pe.rtDefault"))}</select></label></div>` +
    `<div class="two"><label class="fld"><span>${esc(t("pe.ver"))}</span><select id="pe-ver"${dis}>${versionOptionsHtml(data, d.runtime, d.model, d.version)}</select></label><span class="helpl" id="pe-newer">${isStale(data, d.runtime, d.model, d.version) ? `${newerBadge()} <button type="button" class="lnk" data-x="latest">${esc(t("ver.use"))}</button>` : ""}</span></div>` +
    `<label class="fld"><span>${esc(t("pe.packs"))}</span><select id="pe-packs"${dis}>` +
    `<option value=""${d.skillPacks === null ? " selected" : ""}>${esc(t("ag.packs.default"))}</option>` +
    `<option value="off"${d.skillPacks === "off" ? " selected" : ""}>${esc(t("ag.packs.off"))}</option>` +
    (Array.isArray(d.skillPacks)
      ? `<option value="list" selected>${esc(t("pe.packsList", { list: d.skillPacks.join(", ") }))}</option>`
      : "") +
    `</select></label>` +
    `<div class="pblk">${permBlockHtml("pe", data, { ...s, disabled: ro, extrasOpen: s.extras.length > 0 })}</div>` +
    `<p class="err" id="pe-err" role="alert" hidden></p>` +
    `<div class="btns">${!isNew && src.origin === "local" ? `<button type="button" class="den-btn" data-x="del">${esc(t("pe.del"))}</button>` : ""}<span class="sp"></span>` +
    `<button type="button" class="den-btn" data-x="cancel">${esc(t("ag.cancel"))}</button>` +
    (ro
      ? `<button type="button" class="den-btn primary" data-x="dup">${esc(t("pe.dup"))}</button>`
      : `<button type="submit" class="den-btn primary" id="pe-go">${esc(t("pe.save"))}</button>`) +
    `</div></form>`;
  document.body.append(dlg);
  const $ = (sel) => dlg.querySelector(sel);
  const close = () => {
    dlg.close?.();
    dlg.remove();
    o.onClosed?.();
  };
  dlg.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  const sync = () => {
    s.extras = splitCommands($("#pe-tools").value);
    s.role = $("#pe-role").value;
    s.runtime = $("#pe-rt").value;
    syncPermBlock(dlg, "pe", data, s);
  };
  const prev = { instr: d.instructions, intent: s.intent, cat: d.category };
  const prefill = () => {
    if (!isNew || o.dup) return;
    const r = roles.find((x) => x.id === $("#pe-role").value);
    if (!r) return;
    const ti = $("#pe-instr");
    if (ti.value === prev.instr) ti.value = prev.instr = r.instructions || "";
    if (s.intent === prev.intent) s.intent = prev.intent = r.mode || "ask";
    const cs = $("#pe-cat");
    if (cs.value === prev.cat && r.category) cs.value = prev.cat = r.category;
  };
  if (isNew && !o.dup) prefill();
  sync();
  $("#pe-role").addEventListener("change", () => {
    prefill();
    sync();
  });
  $("#pe-tools").addEventListener("input", sync);
  const newer = () => {
    $("#pe-newer").innerHTML = isStale(
      data,
      $("#pe-rt").value,
      $("#pe-model").value,
      $("#pe-ver").value,
    )
      ? `${newerBadge()} <button type="button" class="lnk" data-x="latest">${esc(t("ver.use"))}</button>`
      : "";
  };
  $("#pe-rt").addEventListener("change", () => {
    $("#pe-model").innerHTML = modelOptionsHtml(
      data,
      $("#pe-rt").value,
      "",
      t("pe.rtDefault"),
    );
    $("#pe-ver").innerHTML = versionOptionsHtml(
      data,
      $("#pe-rt").value,
      "",
      "latest",
    );
    sync();
    newer();
  });
  $("#pe-model").addEventListener("change", () => {
    $("#pe-ver").innerHTML = versionOptionsHtml(
      data,
      $("#pe-rt").value,
      $("#pe-model").value,
      "latest",
    );
    newer();
  });
  $("#pe-ver").addEventListener("change", newer);
  dlg.addEventListener("click", async (e) => {
    const pm = e.target.closest("[data-pm]");
    if (pm && !pm.disabled) {
      e.preventDefault();
      s.intent = pm.dataset.pm;
      sync();
      return;
    }
    const b = e.target.closest("[data-x]");
    if (!b) return;
    const x = b.dataset.x;
    if (x === "cancel") close();
    else if (x === "raw") window.denShell?.toast?.(t("pe.rawLater"));
    else if (x === "latest") {
      $("#pe-ver").value = "latest";
      newer();
    } else if (x === "dup") {
      close();
      openPersonaEditor({ ...o, dup: true });
    } else if (x === "del") {
      const release = window.denShell?.holdDots
        ? window.denShell.holdDots(b)
        : () => {};
      try {
        await api("DELETE", `/api/personas/${encodeURIComponent(src.id)}`);
        forgetPersonaDetails();
        window.denShell?.toast?.(t("pe.deleted", { n: personaName(src) }));
        dlg.close?.();
        dlg.remove();
        await o.onSaved?.(null);
      } catch (err) {
        showErr(err);
      } finally {
        void release();
      }
    }
  });
  const showErr = (err) => {
    const el = $("#pe-err");
    el.textContent = err?.message || String(err);
    el.hidden = false;
  };
  $("#pe-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (ro) return;
    const body = editorBody(dlg, s);
    const bad = body.allowedCommands.find((c) => commandProblem(c));
    if (bad) return showErr(new Error(t("pe.badCmd", { c: bad })));
    const go = $("#pe-go");
    const release = window.denShell?.holdDots
      ? window.denShell.holdDots(go)
      : () => {};
    try {
      const r = isNew
        ? await api("POST", "/api/personas", body)
        : await api(
            "POST",
            `/api/personas/${encodeURIComponent(src.id)}`,
            body,
          );
      forgetPersonaDetails();
      window.denShell?.toast?.(t("pe.saved", { n: personaName(r.persona) }));
      dlg.close?.();
      dlg.remove();
      await o.onSaved?.(r.persona);
    } catch (err) {
      showErr(err);
    } finally {
      void release();
    }
  });
  if (typeof dlg.showModal === "function") dlg.showModal();
  else dlg.setAttribute("open", "");
  (ro ? $('[data-x="dup"]') : $("#pe-name"))?.focus();
  return dlg;
}


const KIT = () =>
  Promise.all([
    import("/kit/list-row.js"),
    import("/kit/button.js"),
    import("/kit/filter-bar.js"),
    import("/kit/popover.js"),
  ]).then(([lr, btn, fb, pop]) => ({ ...lr, ...btn, ...fb, ...pop }));

function personaCss() {
  for (const href of ["/kit/list-row.css", "/kit/button.css", "/kit/filter-bar.css", "/kit/popover.css", "/persona-ui.css"])
    if (!document.querySelector(`link[href="${href}"]`)) {
      const l = document.createElement("link");
      l.rel = "stylesheet";
      l.href = href;
      document.head.append(l);
    }
}

export function renderPersonasSettings(host, ctx) {
  const f = { q: "", cat: [], src: [] };
  let data = null;
  let kit = null;
  let bar = null;
  const matches = (p) =>
    (!f.cat.length || f.cat.includes(p.category)) &&
    (!f.src.length || f.src.includes(originOf(p))) &&
    matchPersona(p, { q: f.q }, data.categories);
  const line = (p) => {
    const rt = personaRuntime(data, p);
    return [
      p.role || p.id,
      [runtimeLabel(data, rt), p.model].filter(Boolean).join(" / "),
    ]
      .filter(Boolean)
      .join(" · ");
  };
  const rowHtml = (p) => {
    const stale = isStale(data, personaRuntime(data, p), p.model, p.version);
    return kit.listRowHtml({
      title: personaName(p),
      as: "li",
      badges: [originBadge(p), ...(stale ? [newerBadge()] : [])],
      reason: esc(line(p)),
      extra: p.description
        ? `<span class="pe-desc" translate="no">${esc(p.description)}</span>`
        : "",
      end: `<span class="dn-k-ra"><button type="button" class="${kit.buttonClass("ghost", "sm")} pe-more" data-x="menu" aria-haspopup="menu" aria-label="${esc(t("pe.more", { n: personaName(p) }))}">⋯</button></span>`,
      attrs: { "data-pid": p.id },
    });
  };
  const drawList = () => {
    const l = host.querySelector(".pe-list");
    if (!l) return;
    const xs = data.personas.filter(matches);
    if (!xs.length) {
      l.innerHTML = `<p class="pe-empty">${esc(t("pf.none"))}</p>`;
      return;
    }
    const order = [
      ...new Set([
        ...(data.categories ?? []).map((c) => c.id),
        ...xs.map((p) => p.category),
      ]),
    ];
    l.innerHTML = order
      .filter((id) => xs.some((p) => p.category === id))
      .map((id) => {
        const g = xs.filter((p) => p.category === id);
        return (
          `<div class="dn-k-fg pe-gh"><h4 class="dn-k-fg-l">${esc(categoryLabel(data.categories, id))} <span class="pe-n">· ${g.length}</span></h4></div>` +
          `<ul class="den-lrows pe-rows" aria-label="${esc(categoryLabel(data.categories, id))}">${g.map(rowHtml).join("")}</ul>`
        );
      })
      .join("");
  };
  const facets = () => [
    {
      id: "cat",
      label: t("pf.cat"),
      options: (data.categories ?? [])
        .filter((c) => data.personas.some((p) => p.category === c.id))
        .map((c) => ({
          value: c.id,
          label: categoryLabel(data.categories, c.id),
          count: data.personas.filter((p) => p.category === c.id).length,
        })),
    },
    {
      id: "src",
      label: t("pf.src"),
      options: ORIGINS.filter((o) =>
        data.personas.some((p) => originOf(p) === o),
      ).map((o) => ({
        value: o,
        label: t(`pe.src.${o}`),
        count: data.personas.filter((p) => originOf(p) === o).length,
      })),
    },
  ];
  const draw = () => {
    bar?.destroy();
    host.innerHTML =
      `<div class="pe-set">` +
      `<div class="pe-head"><p class="pe-what">${esc(t("pe.what"))}</p>` +
      `<button type="button" class="${kit.buttonClass("secondary", "sm")}" data-x="new">${esc(t("ag.new.newP"))}</button></div>` +
      `<div class="pe-tools"><input type="search" class="dn-q pe-q" value="${esc(f.q)}" placeholder="${esc(t("pf.search"))}" aria-label="${esc(t("pf.search"))}" autocomplete="off" spellcheck="false"><div class="pe-bar"></div></div>` +
      `<div class="pe-list dn-k-list" role="group" aria-label="${esc(t("set.agents.personas"))}"></div></div>`;
    bar = kit.mountFilterBar(host.querySelector(".pe-bar"), {
      facets: facets(),
      selected: { cat: f.cat, src: f.src },
      onChange: (sel) => {
        f.cat = sel.cat ?? [];
        f.src = sel.src ?? [];
        drawList();
      },
    });
    drawList();
  };
  const load = async () => {
    if ((ctx?.shell ?? window.denShell)?.configInvalid?.() === true) {
      host.innerHTML = `<div class="set-note">${esc(t("pe.configFirst"))}</div>`;
      return;
    }
    try {
      personaCss();
      [kit, data] = await Promise.all([
        kit ?? KIT(),
        api("GET", "/api/personas").then(normalizeData),
      ]);
      draw();
    } catch (e) {
      host.innerHTML = `<div class="set-note">${esc(e?.message || t("pe.loadFail"))}</div>`;
    }
  };
  const reload = async () => {
    forgetPersonaDetails();
    await load();
  };
  const run = async (x, id, b) => {
    if (x === "new") return void openPersonaEditor({ data, onSaved: reload });
    const release = window.denShell?.holdDots
      ? window.denShell.holdDots(b)
      : () => {};
    try {
      const p = await personaDetail(id);
      if (x === "del") {
        await api("DELETE", `/api/personas/${encodeURIComponent(id)}`);
        window.denShell?.toast?.(t("pe.deleted", { n: personaName(p) }));
        return void reload();
      }
      if (x === "latest") {
        await api("POST", `/api/personas/${encodeURIComponent(id)}`, {
          displayName: p.displayName || "",
          role: p.role,
          category: p.category,
          description: p.description,
          instructions: p.instructions,
          runtime: personaRuntime(data, p),
          model: p.model || "",
          version: "latest",
          permission: p.permission || "ask",
          allowedCommands: p.allowedCommands ?? [],
        });
        window.denShell?.toast?.(t("ver.usedLatest", { n: personaName(p) }));
        return void reload();
      }
      openPersonaEditor({ data, src: p, dup: x === "dup", onSaved: reload });
    } catch (err) {
      window.denShell?.errorToast?.(err);
    } finally {
      void release();
    }
  };
  const menu = (anchor, id) => {
    const p = data.personas.find((x) => x.id === id);
    if (!p) return;
    const mine = p.origin === "local";
    const stale = isStale(data, personaRuntime(data, p), p.model, p.version);
    const item = (x, label, danger) =>
      `<button type="button" role="menuitem" class="${kit.buttonClass(danger ? "danger" : "ghost", "sm")} pe-mi" data-mx="${x}">${esc(label)}</button>`;
    const pop = kit.openPopover(anchor, {
      label: t("pe.more", { n: personaName(p) }),
      content:
        `<div class="pe-menu" role="menu">` +
        item(mine ? "edit" : "view", t(mine ? "pe.editB" : "pe.view")) +
        item("dup", t("pe.dup")) +
        (stale && mine ? item("latest", t("ver.use")) : "") +
        (mine ? item("del", t("pe.del"), true) : "") +
        `</div>`,
    });
    pop.el.querySelector(".pe-mi")?.focus();
    pop.el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-mx]");
      if (!b) return;
      pop.close();
      void run(b.dataset.mx, id, anchor);
    });
  };
  host.addEventListener("input", (e) => {
    if (!e.target.matches?.(".pe-q")) return;
    f.q = e.target.value;
    drawList();
  });
  host.addEventListener("click", (e) => {
    const b = e.target.closest("[data-x]");
    if (!b) return;
    if (b.dataset.x === "new") return void run("new", null, b);
    if (b.dataset.x === "menu")
      return menu(b, b.closest("[data-pid]")?.dataset.pid);
  });
  void load();
}
