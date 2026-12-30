import { showToast } from "/kit/toast.js";
import { listRowsHtml } from "/kit/list-row.js";

const KEY = ["hub-skill-waits"];
const ROLE_KEY = ["hub-skill-waits", "role"];
const ROW = "agents.hub_skill_waits";
const LOAD_MS = 10_000;
const SHOWN = 3;

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const t = (key, vars) => window.denShell?.t?.(key, vars) ?? key;

let last = null;
let failed = false;
let loading = null;
let client = null;

async function query() {
  client ??= window.denQuery ?? (await import("/islands/query.js")).denQuery;
  return client;
}

const redraw = () =>
  document.querySelector("dialog#dn-settings")?.dispatchEvent(
    new CustomEvent("dn:action", {
      bubbles: true,
      detail: { action: `${ROW}|refresh`, row: ROW },
    }),
  );

const within = (ms, p) =>
  Promise.race([
    p,
    new Promise((_, no) => setTimeout(() => no(new Error("slow")), ms)),
  ]);

async function read(api) {
  const q = await query();
  const [got, hub] = await Promise.all([
    q.get(KEY, () => api("GET", "/api/hub/skills/waiting")),
    q.get(ROLE_KEY, () => api("GET", "/api/hub")).catch(() => null),
  ]);
  return { ...got, admin: hub?.role === "owner" || hub?.role === "admin" };
}

function load(api) {
  loading ??= within(LOAD_MS, read(api))
    .then((got) => {
      failed = got.reached === false;
      last = got;
    })
    .catch(() => {
      failed = true;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

function stale() {
  const state = client?.client.getQueryState(KEY);
  return (
    !last?.rows ||
    !!state?.isInvalidated ||
    Date.now() - (state?.dataUpdatedAt ?? 0) > 30_000
  );
}

function filesLine(w) {
  if (w.kind === "uncovered") return "";
  const kind =
    w.kind === "allow" && w.code ? "approved" : w.code ? "code" : "text";
  const all = [
    ...w.changed.map((f) => [f, "changed"]),
    ...w.added.map((f) => [f, "added"]),
  ];
  const shown = all.slice(0, SHOWN);
  const part = (verb) => {
    const files = shown
      .filter((x) => x[1] === verb)
      .map((x) => `<code>${esc(x[0])}</code>`)
      .join(", ");
    return files ? esc(t(`set.hsw.${verb}`)).replace("{files}", files) : "";
  };
  const list = [part("changed"), part("added")].filter(Boolean).join(", ");
  const more =
    all.length > SHOWN
      ? ` ${esc(t("set.hsw.more", { k: all.length - SHOWN }))}`
      : "";
  return `<span class="set-skill-files">${esc(t(`set.hsw.${kind}`))} ${list}${more}.</span>`;
}

function listRow(w) {
  const hubLink = w.url
    ? [
        {
          label: `${t(w.kind === "hub" && last.admin ? "set.hsw.approve" : "set.hsw.open")} ↗`,
          action: `${ROW}|open|${w.id}`,
        },
      ]
    : [];
  const wait = w.on === null ? "set.hsw.wait" : "set.hsw.waitOn";
  return {
    id: `${ROW}:${w.id}`,
    title: w.name,
    as: "li",
    badges:
      w.on === null
        ? []
        : [
            `<span class="tagx" data-chip="version" translate="no">${esc(t("set.hsw.on", { m: w.on }))}</span>`,
          ],
    badgesInline: true,
    reason: esc(
      t(`${wait}.${w.kind}`, {
        n: w.version,
        m: w.on,
        file: w.more ? `${w.file} ${t("set.hsw.more", { k: w.more })}` : w.file,
      }),
    ),
    extra: filesLine(w),
    attrs: { "data-skill-wait": w.kind },
    actions: [
      ...(w.kind === "allow"
        ? [{ label: t("set.hsw.allow"), action: `${ROW}|allow|${w.id}` }]
        : []),
      ...hubLink,
    ],
  };
}

function shellRows(ctx, row) {
  if (ctx.data?.hub_skills !== true) return [];
  if (stale()) {
    const before = last;
    const wasFailed = failed;
    void load(ctx.shell.api).then(() => {
      if (last !== before || failed !== wasFailed) redraw();
    });
  }
  const label = row.label;
  if (!last && !failed)
    return [
      {
        kind: "action",
        id: ROW,
        label,
        help: "",
        status: t("set.hsw.loading"),
        buttons: [],
        refresh: { every: 1 },
      },
    ];
  const rows = (last?.rows ?? []).map(listRow);
  return [
    ...(failed
      ? [
          {
            kind: "action",
            id: `${ROW}|error`,
            label: rows.length ? label : "",
            help: t("set.hsw.unreachable"),
            buttons: [{ label: t("set.hsw.retry"), action: `${ROW}|retry` }],
          },
        ]
      : []),
    ...(failed && !rows.length
      ? []
      : [
          {
            kind: "list",
            id: ROW,
            label: failed ? "" : label,
            empty: t("set.hsw.empty"),
            rows,
          },
        ]),
  ];
}

async function allow(ctx, id, button) {
  const ask = { action: "hub_skill_allow", args: { id } };
  const r = await ctx.shell.busyAction(
    "save",
    (headers) => ctx.shell.api("POST", "/api/approvals", ask, { headers }),
    { button },
  );
  if (!r) return;
  (window.denOwnAsks ??= {})[r.id] = true;
  const bell = document.getElementById("den-bell");
  if (bell && bell.getAttribute("aria-expanded") !== "true") bell.click();
}

async function act(action, ctx, el) {
  const [, verb, id] = String(action).split("|");
  if (verb === "allow") await allow(ctx, id, el?.closest?.("button"));
  else if (verb === "open")
    window.open(last?.rows.find((w) => w.id === id)?.url, "_blank", "noopener");
  else if (verb === "retry") {
    await (await query()).invalidate(KEY);
    await load(ctx.shell.api);
  }
  return true;
}

function draw(host, ctx, row) {
  const paint = () => {
    host.innerHTML = shellRows(ctx, row)
      .map((r) =>
        r.kind === "list"
          ? r.rows.length
            ? listRowsHtml(r.rows, { label: row.label })
            : `<p class="set-note">${esc(r.empty)}</p>`
          : `<p class="set-note">${esc(r.help || r.status)}</p>`,
      )
      .join("");
  };
  paint();
  void load(ctx.shell.api).then(paint);
}

export const hubSkillWaitsRow = { render: draw, shell: shellRows, act };

globalThis.window?.addEventListener?.("den:approval-done", async (e) => {
  if (e.detail?.action !== "hub_skill_allow" || !last) return;
  const before = last.rows.filter((w) => w.kind === "allow");
  await (await query()).invalidate(KEY);
  await load((...a) => window.denShell.api(...a));
  for (const w of before)
    if (!last.rows.some((x) => x.id === w.id && x.version === w.version))
      showToast({
        id: `hub-skill-allow:${w.id}`,
        kind: "ok",
        text: t("set.hsw.allowed", { name: w.name, n: w.version }),
      });
  redraw();
});
