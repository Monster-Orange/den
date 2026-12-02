import { L, escHtml } from "./settings-common.js";
import { appKeyWhen } from "./settings-ui-access.js";

const SEP = "|";

const busyPost = (shell, path, body, button) =>
  shell.busyAction(
    "save",
    (headers) => shell.api("POST", path, body, { headers }),
    { button },
  );

const verbOf = (action) => {
  const [, verb, ...rest] = String(action ?? "").split(SEP);
  return { verb, item: rest.join(SEP) };
};
const formOf = (el) =>
  el instanceof HTMLFormElement ? el : (el?.closest?.("form") ?? null);
const submitOf = (f) => f?.querySelector('button[type="submit"]') ?? undefined;
const usedText = (x) =>
  x.lastUsedAt
    ? L("set.ui.appKeyUsed", "last used {when}", {
        when: appKeyWhen(x.lastUsedAt),
      })
    : L("set.ui.appKeyUnused", "never used");
const revokedText = (x) =>
  L("set.ui.appKeyRevoked", "revoked {when}", {
    when: appKeyWhen(x.revokedAt),
  });
const getList = (ctx, path) =>
  ctx.shell
    .api("GET", path)
    .then((b) => ({ ok: true, b: b || {} }))
    .catch(() => ({ ok: false, b: {} }));

export function skillPackEdits(pack, checked) {
  const on = new Set(checked);
  const dflt = pack.skills.filter((s) => s.byDefault).map((s) => s.name);
  const k = `skill_packs.${pack.name}`;
  if ([...on].every((s) => dflt.includes(s))) {
    const exclude = dflt.filter((s) => !on.has(s));
    return [
      { key: `${k}.skills`, value: null },
      { key: `${k}.exclude`, value: exclude.length ? exclude : null },
    ];
  }
  return [
    { key: `${k}.skills`, value: [...on].sort() },
    { key: `${k}.exclude`, value: null },
  ];
}

export function drawSkillPack(host, ctx, api, name) {
  const p = ctx.data?.skill_packs?.packs?.find((x) => x.name === name);
  if (!p) {
    host.innerHTML = "";
    return;
  }
  const id = `set-sp-${name}`;
  const tree = `${p.source}/tree/${p.commit}/${p.path}`;
  const licence = `${p.source}/blob/${p.commit}/${p.path}/LICENSE`;
  const skills = p.skills
    .map(
      (s) =>
        `<li><label><input type="checkbox" data-skill="${escHtml(s.name)}"${s.on ? " checked" : ""}> <code>${escHtml(s.name)}</code></label>` +
        (s.description
          ? ` <span class="set-note" translate="no">${escHtml(s.description)}</span>`
          : "") +
        `</li>`,
    )
    .join("");
  host.innerHTML =
    `<div style="flex-basis:100%">` +
    `<label><input type="checkbox" id="${id}-on"${p.on ? " checked" : ""}> ${escHtml(L("set.ui.skillPackOn", "On"))}</label>` +
    `<div class="set-note"><span translate="no">${escHtml(p.license)}, ${escHtml(p.copyright)}</span> · <a href="${escHtml(licence)}" target="_blank" rel="noopener">${escHtml(L("set.ui.skillPackLicence", "Licence"))}</a> · ` +
    `${escHtml(L("set.ui.skillPackPin", "pinned at"))} <a href="${escHtml(tree)}" target="_blank" rel="noopener"><code>${escHtml(p.commit.slice(0, 7))}</code></a> · ` +
    `${escHtml(L("set.ui.skillPackOnCount", "{n} skills on", { n: p.skillsOn }))}</div>` +
    `<div class="set-note">${escHtml(L("set.ui.skillPackCost", "Adds about {n} tokens to each agent's start", { n: p.tokens }))}</div>` +
    `<details id="${id}-skills"><summary>${escHtml(L("set.ui.skillPackSkills", "Skills"))}</summary>` +
    `<button type="button" class="den-btn sm" id="${id}-all">${escHtml(L("set.ui.skillPackAll", "All"))}</button> ` +
    `<button type="button" class="den-btn sm" id="${id}-none">${escHtml(L("set.ui.skillPackNone", "None"))}</button>` +
    `<ul style="list-style:none;padding-left:0">${skills}</ul></details></div>`;
  const boxes = () => [...host.querySelectorAll("input[data-skill]")];
  const saveChecked = () =>
    void api.save(
      skillPackEdits(
        p,
        boxes()
          .filter((b) => b.checked)
          .map((b) => b.dataset.skill),
      ),
    );
  host.querySelector(`#${id}-on`).addEventListener("change", (e) => {
    void api.save({
      key: `skill_packs.${name}.on`,
      value: e.target.checked ? null : false,
    });
  });
  for (const b of boxes()) b.addEventListener("change", saveChecked);
  host.querySelector(`#${id}-all`).addEventListener("click", () => {
    const dflt = new Set(
      p.skills.filter((s) => s.byDefault).map((s) => s.name),
    );
    for (const b of boxes()) b.checked = dflt.has(b.dataset.skill);
    void api.save([
      { key: `skill_packs.${name}.skills`, value: null },
      { key: `skill_packs.${name}.exclude`, value: null },
    ]);
  });
  host.querySelector(`#${id}-none`).addEventListener("click", () => {
    for (const b of boxes()) b.checked = false;
    void api.save([
      { key: `skill_packs.${name}.skills`, value: null },
      {
        key: `skill_packs.${name}.exclude`,
        value: p.skills.filter((s) => s.byDefault).map((s) => s.name),
      },
    ]);
  });
}

export function skillPackShell(ctx, row, name) {
  const p = ctx.data?.skill_packs?.packs?.find((x) => x.name === name);
  if (!p)
    return {
      kind: "action",
      id: row.id,
      label: row.label,
      help: row.description?.split(" __DEN_CLI__")[0],
      status: ctx.shell.t("set.ui.rowFailed"),
      buttons: [],
    };
  const tree = `${p.source}/tree/${p.commit}/${p.path}`;
  const licence = `${p.source}/blob/${p.commit}/${p.path}/LICENSE`;
  return [
    {
      kind: "toggle",
      instant: true,
      id: `${row.id}|on`,
      label: row.label,
      help: row.description?.split(" __DEN_CLI__")[0],
      checked: !!p.on,
    },
    {
      kind: "note",
      id: `${row.id}.about`,
      html:
        `<p class="dn-k-h"><span translate="no">${escHtml(p.license)}, ${escHtml(p.copyright)}</span> · <a href="${escHtml(licence)}" target="_blank" rel="noopener">${escHtml(L("set.ui.skillPackLicence", "Licence"))}</a> · ` +
        `${escHtml(L("set.ui.skillPackPin", "pinned at"))} <a href="${escHtml(tree)}" target="_blank" rel="noopener">${escHtml(p.commit.slice(0, 7))}</a> · ` +
        `${escHtml(L("set.ui.skillPackOnCount", "{n} skills on", { n: p.skillsOn }))}</p>` +
        `<p class="dn-k-h">${escHtml(L("set.ui.skillPackCost", "Adds about {n} tokens to each agent's start", { n: p.tokens }))}</p>`,
    },
    {
      kind: "action",
      id: `${row.id}.skills`,
      label: L("set.ui.skillPackSkills", "Skills"),
      buttons: [
        { label: L("set.ui.skillPackAll", "All"), action: `${row.id}|all` },
        { label: L("set.ui.skillPackNone", "None"), action: `${row.id}|none` },
      ],
    },
    ...p.skills.map((s) => ({
      kind: "toggle",
      instant: true,
      id: `${row.id}|skill|${s.name}`,
      label: s.name,
      help: s.description || undefined,
      checked: !!s.on,
    })),
  ];
}

export async function skillPackAct(action, ctx, name, value) {
  const p = ctx.data?.skill_packs?.packs?.find((x) => x.name === name);
  if (!p) return false;
  const { verb, item } = verbOf(action);
  const k = `skill_packs.${name}`;
  let edits = null;
  if (verb === "on") edits = { key: `${k}.on`, value: value ? null : false };
  else if (verb === "all")
    edits = [
      { key: `${k}.skills`, value: null },
      { key: `${k}.exclude`, value: null },
    ];
  else if (verb === "none")
    edits = [
      { key: `${k}.skills`, value: null },
      {
        key: `${k}.exclude`,
        value: p.skills.filter((s) => s.byDefault).map((s) => s.name),
      },
    ];
  else if (verb === "skill" && item) {
    const on = p.skills.filter((s) => s.on).map((s) => s.name);
    edits = skillPackEdits(
      p,
      value ? [...new Set([...on, item])] : on.filter((s) => s !== item),
    );
  }
  if (!edits) return false;
  if ((await ctx.post({ skill_packs: edits })) === false)
    throw new Error(ctx.shell.t("set.ui.saveFailed"));
  return true;
}

export function drawOrigins(host, ctx, api) {
  const list = Array.isArray(ctx.data?.embed?.origins)
    ? ctx.data.embed.origins
    : [];
  host.innerHTML =
    `<textarea id="set-embed-origins" rows="3" spellcheck="false" style="width:100%;min-width:0;font:inherit" ` +
    `aria-label="${escHtml(L("set.embed.origins", "Web apps that may embed agents"))}" ` +
    `placeholder="https://app.example.com">${escHtml(list.join("\n"))}</textarea>` +
    `<button type="button" class="den-btn sm" id="set-embed-origins-save">${escHtml(L("set.ui.saveOrigins", "Save list"))}</button>`;
  host
    .querySelector("#set-embed-origins-save")
    .addEventListener("click", () => {
      const v = host
        .querySelector("#set-embed-origins")
        .value.split(/\s+/)
        .map((x) => x.trim())
        .filter(Boolean);
      void api.save(v);
    });
}

drawOrigins.shell = (ctx, row) => {
  const list = Array.isArray(ctx.data?.embed?.origins)
    ? ctx.data.embed.origins
    : [];
  return {
    kind: "form",
    id: row.id,
    action: "",
    attrs: { "data-den-act": row.id },
    rows: [
      {
        kind: "text",
        id: `${row.id}.list`,
        name: "origins",
        label: row.label,
        help: row.description,
        multiline: true,
        rows: 3,
        value: list.join("\n"),
      },
    ],
    submit: L("set.ui.saveOrigins", "Save list"),
  };
};
drawOrigins.act = async (action, ctx, el) => {
  if (verbOf(action).verb !== "submit") return false;
  const f = formOf(el);
  const v = String(new FormData(f).get("origins") ?? "")
    .split(/\s+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const r = ctx.shell.settings().find((x) => x.id === "embed.origins");
  let ok = false;
  try {
    ok = (await r.write(v, ctx)) !== false;
  } catch {
    ok = false;
  }
  if (!ok) throw new Error(L("set.ui.saveFailed", "✗ Save failed"));
  return true;
};

export function drawAppKeys(host, ctx) {
  if (ctx.shell?.configInvalid?.() === true) {
    host.innerHTML = "";
    return;
  }
  const shell = ctx.shell;
  const origins = Array.isArray(ctx.data?.embed?.origins)
    ? ctx.data.embed.origins
    : [];
  const when = appKeyWhen;
  let asked = null;
  const ask = (action, args, button) =>
    shell
      .busyAction(
        "ask-allow",
        (headers) =>
          shell.api("POST", "/api/approvals", { action, args }, { headers }),
        { button },
      )
      .then((b) => {
        asked = b && b.id;
        out.innerHTML = `<span class="set-note">${escHtml(L("set.ui.appKeyAllow", "Allow it in the dialog."))}</span>`;
        window.dispatchEvent(new CustomEvent("den:approvals-poll"));
      });
  host.innerHTML =
    `<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;flex-basis:100%">` +
    `<select id="set-appkey-agent" aria-label="${escHtml(L("set.ui.appKeyAgent", "Agent"))}"></select>` +
    `<select id="set-appkey-origin" aria-label="${escHtml(L("set.ui.appKeyOrigin", "Web app"))}">` +
    origins
      .map((o) => `<option value="${escHtml(o)}">${escHtml(o)}</option>`)
      .join("") +
    `</select>` +
    `<input id="set-appkey-label" type="text" maxlength="80" aria-label="${escHtml(L("set.ui.appKeyLabel", "Name (optional)"))}" placeholder="${escHtml(L("set.ui.appKeyLabel", "Name (optional)"))}">` +
    `<button type="button" class="den-btn sm" id="set-appkey-make">${escHtml(L("set.ui.appKeyMake", "Make key"))}</button>` +
    `</div>` +
    `<div id="set-appkey-out" style="flex-basis:100%" aria-live="polite"></div>` +
    `<div id="set-appkey-list" style="flex-basis:100%"></div>`;
  const out = host.querySelector("#set-appkey-out");
  const list = host.querySelector("#set-appkey-list");
  const make = host.querySelector("#set-appkey-make");
  if (!origins.length) {
    make.disabled = true;
    out.innerHTML = `<span class="set-note">${escHtml(L("set.ui.appKeyNoOrigin", "Add the web app to the list above first."))}</span>`;
  }
  shell
    .api("GET", "/api/sessions")
    .then((b) => {
      const agents = ((b && b.sessions) || []).filter(
        (r) => r.kind === "agent" && !r.server,
      );
      host.querySelector("#set-appkey-agent").innerHTML = agents
        .map(
          (r) =>
            `<option value="${escHtml(r.workspace + "/" + r.agent)}">${escHtml(r.workspace + " / " + (r.displayName || r.agent))}</option>`,
        )
        .join("");
      if (!agents.length) make.disabled = true;
    })
    .catch(() => {});
  const draw = () =>
    shell
      .api("GET", "/api/embed/app-keys")
      .then((b) => {
        const keys = (b && b.keys) || [];
        if (!keys.length) {
          list.innerHTML = `<output class="set-ro">${escHtml(L("set.ui.appKeyNone", "No app keys yet."))}</output>`;
          return;
        }
        list.innerHTML =
          `<ul class="set-list" style="list-style:none;padding:0;margin:6px 0 0">` +
          keys
            .map(
              (k) =>
                `<li data-key="${escHtml(k.id)}" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:4px 0">` +
                `<span>${escHtml(k.label || k.id)}: ${escHtml(k.project + " / " + k.agent)} · ${escHtml(k.origin)}</span>` +
                `<span class="set-note">${escHtml(
                  k.lastUsedAt
                    ? L("set.ui.appKeyUsed", "last used {when}", {
                        when: when(k.lastUsedAt),
                      })
                    : L("set.ui.appKeyUnused", "never used"),
                )}</span>` +
                (k.revokedAt
                  ? `<span class="set-note">${escHtml(L("set.ui.appKeyRevoked", "revoked {when}", { when: when(k.revokedAt) }))}</span>`
                  : `<button type="button" class="den-btn sm" data-revoke="${escHtml(k.id)}">${escHtml(L("set.ui.appKeyRevoke", "Revoke"))}</button>`) +
                `</li>`,
            )
            .join("") +
          `</ul>`;
        for (const btn of list.querySelectorAll("[data-revoke]"))
          btn.addEventListener(
            "click",
            () =>
              void ask(
                "embed_key_revoke",
                { id: btn.getAttribute("data-revoke") },
                btn,
              ).catch((e) => {
                out.innerHTML = `<span class="set-note set-warn" role="alert">${escHtml(e.message)}</span>`;
              }),
          );
      })
      .catch(() => {});
  make.addEventListener("click", () => {
    const pick = host.querySelector("#set-appkey-agent").value.split("/");
    void ask(
      "embed_key_create",
      {
        project: pick[0],
        agent: pick[1],
        origin: host.querySelector("#set-appkey-origin").value,
        label: host.querySelector("#set-appkey-label").value.trim(),
      },
      make,
    ).catch((e) => {
      out.innerHTML = `<span class="set-note set-warn" role="alert">${escHtml(e.message)}</span>`;
    });
  });
  window.addEventListener("den:approval-done", (ev) => {
    const d = ev.detail || {};
    if (!asked || d.id !== asked || !host.isConnected) return;
    asked = null;
    const key = d.result && d.result.once && d.result.once.key;
    if (key) {
      out.innerHTML =
        `<p class="set-note">${escHtml(L("set.ui.appKeyOnce", "Copy this key into the web app's backend now. It is not shown again."))}</p>` +
        `<input type="text" readonly id="set-appkey-new" style="width:100%;font-family:var(--mono)" aria-label="${escHtml(L("set.ui.appKeyNew", "New app key"))}">` +
        `<button type="button" class="den-btn sm" id="set-appkey-copy">${escHtml(L("set.ui.copy", "Copy"))}</button>`;
      const box = out.querySelector("#set-appkey-new");
      box.value = key;
      out.querySelector("#set-appkey-copy").addEventListener("click", () => {
        box.select();
        if (navigator.clipboard) void navigator.clipboard.writeText(box.value);
      });
    } else out.innerHTML = "";
    draw();
  });
  draw();
}

const appKeyWait = { id: null, key: null };

const askAllow = async (ctx, action, args, button) => {
  const b = await ctx.shell.busyAction(
    "ask-allow",
    (headers) =>
      ctx.shell.api("POST", "/api/approvals", { action, args }, { headers }),
    { button },
  );
  appKeyWait.id = (b && b.id) || null;
  appKeyWait.key = null;
  if (typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent("den:approvals-poll"));
};

const appKeyNote = (id, text, attrs) => ({
  kind: "note",
  id,
  html: `<p class="dn-k-h">${escHtml(text)}</p>`,
  ...(attrs ? { attrs } : {}),
});

drawAppKeys.shell = async (ctx, row) => {
  if (ctx.shell?.configInvalid?.() === true) return [];
  const origins = Array.isArray(ctx.data?.embed?.origins)
    ? ctx.data.embed.origins
    : [];
  const [keys, sessions] = await Promise.all([
    getList(ctx, "/api/embed/app-keys"),
    getList(ctx, "/api/sessions"),
  ]);
  const agents = (sessions.b.sessions || []).filter(
    (r) => r.kind === "agent" && !r.server,
  );
  const rows = (keys.b.keys || []).map((k) => ({
    title: k.label || k.id,
    ref: `${k.project} / ${k.agent} · ${k.origin}`,
    reason: escHtml(
      [usedText(k), k.revokedAt ? revokedText(k) : ""]
        .filter(Boolean)
        .join(" · "),
    ),
    attrs: { "data-key": k.id },
    actions: k.revokedAt
      ? []
      : [
          {
            label: L("set.ui.appKeyRevoke", "Revoke"),
            action: [row.id, "revoke", k.id].join(SEP),
          },
        ],
  }));
  const out = [
    {
      kind: "list",
      id: row.id,
      label: row.label,
      help: row.description,
      rows,
      empty: keys.ok
        ? ctx.shell.t("set.ui.appKeyNone")
        : ctx.shell.t("set.ui.rowFailed"),
    },
  ];
  const key = appKeyWait.key;
  appKeyWait.key = null;
  if (key) {
    out.push(
      {
        kind: "note",
        id: `${row.id}.new`,
        html:
          `<p class="dn-k-h">${escHtml(L("set.ui.appKeyOnce", "Copy this key into the web app's backend now. It is not shown again."))}</p>` +
          `<input type="text" readonly data-appkey-new style="width:100%;font-family:var(--mono)" aria-label="${escHtml(L("set.ui.appKeyNew", "New app key"))}" value="${escHtml(key)}">`,
      },
      {
        kind: "action",
        id: `${row.id}.copy`,
        label: L("set.ui.appKeyNew", "New app key"),
        buttons: [
          {
            label: L("set.ui.copy", "Copy"),
            action: [row.id, "copy"].join(SEP),
          },
        ],
      },
    );
  } else if (appKeyWait.id)
    out.push(
      appKeyNote(
        `${row.id}.wait`,
        L("set.ui.appKeyAllow", "Allow it in the dialog."),
        { "data-appkey-wait": appKeyWait.id },
      ),
    );
  if (!origins.length) {
    if (keys.ok)
      out[0].rows = [
        ...out[0].rows,
        {
          id: `${row.id}.noorigin`,
          title: out[0].rows.length
            ? ctx.shell.t("set.ui.appKeyMake")
            : out[0].empty,
          reason: escHtml(ctx.shell.t("set.ui.appKeyNoOrigin")),
          actions: [
            { label: ctx.shell.t("set.ui.appKeyMake"), disabled: true },
          ],
        },
      ];
    return out;
  }
  if (!agents.length) return out;
  out.push({
    kind: "form",
    id: `${row.id}.add`,
    action: "",
    attrs: { "data-den-act": row.id },
    rows: [
      {
        kind: "picker",
        id: `${row.id}.add.agent`,
        name: "agent",
        label: L("set.ui.appKeyAgent", "Agent"),
        style: "select",
        value: `${agents[0].workspace}/${agents[0].agent}`,
        options: agents.map((r) => ({
          value: `${r.workspace}/${r.agent}`,
          label: `${r.workspace} / ${r.displayName || r.agent}`,
        })),
      },
      {
        kind: "picker",
        id: `${row.id}.add.origin`,
        name: "origin",
        label: L("set.ui.appKeyOrigin", "Web app"),
        style: "select",
        value: origins[0],
        options: origins.map((o) => ({ value: o, label: o })),
      },
      {
        kind: "text",
        id: `${row.id}.add.label`,
        name: "label",
        type: "text",
        maxLength: 80,
        label: L("set.ui.appKeyLabel", "Name (optional)"),
        value: "",
      },
    ],
    submit: L("set.ui.appKeyMake", "Make key"),
  });
  return out;
};
drawAppKeys.act = async (action, ctx, el) => {
  const { verb, item } = verbOf(action);
  if (verb === "shown") return true;
  if (verb === "copy") {
    const box = el?.closest?.("dialog")?.querySelector?.("[data-appkey-new]");
    if (box && typeof navigator !== "undefined" && navigator.clipboard)
      void navigator.clipboard.writeText(box.value);
    box?.select?.();
    return false;
  }
  if (verb === "revoke" && item) {
    await askAllow(ctx, "embed_key_revoke", { id: item }, el);
    return true;
  }
  if (verb !== "submit") return false;
  const f = formOf(el);
  const d = new FormData(f);
  const pick = String(d.get("agent") ?? "");
  const cut = pick.indexOf("/");
  await askAllow(
    ctx,
    "embed_key_create",
    {
      project: cut < 0 ? pick : pick.slice(0, cut),
      agent: cut < 0 ? "" : pick.slice(cut + 1),
      origin: String(d.get("origin") ?? ""),
      label: String(d.get("label") ?? "").trim(),
    },
    submitOf(f),
  );
  return true;
};

if (
  typeof window !== "undefined" &&
  typeof window.addEventListener === "function"
)
  window.addEventListener("den:approval-done", (ev) => {
    const d = ev.detail || {};
    if (!appKeyWait.id || d.id !== appKeyWait.id) return;
    const wait = document.querySelector(
      `dialog.dn [data-appkey-wait="${CSS.escape(appKeyWait.id)}"]`,
    );
    appKeyWait.id = null;
    if (!wait) return;
    appKeyWait.key = (d.result && d.result.once && d.result.once.key) || null;
    wait.dispatchEvent(
      new CustomEvent("dn:action", {
        bubbles: true,
        detail: { action: "embed.app_keys|shown", row: "embed.app_keys" },
      }),
    );
  });

export function drawGateOutside(host, ctx) {
  host.innerHTML = `<div id="set-outside-list" style="flex-basis:100%" aria-live="polite"></div>`;
  const list = host.querySelector("#set-outside-list");
  ctx.shell
    .api("GET", "/api/gate-slots")
    .then((b) => {
      const rows = (b && b.outsideToday) || [];
      if (!rows.length) {
        list.innerHTML = `<output class="set-ro">${escHtml(L("set.ui.outsideNone", "None today."))}</output>`;
        return;
      }
      list.innerHTML =
        `<ul class="set-list" style="list-style:none;padding:0;margin:6px 0 0">` +
        rows
          .map(
            (r) =>
              `<li data-outside-agent="${escHtml(r.who)}" style="display:flex;gap:6px;padding:4px 0">` +
              `<span>${escHtml(r.who)}</span>` +
              `<span class="set-note">${escHtml(L("set.ui.outsideRuns", "{n} runs", { n: r.count }))}</span>` +
              `</li>`,
          )
          .join("") +
        `</ul>`;
    })
    .catch(() => {
      list.innerHTML = `<output class="set-ro">${escHtml(L("set.ui.outsideFailed", "Couldn't read the gate's log."))}</output>`;
    });
}

export function drawRunnerTokens(host, ctx) {
  const shell = ctx.shell;
  host.innerHTML =
    `<div id="set-runner-out" style="flex-basis:100%" aria-live="polite"></div>` +
    `<div id="set-runner-list" style="flex-basis:100%"></div>`;
  const out = host.querySelector("#set-runner-out");
  const list = host.querySelector("#set-runner-list");
  const when = appKeyWhen;
  const draw = () =>
    shell
      .api("GET", "/api/gate-slots/runners")
      .then((b) => {
        const runners = (b && b.runners) || [];
        if (!runners.length) {
          list.innerHTML = `<output class="set-ro">${escHtml(L("set.ui.runnerNone", "No runner tokens yet."))}</output>`;
          return;
        }
        list.innerHTML =
          `<ul class="set-list" style="list-style:none;padding:0;margin:6px 0 0">` +
          runners
            .map(
              (r) =>
                `<li data-runner="${escHtml(r.id)}" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:4px 0">` +
                `<span>${escHtml(r.name)}</span>` +
                `<span class="set-note">${escHtml(
                  r.lastUsedAt
                    ? L("set.ui.appKeyUsed", "last used {when}", {
                        when: when(r.lastUsedAt),
                      })
                    : L("set.ui.appKeyUnused", "never used"),
                )}</span>` +
                (r.revokedAt
                  ? `<span class="set-note">${escHtml(L("set.ui.appKeyRevoked", "revoked {when}", { when: when(r.revokedAt) }))}</span>`
                  : `<button type="button" class="den-btn sm" data-revoke="${escHtml(r.id)}">${escHtml(L("set.ui.appKeyRevoke", "Revoke"))}</button>`) +
                `</li>`,
            )
            .join("") +
          `</ul>`;
        for (const btn of list.querySelectorAll("[data-revoke]"))
          btn.addEventListener("click", () => {
            busyPost(
              shell,
              "/api/gate-slots/runners/revoke",
              { id: btn.getAttribute("data-revoke") },
              btn,
            )
              .then(() => {
                out.innerHTML = "";
                draw();
              })
              .catch((e) => {
                out.innerHTML = `<span class="set-note set-warn" role="alert">${escHtml(e.message)}</span>`;
              });
          });
      })
      .catch(() => {});
  draw();
}

export function drawGateBoxes(host, ctx) {
  const shell = ctx.shell;
  const field = (id, key, en, type, extra) =>
    `<label style="display:flex;flex-direction:column;gap:2px;min-width:140px;flex:1 1 140px">` +
    `<span class="set-note">${escHtml(L(key, en))}</span>` +
    `<input id="${id}" type="${type}" ${extra || ""}></label>`;
  host.innerHTML =
    `<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:flex-end;flex-basis:100%">` +
    field("set-box-name", "set.ui.boxName", "Name", "text", 'maxlength="64"') +
    field(
      "set-box-ssh",
      "set.ui.boxSsh",
      "ssh (login@host)",
      "text",
      'maxlength="320"',
    ) +
    field(
      "set-box-port",
      "set.ui.boxPort",
      "ssh port",
      "number",
      'min="1" max="65535" step="1"',
    ) +
    field(
      "set-box-key",
      "set.ui.boxKey",
      "ssh key file",
      "text",
      'maxlength="512"',
    ) +
    field(
      "set-box-pw",
      "set.ui.boxPw",
      "Playwright address (ws://)",
      "text",
      'maxlength="512"',
    ) +
    field(
      "set-box-slots",
      "set.ui.boxSlots",
      "Browser slots",
      "number",
      'min="1" max="64" step="1" value="1"',
    ) +
    field(
      "set-box-hold",
      "set.ui.boxHold",
      "Hold file (on the box)",
      "text",
      'maxlength="512"',
    ) +
    field(
      "set-box-scale",
      "set.ui.boxScale",
      "Time scale",
      "number",
      'min="1" max="10" step="0.1" value="1"',
    ) +
    field(
      "set-box-mem",
      "set.ui.boxMem",
      "Keep free memory (MB)",
      "number",
      'min="0" step="256" placeholder="2048"',
    ) +
    field(
      "set-box-pwv",
      "set.ui.boxPwv",
      "Playwright version on the box",
      "text",
      'maxlength="48" placeholder="1.48.0"',
    ) +
    field(
      "set-box-pws",
      "set.ui.boxPws",
      "Or Playwright by version (1.61=ws://…, 1.63=ws://…)",
      "text",
      `maxlength="2048" placeholder="${escHtml(L("set.ui.boxPwsEx", "1.61=ws://box:3931, 1.63=ws://box:3932"))}"`,
    ) +
    field(
      "set-box-window",
      "set.ui.boxWindow",
      "Window (this machine's time)",
      "text",
      'maxlength="11" placeholder="00:00-08:00"',
    ) +
    field(
      "set-box-recheck",
      "set.ui.boxRecheck",
      "Recheck after, in seconds",
      "number",
      'min="1" max="86400" step="1"',
    ) +
    `<label style="display:flex;gap:4px;align-items:center"><input type="checkbox" id="set-box-on" checked> ${escHtml(L("set.ui.boxOn", "On"))}</label>` +
    `<button type="button" class="den-btn sm" id="set-box-save">${escHtml(L("set.ui.boxSave", "Save box"))}</button>` +
    `</div>` +
    `<div id="set-box-out" style="flex-basis:100%" aria-live="polite"></div>` +
    `<div id="set-box-list" style="flex-basis:100%"></div>`;
  const out = host.querySelector("#set-box-out");
  const list = host.querySelector("#set-box-list");
  const save = host.querySelector("#set-box-save");
  const val = (id) => host.querySelector(id).value.trim();
  const num = (id) => (val(id) === "" ? undefined : Number(val(id)));
  const pwPairs = (text) => {
    if (!text) return undefined;
    const map = {};
    for (const part of text.split(",")) {
      const p = part.trim();
      if (!p) continue;
      const eq = p.indexOf("=");
      if (eq < 1) map[p] = "";
      else map[p.slice(0, eq).trim()] = p.slice(eq + 1).trim();
    }
    return map;
  };
  const warn = (e) => {
    out.innerHTML = `<span class="set-note set-warn" role="alert">${escHtml(e.message)}</span>`;
  };
  const post = (path, body, button) =>
    busyPost(shell, path, body, button).then(() => {
      out.innerHTML = "";
      draw();
    });
  const draw = () =>
    shell
      .api("GET", "/api/gate-slots/boxes")
      .then((b) => {
        const boxes = (b && b.boxes) || [];
        if (!boxes.length) {
          list.innerHTML = `<output class="set-ro">${escHtml(L("set.ui.boxNone", "No test boxes. Browser runs use this machine only."))}</output>`;
          return;
        }
        list.innerHTML =
          `<ul class="set-list" style="list-style:none;padding:0;margin:6px 0 0">` +
          boxes
            .map(
              (x) =>
                `<li style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:4px 0">` +
                `<span>${escHtml(x.name)}</span>` +
                `<span class="set-note">${escHtml(
                  L("set.ui.boxSlotsN", "{n} browser slots", {
                    n: x.browser_slots,
                  }),
                )}</span>` +
                `<span class="set-note mono">${escHtml(
                  [
                    x.ssh,
                    x.playwright,
                    ...Object.entries(x.playwright_endpoints || {}).map(
                      ([v, ws]) => `${v}=${ws}`,
                    ),
                  ]
                    .filter(Boolean)
                    .join(" · "),
                )}</span>` +
                (x.hold_file
                  ? `<span class="set-note">${escHtml(L("set.ui.boxHoldIs", "hold file {path}", { path: x.hold_file }))}</span>`
                  : "") +
                (x.time_scale && x.time_scale !== 1
                  ? `<span class="set-note">${escHtml(L("set.ui.boxScaleIs", "time ×{n}", { n: x.time_scale }))}</span>`
                  : "") +
                (x.window
                  ? `<span class="set-note">${escHtml(L("set.ui.boxWindowIs", "{window}, this machine's time", { window: x.window }))}</span>`
                  : "") +
                (x.enabled === false
                  ? `<span class="set-note set-warn">${escHtml(L("set.ui.boxIsOff", "turned off"))}</span>`
                  : "") +
                `<button type="button" class="den-btn sm" data-box-on="${escHtml(x.name)}" data-on="${x.enabled === false ? "1" : "0"}">${escHtml(
                  x.enabled === false
                    ? L("set.ui.boxTurnOn", "Turn on")
                    : L("set.ui.boxTurnOff", "Turn off"),
                )}</button>` +
                `<button type="button" class="den-btn sm" data-box-rm="${escHtml(x.name)}">${escHtml(L("set.ui.boxRemove", "Remove"))}</button>` +
                `</li>`,
            )
            .join("") +
          `</ul>`;
        for (const btn of list.querySelectorAll("[data-box-on]"))
          btn.addEventListener("click", () => {
            post(
              "/api/gate-slots/boxes/enable",
              {
                name: btn.getAttribute("data-box-on"),
                enabled: btn.getAttribute("data-on") === "1",
              },
              btn,
            ).catch(warn);
          });
        for (const btn of list.querySelectorAll("[data-box-rm]"))
          btn.addEventListener("click", () => {
            post(
              "/api/gate-slots/boxes/remove",
              { name: btn.getAttribute("data-box-rm") },
              btn,
            ).catch(warn);
          });
      })
      .catch(() => {});
  save.addEventListener("click", () => {
    const box = {
      name: val("#set-box-name"),
      ssh: val("#set-box-ssh") || undefined,
      ssh_port: num("#set-box-port"),
      ssh_identity: val("#set-box-key") || undefined,
      playwright: val("#set-box-pw") || undefined,
      browser_slots: num("#set-box-slots"),
      hold_file: val("#set-box-hold") || undefined,
      time_scale: num("#set-box-scale"),
      min_free_mem_mb: num("#set-box-mem"),
      playwright_version: val("#set-box-pwv") || undefined,
      playwright_endpoints: pwPairs(val("#set-box-pws")),
      window: val("#set-box-window") || undefined,
      recheck_seconds: num("#set-box-recheck"),
      enabled: host.querySelector("#set-box-on").checked,
    };
    post("/api/gate-slots/boxes", { box }, save).catch(warn);
  });
  draw();
}

export function drawRunnerEntries(host, ctx) {
  const shell = ctx.shell;
  const field = (id, key, en, type, extra) =>
    `<label style="display:flex;flex-direction:column;gap:2px;min-width:140px;flex:1 1 140px">` +
    `<span class="set-note">${escHtml(L(key, en))}</span>` +
    `<input id="${id}" type="${type}" ${extra || ""}></label>`;
  host.innerHTML =
    `<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:flex-end;flex-basis:100%">` +
    field(
      "set-re-repo",
      "set.ui.reRepo",
      "Repo (owner/name)",
      "text",
      'maxlength="141"',
    ) +
    `<label style="display:flex;flex-direction:column;gap:2px;min-width:140px;flex:1 1 140px">` +
    `<span class="set-note">${escHtml(L("set.ui.reBox", "Test box"))}</span>` +
    `<select id="set-re-box"></select></label>` +
    field(
      "set-re-labels",
      "set.ui.reLabels",
      "Runner labels (comma-separated)",
      "text",
      'maxlength="1300"',
    ) +
    field(
      "set-re-var",
      "set.ui.reVar",
      "Routing variable",
      "text",
      'maxlength="100"',
    ) +
    field(
      "set-re-slots",
      "set.ui.reSlots",
      "At a time",
      "number",
      'min="1" max="64" step="1" value="1"',
    ) +
    field(
      "set-re-owner",
      "set.ui.reOwner",
      "Who answers for it",
      "text",
      'maxlength="64"',
    ) +
    `<label style="display:flex;gap:4px;align-items:center;flex:1 1 140px">` +
    `<input id="set-re-heavy" type="checkbox" checked>` +
    `<span class="set-note">${escHtml(L("set.ui.reHeavy", "Takes the box's heavy slot"))}</span></label>` +
    `<button type="button" class="den-btn sm" id="set-re-save">${escHtml(L("set.ui.reSave", "Save entry"))}</button>` +
    `</div>` +
    `<div id="set-re-out" style="flex-basis:100%" aria-live="polite"></div>` +
    `<div id="set-re-list" style="flex-basis:100%"></div>`;
  const out = host.querySelector("#set-re-out");
  const list = host.querySelector("#set-re-list");
  const save = host.querySelector("#set-re-save");
  const boxSel = host.querySelector("#set-re-box");
  const val = (id) => host.querySelector(id).value.trim();
  const warn = (e) => {
    out.innerHTML = `<span class="set-note set-warn" role="alert">${escHtml(e.message)}</span>`;
  };
  const post = (path, body, button) =>
    busyPost(shell, path, body, button).then(() => {
      out.innerHTML = "";
      draw();
    });
  const draw = () =>
    shell
      .api("GET", "/api/gate-slots/runner-entries")
      .then((b) => {
        const boxes = (b && b.boxes) || [];
        const entries = (b && b.entries) || [];
        const picked = boxSel.value;
        boxSel.innerHTML = boxes
          .map((n) => `<option value="${escHtml(n)}">${escHtml(n)}</option>`)
          .join("");
        if (boxes.includes(picked)) boxSel.value = picked;
        save.disabled = !boxes.length;
        if (!boxes.length)
          out.innerHTML = `<span class="set-note">${escHtml(L("set.ui.reNoBox", "Set a test box first, under Test boxes."))}</span>`;
        if (!entries.length) {
          list.innerHTML = `<output class="set-ro">${escHtml(L("set.ui.reNone", "No runner entries. CI jobs use hosted runners."))}</output>`;
          return;
        }
        list.innerHTML =
          `<ul class="set-list" style="list-style:none;padding:0;margin:6px 0 0">` +
          entries
            .map(
              (x) =>
                `<li style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:4px 0">` +
                `<span class="mono">${escHtml(x.repo)}</span>` +
                `<span>→ ${escHtml(x.box)}</span>` +
                `<span class="set-note">${escHtml(
                  x.heavy
                    ? L("set.ui.reHeavyIs", "heavy")
                    : L("set.ui.reLightIs", "light"),
                )}</span>` +
                `<span class="set-note">${escHtml(L("set.ui.reSlotsN", "{n} at a time", { n: x.slots }))}</span>` +
                `<span class="set-note mono">${escHtml(x.labels.join(", "))}</span>` +
                `<span class="set-note">${escHtml(L("set.ui.reVarIs", "variable {v}", { v: x.routing_variable }))}</span>` +
                `<span class="set-note">${escHtml(L("set.ui.reOwnerIs", "owner {who}", { who: x.owner }))}</span>` +
                `<button type="button" class="den-btn sm" data-re-repo="${escHtml(x.repo)}" data-re-box="${escHtml(x.box)}">${escHtml(L("set.ui.boxRemove", "Remove"))}</button>` +
                `</li>`,
            )
            .join("") +
          `</ul>`;
        for (const btn of list.querySelectorAll("[data-re-repo]"))
          btn.addEventListener("click", () => {
            post(
              "/api/gate-slots/runner-entries/remove",
              {
                repo: btn.getAttribute("data-re-repo"),
                box: btn.getAttribute("data-re-box"),
              },
              btn,
            ).catch(warn);
          });
      })
      .catch(() => {});
  save.addEventListener("click", () => {
    const slots = val("#set-re-slots");
    const entry = {
      repo: val("#set-re-repo"),
      box: boxSel.value,
      labels: val("#set-re-labels"),
      routing_variable: val("#set-re-var"),
      slots: slots === "" ? undefined : Number(slots),
      heavy: host.querySelector("#set-re-heavy").checked,
      owner: val("#set-re-owner"),
    };
    post("/api/gate-slots/runner-entries", { entry }, save).catch(warn);
  });
  draw();
}

drawGateOutside.shell = async (ctx, row) => {
  const { ok, b } = await getList(ctx, "/api/gate-slots");
  const rows = (b.outsideToday || []).map((r) => ({
    title: r.who,
    reason: escHtml(L("set.ui.outsideRuns", "{n} runs", { n: r.count })),
    attrs: { "data-outside-agent": r.who },
  }));
  return {
    kind: "list",
    id: row.id,
    label: row.label,
    help: row.description,
    rows,
    empty: ok
      ? L("set.ui.outsideNone", "None today.")
      : L("set.ui.outsideFailed", "Couldn't read the gate's log."),
  };
};

drawRunnerTokens.shell = async (ctx, row) => {
  const { ok, b } = await getList(ctx, "/api/gate-slots/runners");
  const rows = (b.runners || []).map((r) => ({
    title: r.name,
    reason: escHtml(
      [usedText(r), r.revokedAt ? revokedText(r) : ""]
        .filter(Boolean)
        .join(" · "),
    ),
    attrs: { "data-runner": r.id },
    actions: r.revokedAt
      ? []
      : [
          {
            label: L("set.ui.appKeyRevoke", "Revoke"),
            action: [row.id, "revoke", r.id].join(SEP),
          },
        ],
  }));
  return {
    kind: "list",
    id: row.id,
    label: row.label,
    help: row.description,
    rows,
    empty: ok ? L("set.ui.runnerNone", "No runner tokens yet.") : "",
  };
};
drawRunnerTokens.act = async (action, ctx, el) => {
  const { verb, item } = verbOf(action);
  if (verb !== "revoke" || !item) return false;
  await busyPost(ctx.shell, "/api/gate-slots/runners/revoke", { id: item }, el);
  return true;
};

const BOX_FIELDS = [
  ["name", "set.ui.boxName", "Name", {}],
  ["ssh", "set.ui.boxSsh", "ssh (login@host)", {}],
  [
    "port",
    "set.ui.boxPort",
    "ssh port",
    { type: "number", min: 1, max: 65535, step: 1 },
  ],
  ["key", "set.ui.boxKey", "ssh key file", {}],
  ["pw", "set.ui.boxPw", "Playwright address (ws://)", {}],
  [
    "slots",
    "set.ui.boxSlots",
    "Browser slots",
    { type: "number", min: 1, max: 64, step: 1, value: "1" },
  ],
  ["hold", "set.ui.boxHold", "Hold file (on the box)", {}],
  [
    "scale",
    "set.ui.boxScale",
    "Time scale",
    { type: "number", min: 1, max: 10, step: 0.1, value: "1" },
  ],
  [
    "mem",
    "set.ui.boxMem",
    "Keep free memory (MB)",
    { type: "number", min: 0, step: 256, placeholder: "2048" },
  ],
  [
    "pwv",
    "set.ui.boxPwv",
    "Playwright version on the box",
    { placeholder: "1.48.0" },
  ],
  [
    "pws",
    "set.ui.boxPws",
    "Or Playwright by version (1.61=ws://…, 1.63=ws://…)",
    { ph: ["set.ui.boxPwsEx", "1.61=ws://box:3931, 1.63=ws://box:3932"] },
  ],
  [
    "window",
    "set.ui.boxWindow",
    "Window (this machine's time)",
    { placeholder: "00:00-08:00" },
  ],
  [
    "recheck",
    "set.ui.boxRecheck",
    "Recheck after, in seconds",
    { type: "number", min: 1, max: 86400, step: 1 },
  ],
];

const fieldRows = (id, list) =>
  list.map(([name, key, en, o]) => {
    const { ph, ...rest } = o;
    return {
      kind: "text",
      id: `${id}.${name}`,
      name,
      label: L(key, en),
      type: "text",
      ...rest,
      ...(ph ? { placeholder: L(ph[0], ph[1]) } : {}),
    };
  });

const pwPairs = (text) => {
  if (!text) return undefined;
  const map = {};
  for (const part of text.split(",")) {
    const p = part.trim();
    if (!p) continue;
    const eq = p.indexOf("=");
    if (eq < 1) map[p] = "";
    else map[p.slice(0, eq).trim()] = p.slice(eq + 1).trim();
  }
  return map;
};

const boxNotes = (x) =>
  [
    L("set.ui.boxSlotsN", "{n} browser slots", { n: x.browser_slots }),
    x.hold_file
      ? L("set.ui.boxHoldIs", "hold file {path}", { path: x.hold_file })
      : "",
    x.time_scale && x.time_scale !== 1
      ? L("set.ui.boxScaleIs", "time ×{n}", { n: x.time_scale })
      : "",
    x.window
      ? L("set.ui.boxWindowIs", "{window}, this machine's time", {
          window: x.window,
        })
      : "",
  ].filter(Boolean);

drawGateBoxes.shell = async (ctx, row) => {
  const { ok, b } = await getList(ctx, "/api/gate-slots/boxes");
  const rows = (b.boxes || []).map((x) => ({
    title: x.name,
    ref:
      [
        x.ssh,
        x.playwright,
        ...Object.entries(x.playwright_endpoints || {}).map(
          ([v, ws]) => `${v}=${ws}`,
        ),
      ]
        .filter(Boolean)
        .join(" · ") || undefined,
    reason: escHtml(boxNotes(x).join(" · ")),
    badges:
      x.enabled === false
        ? [escHtml(L("set.ui.boxIsOff", "turned off"))]
        : undefined,
    actions: [
      {
        label:
          x.enabled === false
            ? L("set.ui.boxTurnOn", "Turn on")
            : L("set.ui.boxTurnOff", "Turn off"),
        action: [row.id, x.enabled === false ? "on" : "off", x.name].join(SEP),
      },
      {
        label: L("set.ui.boxRemove", "Remove"),
        action: [row.id, "remove", x.name].join(SEP),
      },
    ],
  }));
  return [
    {
      kind: "list",
      id: row.id,
      label: row.label,
      help: row.description,
      rows,
      empty: ok
        ? L(
            "set.ui.boxNone",
            "No test boxes. Browser runs use this machine only.",
          )
        : "",
    },
    {
      kind: "form",
      id: `${row.id}.add`,
      action: "",
      attrs: { "data-den-act": row.id },
      rows: [
        ...fieldRows(`${row.id}.add`, BOX_FIELDS),
        {
          kind: "toggle",
          id: `${row.id}.add.on`,
          name: "on",
          label: L("set.ui.boxOn", "On"),
          checked: true,
        },
      ],
      submit: L("set.ui.boxSave", "Save box"),
    },
  ];
};
drawGateBoxes.act = async (action, ctx, el) => {
  const { verb, item } = verbOf(action);
  if ((verb === "on" || verb === "off") && item) {
    await busyPost(
      ctx.shell,
      "/api/gate-slots/boxes/enable",
      { name: item, enabled: verb === "on" },
      el,
    );
    return true;
  }
  if (verb === "remove" && item) {
    await busyPost(
      ctx.shell,
      "/api/gate-slots/boxes/remove",
      { name: item },
      el,
    );
    return true;
  }
  if (verb !== "submit") return false;
  const f = formOf(el);
  const d = new FormData(f);
  const val = (k) => String(d.get(k) ?? "").trim();
  const num = (k) => (val(k) === "" ? undefined : Number(val(k)));
  const box = {
    name: val("name"),
    ssh: val("ssh") || undefined,
    ssh_port: num("port"),
    ssh_identity: val("key") || undefined,
    playwright: val("pw") || undefined,
    browser_slots: num("slots"),
    hold_file: val("hold") || undefined,
    time_scale: num("scale"),
    min_free_mem_mb: num("mem"),
    playwright_version: val("pwv") || undefined,
    playwright_endpoints: pwPairs(val("pws")),
    window: val("window") || undefined,
    recheck_seconds: num("recheck"),
    enabled: d.has("on"),
  };
  await busyPost(ctx.shell, "/api/gate-slots/boxes", { box }, submitOf(f));
  return true;
};

const ENTRY_FIELDS = [
  ["repo", "set.ui.reRepo", "Repo (owner/name)", {}],
  ["labels", "set.ui.reLabels", "Runner labels (comma-separated)", {}],
  ["var", "set.ui.reVar", "Routing variable", {}],
  [
    "slots",
    "set.ui.reSlots",
    "At a time",
    { type: "number", min: 1, max: 64, step: 1, value: "1" },
  ],
  ["owner", "set.ui.reOwner", "Who answers for it", {}],
];

drawRunnerEntries.shell = async (ctx, row) => {
  const { ok, b } = await getList(ctx, "/api/gate-slots/runner-entries");
  const boxes = b.boxes || [];
  const rows = (b.entries || []).map((x) => ({
    title: x.repo,
    reason: escHtml(
      [
        `→ ${x.box}`,
        x.heavy
          ? L("set.ui.reHeavyIs", "heavy")
          : L("set.ui.reLightIs", "light"),
        L("set.ui.reSlotsN", "{n} at a time", { n: x.slots }),
        (x.labels || []).join(", "),
        L("set.ui.reVarIs", "variable {v}", { v: x.routing_variable }),
        L("set.ui.reOwnerIs", "owner {who}", { who: x.owner }),
      ].join(" · "),
    ),
    actions: [
      {
        label: L("set.ui.boxRemove", "Remove"),
        action: [row.id, "remove", x.repo, x.box].join(SEP),
      },
    ],
  }));
  const [repo, ...rest] = fieldRows(`${row.id}.add`, ENTRY_FIELDS);
  const form = {
    kind: "form",
    id: `${row.id}.add`,
    action: "",
    attrs: { "data-den-act": row.id },
    rows: [
      repo,
      {
        kind: "picker",
        id: `${row.id}.add.box`,
        name: "box",
        label: L("set.ui.reBox", "Test box"),
        style: "select",
        value: boxes[0] ?? "",
        options: boxes.map((n) => ({ value: n, label: n })),
      },
      ...rest,
      {
        kind: "toggle",
        id: `${row.id}.add.heavy`,
        name: "heavy",
        label: L("set.ui.reHeavy", "Takes the box's heavy slot"),
        checked: true,
      },
    ],
    submit: L("set.ui.reSave", "Save entry"),
  };
  return [
    {
      kind: "list",
      id: row.id,
      label: row.label,
      help: row.description,
      rows,
      empty: ok
        ? L("set.ui.reNone", "No runner entries. CI jobs use hosted runners.")
        : "",
    },
    ok && !boxes.length
      ? {
          kind: "note",
          id: `${row.id}.nobox`,
          html: escHtml(
            L("set.ui.reNoBox", "Set a test box first, under Test boxes."),
          ),
        }
      : form,
  ];
};
drawRunnerEntries.act = async (action, ctx, el) => {
  const { verb, item } = verbOf(action);
  if (verb === "remove" && item) {
    const [repo, ...box] = item.split(SEP);
    await busyPost(
      ctx.shell,
      "/api/gate-slots/runner-entries/remove",
      { repo, box: box.join(SEP) },
      el,
    );
    return true;
  }
  if (verb !== "submit") return false;
  const f = formOf(el);
  const d = new FormData(f);
  const val = (k) => String(d.get(k) ?? "").trim();
  const slots = val("slots");
  const entry = {
    repo: val("repo"),
    box: String(d.get("box") ?? ""),
    labels: val("labels"),
    routing_variable: val("var"),
    slots: slots === "" ? undefined : Number(slots),
    heavy: d.has("heavy"),
    owner: val("owner"),
  };
  await busyPost(
    ctx.shell,
    "/api/gate-slots/runner-entries",
    { entry },
    submitOf(f),
  );
  return true;
};
