import { showToast } from "/kit/toast.js";
import {
  categoryLabel,
  esc,
  forgetPersonaDetails,
  isStale,
  newerBadge,
  normalizeData,
  openPersonaEditor,
  originBadge,
  personaCss,
  personaDetail,
  personaName,
  personaRuntime,
  renderPersonasSettings,
  runtimeLabel,
} from "./persona-ui.js";

const ROW = "agents.personas";
const t = (key, vars) => window.denShell?.t?.(key, vars) ?? key;
const api = (method, url, body, o) => window.denShell.api(method, url, body, o);

let data = null;
let filter = "all";

const COPY_CODES = [
  "persona_exists",
  "persona_forbidden",
  "persona_invalid",
  "hub_unlinked",
  "hub_rejected",
  "hub_no_personas",
  "hub_unreachable",
];

export const copyMessageKey = (code) =>
  `pe.copy.${COPY_CODES.includes(code) ? code : "hub_unreachable"}`;

function ago(iso) {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  const [n, unit] =
    min < 60
      ? [min, "minute"]
      : min < 1440
        ? [Math.round(min / 60), "hour"]
        : [Math.round(min / 1440), "day"];
  return new Intl.RelativeTimeFormat(window.denShell?.lang?.() || "en", {
    numeric: "auto",
    style: "short",
  }).format(-n, unit);
}

const chip = (kind, text) =>
  `<span class="tagx" data-chip="${kind}" translate="no">${esc(text)}</span>`;

function shareLabel(info, company) {
  if (info.visibility === "private") return t("pe.hub.onlyYou");
  if (info.visibility === "team") {
    const names = info.shared ?? [];
    if (!names.length) return t("pe.hub.team");
    return `${names.slice(0, 2).join(", ")}${names.length > 2 ? ` +${names.length - 2}` : ""}`;
  }
  return company ? t("pe.hub.everyoneAt", { company }) : t("pe.hub.everyone");
}

function usedBy(id) {
  const n = data.agentCounts?.[id] ?? 0;
  return n === 1
    ? t("pe.agents.one")
    : n
      ? t("pe.agents.n", { n: String(n) })
      : t("pe.agents.none");
}

const modelLine = (p) =>
  [runtimeLabel(data, personaRuntime(data, p)), p.model]
    .filter(Boolean)
    .join(" / ");

const description = (p) =>
  p.description
    ? `<span class="pe-desc" translate="no">${esc(p.description)}</span>`
    : "";

const asked = (ask) =>
  [
    ask.mode ? t(`pm.name.${ask.mode}`) : "",
    ask.allowedCommands.join(", "),
    ask.runtime ?? "",
  ]
    .filter(Boolean)
    .join(" · ");

const menuAction = (p) => ({
  label: "⋯",
  action: `${ROW}|menu|${p.id}`,
  attrs: {
    "aria-label": t("pe.more", { n: personaName(p) }),
    "aria-haspopup": "menu",
  },
});

const stale = (p) =>
  isStale(data, personaRuntime(data, p), p.model, p.version)
    ? [newerBadge()]
    : [];

function hubRow(p) {
  const info = data.hub.personas[p.id] ?? {};
  const ask = info.ask;
  const text = info.waits;
  const waiting = (ask && !ask.allowed) || !!text;
  const what = text
    ? t("pe.hub.what.text", { version: text.version })
    : ask && asked(ask);
  const by = info.you
    ? t("pe.hub.byYou")
    : info.owner
      ? t("pe.hub.by", { who: info.owner })
      : "";
  return {
    id: p.id,
    title: personaName(p),
    as: "li",
    badges: [
      ...(info.version ? [chip("version", `v${info.version}`)] : []),
      ...(info.visibility
        ? [chip("share", shareLabel(info, data.hub.company))]
        : []),
      ...stale(p),
    ],
    badgesShown: 3,
    badgesInline: true,
    reason: esc(
      [p.role || p.id, modelLine(p), by, usedBy(p.id)]
        .filter(Boolean)
        .join(" · "),
    ),
    extra:
      description(p) +
      (ask || text
        ? `<span class="pe-ask" data-ask="${waiting ? "waiting" : "allowed"}">${esc(t(waiting ? "pe.hub.waits" : "pe.hub.allowed", { what }))}</span>`
        : ""),
    attrs: { "data-pid": p.id },
    actions: [
      ...(waiting
        ? [{ label: t("pe.hub.allow"), action: `${ROW}|allow|${p.id}` }]
        : []),
      ...(info.url
        ? [{ label: `${t("pe.hub.open")} ↗`, action: `${ROW}|open|${p.id}` }]
        : []),
      menuAction(p),
    ],
  };
}

function denRow(p) {
  const mine = p.origin === "local";
  return {
    id: p.id,
    title: personaName(p),
    as: "li",
    badges: [originBadge(p), ...stale(p)],
    badgesInline: true,
    reason: esc(
      [
        p.role || p.id,
        categoryLabel(data.categories, p.category),
        modelLine(p),
        usedBy(p.id),
      ]
        .filter(Boolean)
        .join(" · "),
    ),
    extra: description(p),
    attrs: { "data-pid": p.id },
    actions: [
      {
        label: t(mine ? "pe.editB" : "pe.view"),
        action: `${ROW}|${mine ? "edit" : "view"}|${p.id}`,
      },
      menuAction(p),
    ],
  };
}

function hubRows(personas) {
  const hub = data.hub;
  const label = hub.company
    ? t("pe.hub.fromAt", { company: hub.company })
    : t("pe.hub.from");
  const head = { kind: "action", id: `${ROW}|hubhead`, label };
  if (hub.state === "unlinked")
    return [
      {
        ...head,
        help: t("pe.hub.unlinked"),
        buttons: [{ label: t("pe.hub.link"), action: `${ROW}|link` }],
      },
    ];
  const failed = ["unreachable", "rejected"].includes(hub.state);
  const when = hub.readAt ? ago(hub.readAt) : "";
  const status = failed
    ? t(
        hub.state === "rejected"
          ? "pe.hub.rejected"
          : when
            ? "pe.hub.unreachable"
            : "pe.hub.unreachableNever",
        { ago: when },
      )
    : hub.state === "none"
      ? t("pe.hub.noSupport")
      : when
        ? t("pe.hub.readAt", { ago: when })
        : t("pe.hub.never");
  return [
    {
      ...head,
      status,
      ...(failed ? { failed: true } : {}),
      buttons: [
        {
          label: t(failed ? "pe.hub.tryAgain" : "pe.hub.readNow"),
          action: `${ROW}|read`,
        },
      ],
    },
    {
      kind: "list",
      id: `${ROW}|hub`,
      label,
      labelHidden: true,
      empty: hub.state === "ok" ? t("pe.hub.empty") : "",
      rows: personas.map(hubRow),
    },
  ];
}

async function openLinked() {
  if (!globalThis.location?.href) return;
  const at = new URL(globalThis.location.href);
  const id = at.searchParams.get("persona");
  if (!id) return;
  const project = at.searchParams.get("personaIn") ?? undefined;
  at.searchParams.delete("persona");
  at.searchParams.delete("personaIn");
  history.replaceState(history.state, "", at);
  try {
    const src = await personaDetail(id, project).catch((err) => {
      if (project && err?.status === 404) return personaDetail(id);
      throw err;
    });
    openPersonaEditor({ data, src, onSaved: refresh });
  } catch (err) {
    if (err?.status === 404)
      showToast({ kind: "error", text: t("pe.gone", { persona: id }) });
    else window.denShell?.errorToast?.(err);
  }
}

export async function personasShell(ctx, row) {
  const invalid = (ctx?.shell ?? window.denShell)?.configInvalid?.() === true;
  const label = row?.label ?? t("set.agents.personas");
  if (invalid)
    return [
      {
        kind: "action",
        id: ROW,
        label,
        help: t("pe.configFirst"),
        buttons: [],
      },
    ];
  personaCss();
  const [raw, pane] = await Promise.all([
    api("GET", "/api/personas"),
    api("GET", "/api/hub/personas"),
  ]);
  data = {
    ...normalizeData(raw),
    agentCounts: pane.agentCounts ?? {},
    hub: pane.hub ?? { state: "unlinked", personas: {} },
  };
  void openLinked();
  const fromHub = data.personas.filter((p) => p.origin === "hub");
  const own = data.personas.filter((p) => p.origin !== "hub");
  const linked = data.hub.state !== "unlinked";
  const option = (value, n) => ({
    value,
    label: `${t(`pe.f.${value}`)} ${n}`,
  });
  return [
    {
      kind: "action",
      id: ROW,
      label,
      help: t(linked ? "pe.whatHub" : "pe.what"),
      buttons: [
        ...(linked
          ? [{ label: t("pe.copyAll"), action: `${ROW}|copyall` }]
          : []),
        ...(data.hub.newUrl
          ? [{ label: `${t("pe.hub.new")} ↗`, action: `${ROW}|hubnew` }]
          : []),
        { label: t("ag.new.newP"), action: `${ROW}|new`, primary: true },
      ],
    },
    {
      kind: "picker",
      id: `${ROW}|filter`,
      label: t("pe.f.label"),
      style: "seg",
      value: filter,
      options: [
        option("all", data.personas.length),
        option("hub", fromHub.length),
        option("den", own.length),
      ],
    },
    ...(filter === "den" ? [] : hubRows(fromHub)),
    ...(filter === "hub"
      ? []
      : [
          {
            kind: "list",
            id: `${ROW}|den`,
            label: t("pe.den"),
            help: t("pe.den.only"),
            empty: t("pe.noneYet"),
            rows: own.map(denRow),
          },
        ]),
  ];
}

function refresh() {
  forgetPersonaDetails();
  document.querySelector("dialog#dn-settings")?.dispatchEvent(
    new CustomEvent("dn:action", {
      bubbles: true,
      detail: { action: `${ROW}|refresh`, row: ROW },
    }),
  );
}

const busy = (name, run, opts) => window.denShell.busyAction(name, run, opts);

async function askAllow(id, anchor) {
  const ask = { action: "persona_hub_allow", args: { id } };
  const r = await busy(
    "save",
    (headers) => api("POST", "/api/approvals", ask, { headers }),
    { button: anchor },
  );
  if (!r) return;
  const bell = document.getElementById("den-bell");
  if (bell && bell.getAttribute("aria-expanded") !== "true") bell.click();
}

async function copyToHub(p, anchor) {
  const { askConfirm } = await import("/page-kit/ui/dialog-den.js");
  const name = personaName(p);
  const ok = await askConfirm({
    title: t("pe.copy.title", { n: name }),
    message: t("pe.copy.body"),
    okLabel: t("pe.copy.ok"),
  });
  if (!ok) return;
  let said;
  let kind = "error";
  const url = `/api/personas/${encodeURIComponent(p.id)}/copy-to-hub`;
  await busy(
    "save",
    async (headers) => {
      try {
        await api("POST", url, {}, { headers });
        said = t("pe.copy.done", { n: name });
        kind = "ok";
        refresh();
      } catch (e) {
        said = t(copyMessageKey(e?.data?.code ?? e?.code), {
          field: e?.data?.field ?? "",
        });
      }
    },
    { button: anchor, skipDone: () => true },
  );
  if (said) showToast({ id: `persona-copy:${p.id}`, kind, text: said, anchor });
}

async function remove(p, anchor) {
  const { askConfirm } = await import("/page-kit/ui/dialog-den.js");
  const ok = await askConfirm({
    danger: true,
    title: t("pf.delT", { n: p.displayName || p.id }),
    message: t("pf.delB"),
    okLabel: t("pe.del"),
  });
  if (!ok) return;
  const url = `/api/personas/${encodeURIComponent(p.id)}`;
  const r = await busy(
    "save",
    (headers) => api("DELETE", url, undefined, { headers }),
    { button: anchor },
  );
  if (!r) return;
  window.denShell?.toast?.(t("pe.deleted", { n: personaName(p) }));
  refresh();
}

async function useLatest(p, anchor) {
  const url = `/api/personas/${encodeURIComponent(p.id)}`;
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
  const done = t("ver.usedLatest", { n: personaName(p) });
  const r = await busy(
    "save",
    (headers) => api("POST", url, body, { headers }),
    { button: anchor, success: () => done },
  );
  if (r !== undefined && r !== null) refresh();
}

async function run(x, id, anchor) {
  if (x === "new") return void openPersonaEditor({ data, onSaved: refresh });
  const release = window.denShell?.holdDots?.(anchor) ?? (() => {});
  try {
    const p = await personaDetail(id);
    if (x === "latest") await useLatest(p, anchor);
    else if (x === "copy") await copyToHub(p, anchor);
    else if (x === "del") await remove(p, anchor);
    else
      openPersonaEditor({ data, src: p, dup: x === "dup", onSaved: refresh });
  } catch (err) {
    window.denShell?.errorToast?.(err);
  } finally {
    void release();
  }
}

async function menu(anchor, id) {
  const p = data?.personas.find((x) => x.id === id);
  if (!p || !anchor) return;
  const [{ openPopover }, { buttonClass }] = await Promise.all([
    import("/kit/popover.js"),
    import("/kit/button.js"),
  ]);
  const mine = p.origin === "local";
  const item = (x, label, danger) =>
    `<button type="button" role="menuitem" class="${buttonClass(danger ? "danger" : "ghost", "sm")} pe-mi" data-mx="${x}">${esc(label)}</button>`;
  const old = stale(p).length > 0;
  const pop = openPopover(anchor, {
    label: t("pe.more", { n: personaName(p) }),
    content:
      `<div class="pe-menu" role="menu">` +
      item(mine ? "edit" : "view", t(mine ? "pe.editB" : "pe.view")) +
      item("dup", t("pe.dup")) +
      (mine && data.hub.state !== "unlinked"
        ? item("copy", `${t("pe.copy.ok")}…`)
        : "") +
      (old && mine ? item("latest", t("ver.use")) : "") +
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
}

const anchorOf = (action, el) =>
  el?.closest?.("button") ??
  document.querySelector(
    `dialog#dn-settings [data-dn-action="${globalThis.CSS?.escape(action)}"]`,
  );

export async function personasAct(action, _ctx, el, value) {
  const [, verb, id] = String(action).split("|");
  if (verb === "refresh") return true;
  if (verb === "filter") {
    filter = ["hub", "den"].includes(value) ? value : "all";
    return true;
  }
  if (verb === "read") {
    await busy(
      "save",
      (headers) => api("POST", "/api/hub/personas/read", {}, { headers }),
      { button: el?.closest?.("button") },
    );
    forgetPersonaDetails();
    return true;
  }
  if (verb === "link") await window.denShell.openSettings("hub");
  else if (verb === "hubnew")
    window.open(data.hub.newUrl, "_blank", "noopener");
  else if (verb === "open")
    window.open(data.hub.personas[id].url, "_blank", "noopener");
  else if (verb === "copyall") {
    const { copyAll } = await import("./persona-copy-all.js");
    await copyAll({
      personas: data.personas,
      listUrl: data.hub.newUrl?.replace(/\/new$/, ""),
      why: copyMessageKey,
      done: refresh,
      anchor: el?.closest?.("button"),
    });
  } else if (verb === "allow") await askAllow(id, el?.closest?.("button"));
  else if (verb === "menu") await menu(anchorOf(action, el), id);
  else await run(verb, id, anchorOf(action, el));
  return false;
}

globalThis.window?.addEventListener?.("den:approval-done", (e) => {
  const action = e.detail?.action;
  if (action === "persona_hub_allow" || action === "persona_copy_all")
    refresh();
});

export const personasPane = (host, ctx) => renderPersonasSettings(host, ctx);
personasPane.shell = personasShell;
personasPane.act = personasAct;
