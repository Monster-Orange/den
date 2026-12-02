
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


export function openPersonaEditor(o) {
  void openPersonaForm(o).catch((err) => window.denShell?.errorToast?.(err));
}

function kitCss(href) {
  if (document.querySelector(`link[href="${href}"]`)) return;
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = href;
  document.head.append(l);
}

async function openPersonaForm(o) {
  kitCss("/kit/settings-shell.css");
  const [{ formDialog }, pf] = await Promise.all([
    import("/kit/settings-shell.js"),
    import("./persona-form.js"),
  ]);
  const data = o.data;
  const src = o.src ?? null;
  const ro = Boolean(src && !o.dup && src.origin !== "local");
  const isNew = !src || Boolean(o.dup);
  const orig = pf.personaDraft(data, src, o.dup, t);
  const { kind: _k, id: _i, method: _m, action: _a, ...form } = pf.personaFormRow(data, o, t);
  const title = ro
    ? personaName(src)
    : isNew
      ? t(o.dup ? "pe.dupT" : "pe.new")
      : t("pe.edit");
  let filled = pf.roleFill(data, orig.role) ?? {
    instructions: orig.instructions,
    category: orig.category,
    permission: orig.permission,
  };
  if (isNew && !o.dup)
    filled = {
      instructions: orig.instructions,
      category: orig.category,
      permission: orig.permission,
    };
  let nameFollowsRole = isNew && !o.dup;
  let lastRole = orig.role;
  let pending = null;
  const fd = formDialog(
    { id: "pe-form-dlg", title, form },
    {
      opener: document.activeElement instanceof HTMLElement ? document.activeElement : undefined,
      validate: (id, value) =>
        id === pf.PF.allowedCommands ? pf.commandRefusal(value, t) : null,
      onAction: (action) => {
        if (action === "cancel") return fd.close();
        if (action === "delete") return void remove();
        if (action === "replace" && pending) {
          for (const [k, v] of Object.entries(pending.fill))
            fd.update(pf.PF[k], { value: v });
          filled = { ...pending.fill };
          pending = null;
          fd.update(pf.PF.role, { ask: null });
        } else if (action === "keep") {
          pending = null;
          fd.update(pf.PF.role, { ask: null });
        }
      },
      onSubmit: async (fdata) => {
        if (ro) {
          fd.close();
          openPersonaEditor({ ...o, dup: true });
          return;
        }
        const body = pf.personaBody(fdata, orig);
        const errors = pf.personaFieldErrors(body, t);
        if (Object.keys(errors).length) return { errors };
        const release =
          window.denShell?.holdDots?.(fd.form.querySelector('button[type="submit"]')) ?? (() => {});
        try {
          const r = isNew
            ? await api("POST", "/api/personas", body)
            : await api("POST", `/api/personas/${encodeURIComponent(src.id)}`, body);
          forgetPersonaDetails();
          void o.onSaved?.(r.persona);
        } catch (err) {
          const field = pf.fieldOfServerError(err?.message);
          if (field) return { errors: { [field]: err.message } };
          throw err;
        } finally {
          release();
        }
      },
    },
  );
  const f = fd.form;
  const current = () => ({
    instructions: f.elements.instructions?.value ?? "",
    category: f.elements.category?.value ?? "",
    permission: f.elements.permission?.value ?? "",
  });
  const remove = async () => {
    const release =
      window.denShell?.holdDots?.(fd.form.querySelector('[data-dn-action="delete"]')) ?? (() => {});
    try {
      await api("DELETE", `/api/personas/${encodeURIComponent(src.id)}`);
      forgetPersonaDetails();
      fd.close();
      await o.onSaved?.(null);
    } catch (err) {
      window.denShell?.errorToast?.(err);
    } finally {
      release();
    }
  };
  f.addEventListener("input", (e) => {
    if (e.isTrusted && e.target?.name === "displayName") nameFollowsRole = false;
  });
  f.addEventListener("change", (e) => {
    const n = e.target?.name;
    if (n === "role") {
      const role = e.target.value;
      if (role === lastRole) return;
      lastRole = role;
      const pick = pf.rolePick(data, { nameFollowsRole, filled, current: current() }, role);
      if (pick.ask) {
        pending = pick;
        if (pick.name?.displayName) fd.update(pf.PF.name, { value: pick.name.displayName });
        fd.update(pf.PF.role, {
          ask: {
            text: t("pf.roleAsk", { role }),
            buttons: [
              { label: t("pf.roleReplace"), action: "replace" },
              { label: t("pf.roleKeep"), action: "keep" },
            ],
          },
        });
        return;
      }
      for (const [k, v] of Object.entries(pick.fill))
        fd.update(k === "displayName" ? pf.PF.name : pf.PF[k], { value: v });
      filled = { ...pf.roleFill(data, role) };
    } else if (n === "runtime") {
      fd.update(pf.PF.model, { options: pf.modelOptions(data, e.target.value, t), value: "" });
    }
  });
  return fd.dialog;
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

const PERSONAS_ROW = "agents.personas";
let personaData = null;

const KIT_POP = () =>
  Promise.all([import("/kit/popover.js"), import("/kit/button.js")]).then(
    ([pop, btn]) => ({ ...pop, ...btn }),
  );

function personaLine(data, p) {
  return [
    p.role || p.id,
    [runtimeLabel(data, personaRuntime(data, p)), p.model]
      .filter(Boolean)
      .join(" / "),
  ]
    .filter(Boolean)
    .join(" · ");
}

export async function personasShell(ctx, row) {
  const configInvalid =
    (ctx?.shell ?? window.denShell)?.configInvalid?.() === true;
  const head = {
    kind: "action",
    id: PERSONAS_ROW,
    label: row?.label ?? t("set.agents.personas"),
    help: t("pe.what"),
    status: "",
    buttons: configInvalid
      ? []
      : [{ label: t("ag.new.newP"), action: `${PERSONAS_ROW}|new` }],
  };
  if (configInvalid) return [{ ...head, help: t("pe.configFirst") }];
  personaCss();
  const data = (personaData = normalizeData(await api("GET", "/api/personas")));
  const cats = data.categories ?? [];
  const order = [
    ...new Set([
      ...cats.map((c) => c.id),
      ...data.personas.map((p) => p.category),
    ]),
  ].filter((id) => data.personas.some((p) => p.category === id));
  return [
    head,
    ...order.map((id) => {
      const g = data.personas.filter((p) => p.category === id);
      return {
        kind: "list",
        id: `${PERSONAS_ROW}|cat|${id}`,
        label: `${categoryLabel(cats, id)} · ${g.length}`,
        rows: g.map((p) => {
          const stale = isStale(data, personaRuntime(data, p), p.model, p.version);
          return {
            id: p.id,
            title: personaName(p),
            as: "li",
            badges: [originBadge(p), ...(stale ? [newerBadge()] : [])],
            badgesInline: true,
            reason: esc(personaLine(data, p)),
            extra: p.description
              ? `<span class="pe-desc" translate="no">${esc(p.description)}</span>`
              : "",
            attrs: { "data-pid": p.id },
            actions: [
              {
                label: "⋯",
                action: `${PERSONAS_ROW}|menu|${p.id}`,
                attrs: {
                  "aria-label": t("pe.more", { n: personaName(p) }),
                  "aria-haspopup": "menu",
                },
              },
            ],
          };
        }),
      };
    }),
  ];
}

function refreshPersonas() {
  forgetPersonaDetails();
  document
    .querySelector("dialog#dn-settings")
    ?.dispatchEvent(
      new CustomEvent("dn:action", {
        bubbles: true,
        detail: { action: `${PERSONAS_ROW}|refresh`, row: PERSONAS_ROW },
      }),
    );
}

async function personaRun(x, id, anchor) {
  const data = personaData;
  if (x === "new") return void openPersonaEditor({ data, onSaved: refreshPersonas });
  const release = window.denShell?.holdDots
    ? window.denShell.holdDots(anchor)
    : () => {};
  try {
    const p = await personaDetail(id);
    if (x === "latest") {
      const sh = window.denShell;
      const body = {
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
      };
      const r = await sh.busyAction(
        "save",
        (headers) =>
          sh.api("POST", `/api/personas/${encodeURIComponent(id)}`, body, { headers }),
        { button: anchor, success: () => t("ver.usedLatest", { n: personaName(p) }) },
      );
      if (r !== undefined && r !== null) refreshPersonas();
      return;
    }
    openPersonaEditor({ data, src: p, dup: x === "dup", onSaved: refreshPersonas });
  } catch (err) {
    window.denShell?.errorToast?.(err);
  } finally {
    void release();
  }
}

async function personaMenu(anchor, id) {
  const p = personaData?.personas.find((x) => x.id === id);
  if (!p || !anchor) return;
  const kit = await KIT_POP();
  const mine = p.origin === "local";
  const stale = isStale(personaData, personaRuntime(personaData, p), p.model, p.version);
  const item = (x, label) =>
    `<button type="button" role="menuitem" class="${kit.buttonClass("ghost", "sm")} pe-mi" data-mx="${x}">${esc(label)}</button>`;
  const pop = kit.openPopover(anchor, {
    label: t("pe.more", { n: personaName(p) }),
    content:
      `<div class="pe-menu" role="menu">` +
      item(mine ? "edit" : "view", t(mine ? "pe.editB" : "pe.view")) +
      item("dup", t("pe.dup")) +
      (stale && mine ? item("latest", t("ver.use")) : "") +
      `</div>`,
  });
  pop.el.querySelector(".pe-mi")?.focus();
  pop.el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-mx]");
    if (!b) return;
    pop.close();
    void personaRun(b.dataset.mx, id, anchor);
  });
}

export async function personasAct(action, _ctx, el) {
  const [, verb, id] = String(action).split("|");
  if (verb === "refresh") return true;
  if (verb === "new") {
    await personaRun("new", null, el);
    return false;
  }
  if (verb === "menu") {
    const anchor =
      el?.closest?.("button") ??
      document.querySelector(
        `dialog#dn-settings [data-dn-action="${CSS.escape(action)}"]`,
      );
    await personaMenu(anchor, id);
    return false;
  }
  return false;
}

renderPersonasSettings.shell = personasShell;
renderPersonasSettings.act = personasAct;
