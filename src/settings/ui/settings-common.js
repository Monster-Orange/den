import { formatTime } from "/kit/time.js";

export const seg = (options) => ({ type: "seg", options });
export const graphRow = (key, label, description, keywords, control) => ({
  id: `graph.${key}`,
  category: "graph",
  label,
  description,
  keywords,
  scope: "user",
  control,
  keys: [`graph.${key}`],
  read: (ctx) => ctx.data.graph?.[key],
  write: (v, ctx) => ctx.post({ graph: { [key]: v } }),
});
export const distRow = (id, label, description, keywords, value) => ({
  id: `distribution.${id}`,
  category: "distribution",
  label,
  description,
  keywords: ["distribution", "org", ...keywords],
  scope: "distribution",
  control: { type: "readonly" },
  read: (ctx) => value(ctx.data.distribution || {}),
});
export const shortTime = (iso) => formatTime(iso) || iso;
export function updateCheckText(data) {
  const from = data.server_agent_self_update_from ?? "default";
  const parts = [
    from === "user"
      ? L("set.ui.suFrom.user", "Set by you (config/local/user.yml)")
      : from === "org"
        ? L(
            "set.ui.suFrom.dist",
            "From the distribution's config, copied to config/local/user.yml at the next start",
          )
        : L("set.ui.suFrom.default", "The default: Ask"),
  ];
  const c = data.update_check;
  if (!c || !c.everyMinutes) {
    parts.push(
      c
        ? L("set.ui.ucOff", "Checks are off")
        : L("set.ui.ucNone", "No check yet"),
    );
    return parts.join(" · ");
  }
  const l = c.last;
  if (l) {
    const v = { v: l.version ?? "" };
    const did =
      l.did === "asked"
        ? L("set.ui.ucDid.asked", "{v} is out, waiting for your Allow", v)
        : l.did === "waiting"
          ? l.wait === "permission" || l.wait === "approval"
            ? L(
                "set.ui.ucDid.waitAllow",
                "{v} is out, waiting: the __DEN_TITLE__ agent is waiting on your Allow",
                v,
              )
            : l.wait === "asked"
              ? L(
                  "set.ui.ucDid.waitAsked",
                  "{v} is out, waiting: the __DEN_TITLE__ agent asked you a question",
                  v,
                )
              : L(
                  "set.ui.ucDid.waiting",
                  "{v} is out, waiting for a quiet moment",
                  v,
                )
          : l.did === "updating"
            ? L("set.ui.ucDid.updating", "updating to {v}", v)
            : l.did === "failed"
              ? L("set.ui.ucDid.failed", "couldn't update to {v}", v)
              : l.did === "skipped"
                ? L("set.ui.ucDid.skipped", "skipped")
                : L("set.ui.ucDid.current", "on the newest version");
    parts.push(
      L("set.ui.ucLast", "Last check {t}: {did}", { t: shortTime(l.at), did }),
    );
  } else parts.push(L("set.ui.ucNone", "No check yet"));
  if (c.next)
    parts.push(L("set.ui.ucNext", "next {t}", { t: shortTime(c.next) }));
  return parts.join(" · ");
}
export const effective = (list, chosen) =>
  chosen ?? (list || []).find((e) => e.available)?.key ?? null;

export function escHtml(v) {
  return String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}

export function L(key, en, vars) {
  const sh = typeof window !== "undefined" ? window.denShell : null;
  const s = sh && typeof sh.tr === "function" ? sh.tr(key, en) : en;
  return String(s).replace(/\{(\w+)\}/g, (m, k) =>
    vars && vars[k] != null ? String(vars[k]) : m,
  );
}

export const HUB_BELL_KINDS = new Set(["hub", "pick", "shared"]);

const offPage = () =>
  typeof document !== "undefined"
    ? document.createElement("button")
    : undefined;

export function quietCtx(ctx) {
  const sh = ctx.shell;
  const shell = Object.create(sh);
  shell.busyAction = (name, run, opts = {}) =>
    sh.busyAction(name, run, {
      ...opts,
      button: offPage(),
      inlineError: true,
      quietFail: true,
      toastFast: false,
    });
  shell.toast = () => {};
  const quiet = Object.create(ctx);
  quiet.shell = shell;
  quiet.post = async (patch) => {
    const reply = await shell.busyAction(
      "save",
      (headers) => sh.api("POST", "/api/settings", patch, { headers }),
      { button: offPage() },
    );
    for (const [k, v] of Object.entries(reply ?? {}))
      if (k !== "ok" && v !== undefined) ctx.data[k] = v;
    return true;
  };
  return quiet;
}

const asError = (e) =>
  e instanceof Error
    ? e
    : new Error(typeof e?.message === "string" ? e.message : "");

export async function submitRow(form, submitter, rows, actOf, ctx) {
  const id = String(form?.dataset?.denAct ?? "");
  if (!id) return false;
  const act = actOf(rows.find((r) => r.id === id.split("|")[0]));
  if (!act) return false;
  let res;
  submitter?.setAttribute?.("aria-busy", "true");
  try {
    res = await act(`${id}|submit`, quietCtx(ctx), submitter ?? form);
  } catch (e) {
    throw asError(e);
  } finally {
    submitter?.removeAttribute?.("aria-busy");
  }
  if (res && typeof res === "object") return res;
  return res === false ? undefined : { redraw: true };
}

export function maintainerText(data) {
  if (data.server_agent_role === "lead")
    return L("set.ui.maint.me", "You maintain this __DEN_TITLE__'s version");
  const login = data.server_agent_maintainer;
  if (login) return L("set.ui.maint.by", "Maintained by @{login}", { login });
  return L(
    "set.ui.maint.none",
    "Nobody maintains this __DEN_TITLE__'s version",
  );
}

export const bellAgeRows = () => [
  {
    id: "notifications.fold_days",
    category: "notifications",
    label: "Fold items older than",
    description:
      "Older items move under \u201cOlder than N days\u201d. Nothing is deleted.",
    keywords: ["notifications", "bell", "fold", "older", "days"],
    scope: "user",
    control: seg(
      [3, 7, 14, 30].map((n) => ({ value: String(n), label: `${n} days` })),
    ),
    keys: ["bell_fold_days"],
    read: (ctx) => String(ctx.data.bell_fold_days ?? 7),
    write: (v, ctx) => ctx.post({ bell_fold_days: Number(v) }),
  },
  {
    id: "notifications.dialog_minutes",
    category: "notifications",
    label: "Stuck on a dialog after, in minutes",
    description:
      "An agent stopped on a choice only you can make, with no turn for this long, shows in the bell.",
    keywords: ["notifications", "bell", "stuck", "dialog", "prompt"],
    scope: "user",
    control: { type: "number", min: 1, max: 1440 },
    keys: ["bell_dialog_minutes"],
    read: (ctx) => ctx.data.bell_dialog_minutes ?? 5,
    write: (v, ctx) => ctx.post({ bell_dialog_minutes: Number(v) }),
  },
];
