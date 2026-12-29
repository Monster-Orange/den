import { whyOf } from "./approval-why.js";
import { followPreview } from "./kind-follow.js";
import { WRITE_GROUPS, WRITE_KINDS } from "./write-kinds.js";

const KINDS = [...WRITE_KINDS, ["agents", "agent_restart"]].sort(
  ([a], [b]) => WRITE_GROUPS.indexOf(a) - WRITE_GROUPS.indexOf(b),
);

const STILL_ASKS = new Set([
  "project_mode",
  "project_agent_cap",
  "agent_mode",
  "agent_sandbox_set",
  "agent_read_allow",
  "agent_create",
  "agent_import",
  "report",
]);

const BY_GROUP = new Set(["setting_change", "gate_settings_set"]);

const shown = (kind, ctx) =>
  kind !== "verify_run" ||
  !!ctx.shell.orderedNav?.()?.some((n) => n.id === "verify");

function foldLabel(group, ctx, own) {
  const kinds = KINDS.filter(([g, k]) => g === group && shown(k, ctx));
  const locked = ctx.data.approvals_writes_locked ?? [];
  const set = kinds.filter(([, k]) => own[k]).length;
  return ctx.shell.t(set ? "crit.kind.fold" : "crit.kind.foldNone", {
    group: ctx.shell.t(`crit.g.${group}`),
    n: kinds.length,
    set,
    locked: kinds.filter(([, k]) => locked.includes(k)).length,
  });
}

const choiceOf = (v) => (v === "notify" ? "auto" : v);

const source = (ctx, here) => (here ? ctx.wsSettings : ctx.data) ?? {};

function inForce(ctx, kind, here) {
  const from = source(ctx, here);
  return choiceOf(
    from.approvals_writes?.[kind] ?? from.approvals_writes_now?.[kind] ?? "ask",
  );
}

function kindRow(ctx, row, here, [group, kind]) {
  const t = (k) => ctx.shell.t(k);
  const own = source(ctx, here).approvals_writes ?? {};
  const base = {
    id: `${row.id}|${kind}`,
    label: t(`crit.k.${kind}`),
    heading: t("crit.kind.head"),
    fold: foldLabel(group, ctx, own),
  };
  if (BY_GROUP.has(kind))
    return {
      ...base,
      kind: "action",
      help: t("crit.kind.byGroup"),
      buttons: [
        {
          label: t("crit.kind.byGroup.link"),
          href: "/?settings=agents.settings_limits",
        },
      ],
    };
  if (ctx.data.approvals_writes_now?.[kind] === "self_update")
    return {
      ...base,
      kind: "action",
      help: `${t("ap.why")} ${t("ap.why.self_update")}`,
      buttons: [
        {
          label: t("ap.why.changeSetting"),
          href: "/?settings=server.self_update",
        },
      ],
    };
  if ((ctx.data.approvals_writes_locked ?? []).includes(kind))
    return {
      ...base,
      kind: "note",
      html:
        `<span class="dn-k-l">${base.label}</span>` +
        `<span class="den-kind-lock" data-kind-lock>${t("crit.kind.locked")}</span>` +
        `<span class="dn-k-h" data-kind-why>${t(`crit.why.${whyOf(kind)}`)}</span>`,
    };
  const same = source(ctx, here).approvals_writes_same?.[kind] ?? "ask";
  return {
    ...base,
    kind: "picker",
    style: "seg",
    help: STILL_ASKS.has(kind) ? t(`crit.kind.still.${kind}`) : "",
    value: inForce(ctx, kind, here),
    options: ["ask", "auto"].map((v) => ({
      value: v,
      label: t(`crit.kind.o.${v}`),
    })),
    ...(own[kind]
      ? {
          preview: followPreview(t, {
            id: base.id,
            all: same,
            project: !!here,
          }),
        }
      : {}),
  };
}

function scopeRow(here) {
  return {
    id: `${here ? "workspace" : "agents"}.approvals_writes`,
    category: here ? "project-agents" : "defaults",
    label: here ? "Each kind of write here" : "Each kind of write",
    description:
      "Whether each kind of agent write asks you first or just runs.",
    keywords: ["approval", "allow", "ask", ...KINDS.map(([, kind]) => kind)],
    scope: here ? "workspace" : "user",
    ...(here ? {} : { keys: ["approvals_writes"] }),
    control: { type: "keyed" },
    shell: (ctx, row) =>
      KINDS.filter(([, kind]) => shown(kind, ctx)).map((k) =>
        kindRow(ctx, row, here, k),
      ),
    read: (ctx) => source(ctx, here).approvals_writes ?? {},
    write: (patch, ctx) => {
      const approvals_writes = Object.fromEntries(
        Object.entries(patch).map(([k, v]) => [k, v || null]),
      );
      return here
        ? ctx.saveWorkspace({ approvals_writes })
        : ctx.post({ approvals_writes });
    },
  };
}

export const APPROVAL_KIND_ROWS = [scopeRow(false), scopeRow(true)];
