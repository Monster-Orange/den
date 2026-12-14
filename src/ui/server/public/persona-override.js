import { commandRefusal } from "./persona-form.js";
import { esc, forgetPersonaDetails, personaName } from "./persona-ui.js";

const t = (key, vars) => window.denShell?.t?.(key, vars) ?? key;
const INTENTS = ["ask", "edits", "auto", "all"];
const ID = { mode: "po-mode", commands: "po-cmds" };

export function sourceOf(p) {
  const froms = [p.permissionFrom, p.commandsFrom];
  if (froms.includes("override")) return "local";
  if (p.permissionLocked) return "hub_strict";
  return froms.includes("hub_default") ? "hub_default" : null;
}

export function sourceChip(p, ask) {
  const from = ask && !ask.allowed ? "waiting" : sourceOf(p);
  return from
    ? [
        `<span class="den-lrow-chip" data-chip="source" data-from="${from}" translate="no">${esc(t(`pe.from.${from}`))}</span>`,
      ]
    : [];
}

const RANK = Object.fromEntries(INTENTS.map((m, i) => [m, i]));

const words = ({ mode, commands, runtime }) =>
  [mode ? t(`pm.${mode}`) : "", (commands ?? []).join(", "), runtime ?? ""]
    .filter(Boolean)
    .join(" · ");

const hubsValue = (ask) => ({
  mode: ask?.mode ?? "ask",
  commands: ask?.allowedCommands,
});

const strictNote = (p) =>
  p.permissionLocked
    ? `<span class="pe-why" data-why="strict_locked">${esc(t("pe.ov.locked"))}</span>`
    : "";

function permLine(p, ask, installMode) {
  const local = sourceOf(p) === "local";
  const waiting = ask && !ask.allowed;
  if (!ask && !sourceOf(p)) return "";
  const hubs = p.hubLock?.mode;
  const held = hubs && installMode && RANK[hubs] > RANK[installMode];
  const now = waiting
    ? { mode: ask.mode, commands: ask.allowedCommands, runtime: ask.runtime }
    : {
        mode: held ? installMode : p.permission || "ask",
        commands: p.allowedCommands,
      };
  const state = local
    ? 'data-now="local"'
    : ask
      ? `data-ask="${waiting ? "waiting" : "allowed"}"`
      : "data-now";
  return (
    `<span class="pe-ask" ${state}>${esc(t("pe.ov.row", { what: words(now) }))}</span>` +
    (local
      ? `<span class="pe-why" data-hubs>${esc(t("pe.ov.hubs", { what: words(hubsValue(ask)) }))}</span>`
      : "") +
    (held
      ? `<span class="pe-why" data-why="hub_wants_more">${esc(t("pe.ov.more", { mode: t(`pm.${hubs}`) }))}</span>`
      : "")
  );
}

export const permLines = (p, ask, installMode) =>
  strictNote(p) + permLine(p, ask, installMode);

export function overrideItem(p, item) {
  if (p.origin !== "hub") return "";
  return p.permissionLocked
    ? strictNote(p)
    : item("override", t("pe.ov.change"));
}

export function overrideBody(p, { permission, allowedCommands }) {
  const was = p.allowedCommands ?? [];
  const body = {};
  if (p.permissionFrom === "override" || permission !== (p.permission || "ask"))
    body.permission = permission;
  if (
    p.commandsFrom === "override" ||
    JSON.stringify(allowedCommands) !== JSON.stringify(was)
  )
    body.allowedCommands = allowedCommands;
  return Object.keys(body).length ? body : null;
}

export async function openOverride(p, { hubAsk, onSaved }) {
  const [{ formDialog }] = await Promise.all([
    import("/kit/settings-shell.js"),
    import("/page-kit/ui/dialog-den.js").then((m) => m.useDenWords()),
  ]);
  const url = `/api/personas/${encodeURIComponent(p.id)}/hub-override`;
  const overridden = sourceOf(p) === "local";
  const save = async (body, button) => {
    const r = await window.denShell.busyAction(
      "save",
      (headers) => window.denShell.api("POST", url, body, { headers }),
      { button },
    );
    if (!r) return false;
    forgetPersonaDetails();
    window.denShell?.toast?.(t("pe.ov.saved", { n: personaName(p) }));
    void onSaved?.();
    return true;
  };
  const fd = formDialog(
    {
      id: "pe-ov-dlg",
      title: t("pe.ov.title", { n: personaName(p) }),
      form: {
        submit: t("pe.ov.save"),
        oneLineFoot: true,
        cancel: { label: t("ag.cancel"), action: "cancel" },
        ...(overridden
          ? {
              aside: {
                label: t("pe.ov.useHub"),
                action: "useHub",
                danger: false,
              },
            }
          : {}),
        rows: [
          {
            kind: "picker",
            id: ID.mode,
            name: "permission",
            label: t("pe.perms"),
            ...(overridden
              ? { help: t("pe.ov.hubs", { what: words(hubsValue(hubAsk)) }) }
              : {}),
            style: "seg",
            value: p.permission || "ask",
            options: INTENTS.map((m) => ({ value: m, label: t(`pm.${m}`) })),
          },
          {
            kind: "multipicker",
            id: ID.commands,
            name: "allowedCommands",
            label: t("pe.extra"),
            value: [...(p.allowedCommands ?? [])],
            groups: [],
            free: true,
            addLabel: t("pf.cmdAdd"),
            empty: t("pf.cmdNone"),
          },
        ],
      },
    },
    {
      opener:
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : undefined,
      validate: (id, value) =>
        id === ID.commands ? commandRefusal(value, t) : null,
      onAction: async (action) => {
        if (action === "cancel") return fd.close();
        if (action !== "useHub") return;
        if (await save({ clear: true })) fd.close();
      },
      onSubmit: async (data, { submitter }) => {
        const form = new FormData(fd.form);
        const body = overrideBody(p, {
          permission: String(form.get("permission") ?? data.permission),
          allowedCommands: [
            ...new Set(
              form
                .getAll("allowedCommands")
                .map((c) => String(c).trim())
                .filter(Boolean),
            ),
          ],
        });
        if (body && !(await save(body, submitter))) throw new Error("");
      },
    },
  );
}
